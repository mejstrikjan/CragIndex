const { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } = require('node:crypto');

function createPasswordHash(password) {
  const normalizedPassword = requirePassword(password);
  const salt = randomBytes(16).toString('hex');
  const derivedKey = scryptSync(normalizedPassword, salt, 64).toString('hex');
  return `scrypt:${salt}:${derivedKey}`;
}

function verifyPasswordHash(password, storedHash) {
  const normalizedPassword = requirePassword(password);
  if (typeof storedHash !== 'string' || !storedHash.startsWith('scrypt:')) {
    return false;
  }

  const [, salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) {
    return false;
  }

  const actualBuffer = Buffer.from(scryptSync(normalizedPassword, salt, 64).toString('hex'), 'hex');
  const expectedBuffer = Buffer.from(expectedHex, 'hex');
  if (actualBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return timingSafeEqual(actualBuffer, expectedBuffer);
}

function createOpaqueToken() {
  return randomBytes(32).toString('base64url');
}

function hashSessionToken(token) {
  return createHash('sha256').update(String(token || ''), 'utf8').digest('hex');
}

function createId(prefix) {
  return `${prefix}-${randomUUID()}`;
}

function requirePassword(password) {
  if (typeof password !== 'string' || !password.trim()) {
    throw new Error('Password must be a non-empty string.');
  }
  return password.trim();
}

module.exports = {
  createId,
  createOpaqueToken,
  createPasswordHash,
  hashSessionToken,
  verifyPasswordHash,
};
