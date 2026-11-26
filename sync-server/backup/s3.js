const { createHash, createHmac } = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const { URL } = require('node:url');

/**
 * Minimální klient pro úložiště kompatibilní s S3 (Cloudflare R2, Backblaze
 * B2, MinIO).
 *
 * Proč vlastní podpis a ne `@aws-sdk/client-s3`: celý sync server má dvě
 * závislosti, `pg` a `google-auth-library`. AWS SDK by sám přinesl desítky
 * dalších balíčků do image, která má jediný úkol - jednou denně odložit
 * soubor. Podpis SigV4 je proti tomu pár desítek řádků nad `node:crypto`.
 *
 * Adresuje se stylem `endpoint/bucket/klic` (path-style), protože tomu rozumí
 * R2, B2 i MinIO. Virtuální hostname (`bucket.endpoint`) neumí všichni.
 */

const SERVICE = 's3';
const EMPTY_PAYLOAD_SHA256 = createHash('sha256').update('').digest('hex');

/** Nahraje soubor a vrátí ETag, který úložiště přiřadilo. */
async function putObject(config, key, filePath) {
  const stats = await fs.promises.stat(filePath);
  const payloadHash = await hashFile(filePath);

  const response = await sendSignedRequest(config, {
    method: 'PUT',
    key,
    payloadHash,
    headers: {
      'content-length': String(stats.size),
      'content-type': 'application/octet-stream',
    },
    body: () => fs.createReadStream(filePath),
  });

  return { etag: stripQuotes(response.headers.etag), size: stats.size };
}

/**
 * Velikost nahraného objektu podle úložiště.
 *
 * Volá se hned po nahrání. Odpověď `200` od `PUT` totiž znamená jen to, že
 * požadavek prošel; že v kešně skutečně leží soubor o správné velikosti, je
 * jiná věc - a právě tohle je ten rozdíl mezi zálohou a vírou v zálohu.
 */
async function headObject(config, key) {
  const response = await sendSignedRequest(config, { method: 'HEAD', key });
  const length = Number.parseInt(response.headers['content-length'] || '', 10);
  return {
    size: Number.isFinite(length) ? length : null,
    etag: stripQuotes(response.headers.etag),
  };
}

async function deleteObject(config, key) {
  await sendSignedRequest(config, { method: 'DELETE', key, expectedStatusCodes: [200, 204] });
}

/**
 * Jména objektů pod prefixem.
 *
 * Prochází stránky, dokud úložiště hlásí `IsTruncated`. Bez toho by se po
 * tisícovce záloh přestalo mazat a kešna by rostla dál.
 */
async function listObjectKeys(config, keyPrefix) {
  const keys = [];
  let continuationToken = null;

  do {
    const query = { 'list-type': '2', 'max-keys': '1000' };
    if (keyPrefix) {
      query.prefix = `${keyPrefix}/`;
    }
    if (continuationToken) {
      query['continuation-token'] = continuationToken;
    }

    const response = await sendSignedRequest(config, { method: 'GET', key: '', query, collectBody: true });
    const xml = response.body.toString('utf8');

    for (const match of xml.matchAll(/<Key>([^<]*)<\/Key>/g)) {
      keys.push(decodeXmlText(match[1]));
    }

    const truncated = /<IsTruncated>\s*true\s*<\/IsTruncated>/i.test(xml);
    const tokenMatch = /<NextContinuationToken>([^<]*)<\/NextContinuationToken>/.exec(xml);
    continuationToken = truncated && tokenMatch ? decodeXmlText(tokenMatch[1]) : null;
  } while (continuationToken);

  return keys;
}

