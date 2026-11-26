const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const {
  EMPTY_PAYLOAD_SHA256,
  buildAuthorization,
  buildCanonicalQuery,
  buildCanonicalUri,
  deleteObject,
  headObject,
  listObjectKeys,
  putObject,
  uriEncode,
} = require('../backup/s3');

/**
 * Podpis a komunikace s úložištěm kompatibilním s S3.
 *
 * Podpis SigV4 je kód, kde se chyba neprojeví jako výjimka, ale jako
 * `403 SignatureDoesNotMatch` od úložiště - tedy až v provozu, u zálohy, na
 * kterou se nikdo nekouká, dokud ji nepotřebuje. Vlastní implementace podpisu
 * (abych do image netahal celé AWS SDK) si tedy test zaslouží dvakrát.
 *
 * Očekávané podpisy níž nejsou spočítané tímhle kódem. Vznikly nezávisle
 * z `botocore` (referenční knihovna od AWS, Python) nad týmiž vstupy
 * a zamrzlými hodinami. Kdyby kterýkoli z nich přestal vycházet, znamená to
 * rozdíl proti tomu, co čeká R2, B2 i S3.
 */

const AMZ_DATE = '20261125T021700Z';
const CONFIG = {
  accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
};

function sign({ method, bucket, key, query = {}, endpoint, region, payload }) {
  const url = new URL(endpoint);
  const host = url.port ? `${url.hostname}:${url.port}` : url.hostname;
  const payloadHash = crypto.createHash('sha256').update(payload, 'utf8').digest('hex');

  return buildAuthorization(
    { ...CONFIG, region },
    {
      method,
      canonicalUri: buildCanonicalUri(bucket, key),
      canonicalQuery: buildCanonicalQuery(query),
      signedHeaders: { host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': AMZ_DATE },
      payloadHash,
      amzDate: AMZ_DATE,
    }
  );
}

function signatureOf(authorization) {
  return authorization.split('Signature=')[1];
}

const R2 = 'https://abc123.r2.cloudflarestorage.com';

test('podpisy sedí na referenční implementaci od AWS', () => {
  const vectors = [
    {
      label: 'PUT zálohy do korene kešny',
      request: {
        method: 'PUT',
        bucket: 'openclimb-backup',
        key: 'openclimb-20261125T021700Z.dump',
        endpoint: R2,
        region: 'auto',
        payload: 'obsah dumpu',
      },
      signature: '8ca92192867349a3406466058d1f622f3ce9a301776d6247f669e867c3703622',
    },
    {
      label: 'PUT do podsložky',
      request: {
        method: 'PUT',
        bucket: 'openclimb-backup',
        key: 'zalohy/produkce/openclimb-20261125T021700Z.dump',
        endpoint: 'https://s3.us-west-004.backblazeb2.com',
        region: 'us-west-004',
        payload: 'x',
      },
      signature: '00370a5561fad9488bec7996e3d22193da84a578e7b5cdf829ef40e8afee1486',
    },
    {
      label: 'výpis obsahu kešny',
      request: {
        method: 'GET',
        bucket: 'openclimb-backup',
        key: '',
        query: { 'list-type': '2', 'max-keys': '1000', prefix: 'zalohy/' },
        endpoint: R2,
        region: 'auto',
        payload: '',
      },
      signature: '6b7de62011f748440f3d3fc2142d542e3d293a91174796fb934824313074f2d2',
    },
    {
      label: 'výpis s pokračovacím tokenem (obsahuje / i =)',
      request: {
        method: 'GET',
        bucket: 'openclimb-backup',
        key: '',
        query: {
          'list-type': '2',
          'max-keys': '1000',
          prefix: 'zalohy/',
          'continuation-token': '1ueGcxLPRx1Tr/XYExHnhbYLgveDs2J/wm36Hy4vbOwM=',
        },
        endpoint: R2,
        region: 'auto',
        payload: '',
      },
      signature: '7d5b8ebd3233076d52a7d563150e8fb93c0977290da51fc1090534680854b903',
    },
    {
      label: 'HEAD po nahrání',
      request: {
        method: 'HEAD',
        bucket: 'openclimb-backup',
        key: 'openclimb-20261125T021700Z.dump',
        endpoint: R2,
        region: 'auto',
        payload: '',
      },
      signature: '89c7743c21464829c76f640901f8f2cc97e2d0b4d8d8b19c7189dccfaeb9e8f6',
    },
    {
      label: 'DELETE staré zálohy',
      request: {
        method: 'DELETE',
        bucket: 'openclimb-backup',
        key: 'zalohy/openclimb-20261001T021700Z.dump',
        endpoint: R2,
        region: 'auto',
        payload: '',
      },
      signature: '507d25930a665efa840d0e240172e914fd9fccff71579bea701445342844762a',
    },
    {
      label: 'klíč s mezerou a diakritikou',
      request: {
        method: 'PUT',
        bucket: 'openclimb-backup',
        key: 'zalohy/Hřensko záloha (1).dump',
        endpoint: R2,
        region: 'auto',
        payload: 'y',
      },
      signature: '4042d9110dc85b89f8884a9ad1acc9910a74c11b31c85300a93f0401f3e36c0d',
    },
    {
      label: "klíč se znaky !'()*~+",
      request: {
        method: 'PUT',
        bucket: 'openclimb-backup',
        key: "a!b'c(d)e*f~g+h.dump",
        endpoint: R2,
        region: 'auto',
        payload: 'z',
      },
      signature: '13251c8e141da197a7ba1ce4b8119d7cd984637b6f01b6abc3557b37ea5bb3cf',
    },
    {
      label: 'endpoint s portem (MinIO na localhostu)',
      request: {
        method: 'PUT',
        bucket: 'openclimb-backup',
        key: 'openclimb-20261125T021700Z.dump',
        endpoint: 'http://127.0.0.1:9000',
        region: 'us-east-1',
        payload: 'q',
      },
      signature: '687deac1b8dfa00a3a53c79e688cd0a725c90d09e9645c507e392b60be1a1063',
    },
  ];

  for (const vector of vectors) {
    assert.equal(signatureOf(sign(vector.request)), vector.signature, vector.label);
  }
});

test('v podpisu je rozhodující i jediný znak', () => {
  // Kontrola, že testy výš nejsou jen přepsaný výstup: kdyby podpis na
  // drobné změně vstupu nezávisel, nehlídaly by nic.
  const base = {
    method: 'PUT',
    bucket: 'openclimb-backup',
    key: 'openclimb-20261125T021700Z.dump',
    endpoint: R2,
    region: 'auto',
    payload: 'obsah dumpu',
  };
  const original = signatureOf(sign(base));

  assert.notEqual(original, signatureOf(sign({ ...base, payload: 'obsah dumpü' })));
  assert.notEqual(original, signatureOf(sign({ ...base, key: `${base.key} ` })));
  assert.notEqual(original, signatureOf(sign({ ...base, region: 'us-east-1' })));
  assert.notEqual(original, signatureOf(sign({ ...base, method: 'GET' })));
});

test('cesta se adresuje stylem endpoint/bucket/klíč', () => {
  // Path-style, protože virtuální hostname (bucket.endpoint) neumí každé
  // úložiště. R2, B2 i MinIO rozumí tomuhle.
  assert.equal(buildCanonicalUri('bucket', 'a.dump'), '/bucket/a.dump');
  assert.equal(buildCanonicalUri('bucket', 'zalohy/a.dump'), '/bucket/zalohy/a.dump');
  assert.equal(buildCanonicalUri('bucket', ''), '/bucket');
  assert.equal(buildCanonicalUri('bucket', 'zalohy//a.dump'), '/bucket/zalohy/a.dump', 'dvojité lomítko se slučuje');
});

test('kódování znaků odpovídá SigV4, ne encodeURIComponent', () => {
  // `encodeURIComponent` nechává !'()* nezakódované. Rozdíl v jediném znaku
  // znamená jiný podpis a 403 od úložiště.
  assert.equal(uriEncode("a!b'c(d)e*f"), 'a%21b%27c%28d%29e%2Af');
  assert.equal(uriEncode('~'), '~', 'vlnovka se naopak kódovat nesmí');
  assert.equal(uriEncode('a b'), 'a%20b');
  assert.equal(uriEncode('a+b'), 'a%2Bb');
  assert.equal(uriEncode('a/b'), 'a%2Fb');
});

test('parametry dotazu se řadí podle zakódovaného jména', () => {
  assert.equal(
    buildCanonicalQuery({ prefix: 'zalohy/', 'list-type': '2', 'continuation-token': 'a=b' }),
    'continuation-token=a%3Db&list-type=2&prefix=zalohy%2F'
  );
  assert.equal(buildCanonicalQuery({}), '');
});

/** Úložiště nastavené na místní stub server. */
function stubConfig(port) {
  return {
    bucket: 'openclimb-backup',
    endpoint: `http://127.0.0.1:${port}`,
    region: 'auto',
    prefix: 'zalohy',
    ...CONFIG,
  };
}

/**
 * Stub úložiště.
 *
 * Podpis už hlídají testy výš; tady jde o to ostatní: že se tělo souboru
 * vůbec odešle, že se pošle správná délka, že se stránkovaný výpis dojde
 * do konce a že chybová odpověď skončí čitelnou výjimkou.
 */
async function withStub(handler, run) {
  const requests = [];
  const server = http.createServer((request, response) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
      const record = {
        method: request.method,
        url: request.url,
        headers: request.headers,
        body: Buffer.concat(chunks),
      };
      requests.push(record);
      handler(record, response, requests.length);
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    return await run(server.address().port, requests);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function withTempFile(contents, run) {
  const directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'openclimb-backup-test-'));
  const filePath = path.join(directory, 'openclimb-20261125T021700Z.dump');
  await fs.promises.writeFile(filePath, contents);
  try {
    return await run(filePath);
  } finally {
    await fs.promises.rm(directory, { recursive: true, force: true });
  }
}

test('nahrání pošle obsah souboru, jeho délku a hash', async () => {
  const contents = Buffer.from('tohle je obsah dumpu'.repeat(100));
  const expectedHash = crypto.createHash('sha256').update(contents).digest('hex');

  await withTempFile(contents, async (filePath) => {
    const result = await withStub(
      (_record, response) => {
        response.writeHead(200, { etag: '"abc123"' });
        response.end();
      },
      async (port, requests) => {
        const uploaded = await putObject(stubConfig(port), 'zalohy/openclimb-20261125T021700Z.dump', filePath);

        assert.equal(requests.length, 1);
        const [request] = requests;
        assert.equal(request.method, 'PUT');
        assert.equal(request.url, '/openclimb-backup/zalohy/openclimb-20261125T021700Z.dump');
        assert.equal(request.headers['content-length'], String(contents.length));
        assert.equal(request.headers['x-amz-content-sha256'], expectedHash);
        assert.ok(request.headers.authorization.startsWith('AWS4-HMAC-SHA256 Credential='));
        assert.deepEqual(request.body, contents, 'tělo souboru musí dojít celé');
        return uploaded;
      }
    );

    assert.equal(result.etag, 'abc123', 'uvozovky z ETagu se odřezávají');
    assert.equal(result.size, contents.length);
  });
});

test('HEAD vrátí velikost, podle které se nahrání ověřuje', async () => {
  const result = await withStub(
    (_record, response) => {
      response.writeHead(200, { 'content-length': '12345', etag: '"xyz"' });
      response.end();
    },
    async (port, requests) => {
      const head = await headObject(stubConfig(port), 'zalohy/a.dump');
      assert.equal(requests[0].method, 'HEAD');
      return head;
    }
  );

  assert.equal(result.size, 12345);
  assert.equal(result.etag, 'xyz');
});

test('mazání bere i odpověď 204 bez těla', async () => {
  await withStub(
    (_record, response) => {
      response.writeHead(204);
      response.end();
    },
    async (port, requests) => {
      await deleteObject(stubConfig(port), 'zalohy/a.dump');
      assert.equal(requests[0].method, 'DELETE');
      assert.equal(requests[0].url, '/openclimb-backup/zalohy/a.dump');
    }
  );
});

test('výpis projde všechny stránky, ne jen první', async () => {
  // Bez dotažení stránek by se po tisícovce záloh přestalo uklízet a kešna
  // by rostla dál - tiše, protože první stránka vypadá v pořádku.
  const firstPage = `<?xml version="1.0"?>
    <ListBucketResult>
      <IsTruncated>true</IsTruncated>
      <Contents><Key>zalohy/openclimb-20261101T021700Z.dump</Key></Contents>
      <Contents><Key>zalohy/openclimb-20261102T021700Z.dump</Key></Contents>
      <NextContinuationToken>token&amp;dalsi</NextContinuationToken>
    </ListBucketResult>`;
  const secondPage = `<?xml version="1.0"?>
    <ListBucketResult>
      <IsTruncated>false</IsTruncated>
      <Contents><Key>zalohy/openclimb-20261103T021700Z.dump</Key></Contents>
    </ListBucketResult>`;

  const keys = await withStub(
    (_record, response, callNumber) => {
      response.writeHead(200, { 'content-type': 'application/xml' });
      response.end(callNumber === 1 ? firstPage : secondPage);
    },
    async (port, requests) => {
      const found = await listObjectKeys(stubConfig(port), 'zalohy');

      assert.equal(requests.length, 2, 'druhá stránka se musí dotáhnout');
      assert.ok(requests[0].url.includes('prefix=zalohy%2F'));
      assert.ok(!requests[0].url.includes('continuation-token'));
      assert.ok(
        requests[1].url.includes('continuation-token=token%26dalsi'),
        `token se musí poslat zpátky, url: ${requests[1].url}`
      );
      return found;
    }
  );

  assert.deepEqual(keys, [
    'zalohy/openclimb-20261101T021700Z.dump',
    'zalohy/openclimb-20261102T021700Z.dump',
    'zalohy/openclimb-20261103T021700Z.dump',
  ]);
});

test('chybová odpověď skončí výjimkou s textem od úložiště', async () => {
  await withStub(
    (_record, response) => {
      response.writeHead(403, { 'content-type': 'application/xml' });
      response.end('<Error><Code>SignatureDoesNotMatch</Code></Error>');
    },
    async (port) => {
      await assert.rejects(
        () => listObjectKeys(stubConfig(port), 'zalohy'),
        (error) => {
          assert.match(error.message, /403/);
          assert.match(error.message, /SignatureDoesNotMatch/, 'text od úložiště je to jediné vodítko');
          return true;
        }
      );
    }
  );
});

test('neúspěšný HEAD hlásí aspoň stavový kód', async () => {
  // Na HEAD se tělo odpovědi podle HTTP neposílá, takže se z něj víc než
  // stavový kód vytáhnout nedá. I tak musí běh spadnout, ne pokračovat
  // s pocitem, že záloha v kešně leží.
  await withStub(
    (_record, response) => {
      response.writeHead(404);
      response.end();
    },
    async (port) => {
      await assert.rejects(
        () => headObject(stubConfig(port), 'zalohy/a.dump'),
        /404 na HEAD \/openclimb-backup\/zalohy\/a\.dump/
      );
    }
  );
});

test('prázdný payload má známý hash', () => {
  assert.equal(EMPTY_PAYLOAD_SHA256, crypto.createHash('sha256').update('').digest('hex'));
});