async function sendSignedRequest(config, options) {
  const {
    method,
    key,
    query = {},
    headers = {},
    payloadHash = EMPTY_PAYLOAD_SHA256,
    body = null,
    collectBody = false,
    expectedStatusCodes = [200],
  } = options;

  const endpoint = new URL(config.endpoint);
  const canonicalUri = buildCanonicalUri(config.bucket, key);
  const canonicalQuery = buildCanonicalQuery(query);
  const host = endpoint.port ? `${endpoint.hostname}:${endpoint.port}` : endpoint.hostname;
  const amzDate = toAmzDate(new Date());

  const signedHeaders = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };

  const authorization = buildAuthorization(config, {
    method,
    canonicalUri,
    canonicalQuery,
    signedHeaders,
    payloadHash,
    amzDate,
  });

  const transport = endpoint.protocol === 'http:' ? http : https;
  const path = canonicalQuery ? `${canonicalUri}?${canonicalQuery}` : canonicalUri;

  return new Promise((resolve, reject) => {
    const request = transport.request(
      {
        protocol: endpoint.protocol,
        hostname: endpoint.hostname,
        port: endpoint.port || undefined,
        method,
        path,
        headers: { ...headers, ...signedHeaders, authorization },
      },
      (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () => {
          const responseBody = Buffer.concat(chunks);
          if (!expectedStatusCodes.includes(response.statusCode)) {
            reject(
              new Error(
                `Úložiště odpovědělo ${response.statusCode} na ${method} ${canonicalUri}: ` +
                  `${responseBody.toString('utf8').slice(0, 500) || '(prázdná odpověď)'}`
              )
            );
            return;
          }
          resolve({
            statusCode: response.statusCode,
            headers: response.headers,
            body: collectBody ? responseBody : Buffer.alloc(0),
          });
        });
      }
    );

    request.on('error', reject);

    if (body) {
      const stream = body();
      stream.on('error', reject);
      stream.pipe(request);
    } else {
      request.end();
    }
  });
}

/**
 * Hlavička `Authorization` podle AWS Signature Version 4.
 *
 * Oddělené od posílání požadavku schválně: podpis je čistá funkce vstupů, a
 * jen tak se dá porovnat s referenční implementací. Chyba v podpisu se totiž
 * neprojeví jako chyba v kódu, ale jako `403 SignatureDoesNotMatch` od
 * úložiště - tedy až v provozu a bez vysvětlení, co přesně nesedí.
 */
function buildAuthorization(config, { method, canonicalUri, canonicalQuery, signedHeaders, payloadHash, amzDate }) {
  const dateStamp = amzDate.slice(0, 8);
  const sortedHeaderNames = Object.keys(signedHeaders).sort();
  const canonicalHeaders = sortedHeaderNames.map((name) => `${name}:${signedHeaders[name]}\n`).join('');
  const signedHeaderList = sortedHeaderNames.join(';');

  const canonicalRequest = [
    method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaderList,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${config.region}/${SERVICE}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    createHash('sha256').update(canonicalRequest, 'utf8').digest('hex'),
  ].join('\n');

  const signature = hmac(buildSigningKey(config, dateStamp), stringToSign).toString('hex');

  return (
    `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaderList}, Signature=${signature}`
  );
}

function buildSigningKey(config, dateStamp) {
  const dateKey = hmac(`AWS4${config.secretAccessKey}`, dateStamp);
  const regionKey = hmac(dateKey, config.region);
  const serviceKey = hmac(regionKey, SERVICE);
  return hmac(serviceKey, 'aws4_request');
}

function hmac(key, value) {
  return createHmac('sha256', key).update(value, 'utf8').digest();
}

function buildCanonicalUri(bucket, key) {
  const segments = [bucket, ...String(key || '').split('/')].filter((segment) => segment !== '');
  return `/${segments.map(uriEncode).join('/')}`;
}

/**
 * Kanonický dotaz pro podpis.
 *
 * Řadí se podle zakódovaného jména, ne podle původního - tak to žádá
 * specifikace SigV4 a jinak by podpis neplatil u parametrů, které se po
 * zakódování řadí jinak.
 */
function buildCanonicalQuery(query) {
  return Object.entries(query)
    .map(([name, value]) => [uriEncode(name), uriEncode(String(value))])
    .sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0))
    .map(([name, value]) => `${name}=${value}`)
    .join('&');
}

/**
 * Kódování podle SigV4.
 *
 * `encodeURIComponent` nekóduje `!'()*` a naopak nechává `~` nezakódovanou
 * správně. Rozdíl v jediném znaku znamená jiný podpis a odpověď 403, takže
 * se to dorovnává ručně.
 */
function uriEncode(value) {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function toAmzDate(date) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function hashFile(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function stripQuotes(value) {
  return typeof value === 'string' ? value.replace(/^"|"$/g, '') : null;
}

function decodeXmlText(value) {
  return String(value)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

module.exports = {
  EMPTY_PAYLOAD_SHA256,
  buildAuthorization,
  buildCanonicalQuery,
  buildCanonicalUri,
  deleteObject,
  headObject,
  listObjectKeys,
  putObject,
  uriEncode,
};
