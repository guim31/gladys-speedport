// -----------------------------------------------------------------------------
// The encryption of the Speedport web interface (Speedport Smart 3, Smart 4
// and their variants). The JavaScript of the web interface (SJCL) encrypts
// every form it posts, and the box encrypts the JSON files it serves under
// /data, with AES-CCM:
//
//   - the key is 32 bytes given in hex: a fixed key known to every box for
//     the public files (Status.json, the login exchange), the challenge of
//     the login for everything that belongs to the session;
//   - the nonce is the first 8 bytes of the key, there is no associated data,
//     and the tag (16 bytes) follows the ciphertext; the whole is sent in hex.
//
// Some firmwares serve a file in plain JSON: decode() accepts both.
// Checked against captures of a real Speedport Smart 3 (test/codec.test.js).
// (Protocol: Andre0512/speedport-api, hacki11/ioBroker.speedport.)
// -----------------------------------------------------------------------------

import { createCipheriv, createDecipheriv, createHash } from 'node:crypto';

export const DEFAULT_KEY = 'cdc0cac1280b516e674f0057e4929bca84447cca8425007e33a88a5cf598a190';

const TAG_BYTES = 16;
const NONCE_BYTES = 8;
const HEX = /^[0-9a-f]+$/i;

/** A key given in hex (16, 24 or 32 bytes), or null. */
export function keyBytes(hex) {
  if (typeof hex !== 'string' || !HEX.test(hex) || hex.length % 2 !== 0) {
    return null;
  }
  const key = Buffer.from(hex, 'hex');
  return [16, 24, 32].includes(key.length) ? key : null;
}

const cipherName = (key) => `aes-${key.length * 8}-ccm`;

/** Encrypt a text (a form body) as the web interface does: hex of ciphertext + tag. */
export function encrypt(text, hexKey = DEFAULT_KEY) {
  const key = keyBytes(hexKey);
  if (!key) {
    throw new Error('Invalid key');
  }
  const cipher = createCipheriv(cipherName(key), key, key.subarray(0, NONCE_BYTES), {
    authTagLength: TAG_BYTES,
  });
  const data = Buffer.concat([cipher.update(Buffer.from(String(text), 'utf8')), cipher.final()]);
  return Buffer.concat([data, cipher.getAuthTag()]).toString('hex');
}

/** Decrypt a hex payload; null when the key does not fit (wrong key or not encrypted). */
export function decrypt(payload, hexKey = DEFAULT_KEY) {
  const key = keyBytes(hexKey);
  const text = typeof payload === 'string' ? payload.trim() : '';
  if (!key || !HEX.test(text) || text.length % 2 !== 0 || text.length <= TAG_BYTES * 2) {
    return null;
  }
  const buffer = Buffer.from(text, 'hex');
  try {
    const decipher = createDecipheriv(cipherName(key), key, key.subarray(0, NONCE_BYTES), {
      authTagLength: TAG_BYTES,
    });
    decipher.setAuthTag(buffer.subarray(buffer.length - TAG_BYTES));
    const plain = Buffer.concat([
      decipher.update(buffer.subarray(0, buffer.length - TAG_BYTES)),
      decipher.final(),
    ]);
    return plain.toString('utf8');
  } catch {
    return null;
  }
}

/** Whether a body looks like an encrypted payload (hex only, longer than a tag). */
export const looksEncrypted = (payload) =>
  typeof payload === 'string' &&
  HEX.test(payload.trim()) &&
  payload.trim().length > TAG_BYTES * 2 &&
  payload.trim().length % 2 === 0;

/**
 * Flatten a Speedport document: a list of `{ vartype, varid, varvalue }`.
 * A `varvalue` that is itself a list (a "template": one device, one call…)
 * becomes an object, and the entries of the same `varid` gather in an array.
 * @returns {Record<string, unknown>}
 */
export function flatten(document) {
  if (document && typeof document === 'object' && !Array.isArray(document)) {
    return { ...document };
  }
  if (!Array.isArray(document)) {
    throw new Error('Not a Speedport document');
  }
  const result = {};
  for (const item of document) {
    if (!item || typeof item !== 'object' || typeof item.varid !== 'string') {
      continue;
    }
    if (Array.isArray(item.varvalue)) {
      const entry = {};
      for (const sub of item.varvalue) {
        if (sub && typeof sub.varid === 'string') {
          entry[sub.varid] = sub.varvalue;
        }
      }
      (result[item.varid] ??= []).push(entry);
    } else if (!(item.varid in result)) {
      // A few ids appear twice in the same file (bngscrat, acsreach…), with
      // the same value: the first one wins.
      result[item.varid] = item.varvalue;
    }
  }
  return result;
}

/**
 * Decode a body of the box: encrypted with one of the keys (tried in order),
 * or plain JSON. Returns the flattened document, or null when nothing fits.
 */
export function decode(body, keys = [DEFAULT_KEY]) {
  const text = typeof body === 'string' ? body.trim() : '';
  if (!text) {
    return null;
  }
  const candidates = [];
  if (looksEncrypted(text)) {
    for (const key of keys) {
      const plain = key ? decrypt(text, key) : null;
      if (plain !== null) {
        candidates.push(plain);
        break;
      }
    }
  } else {
    candidates.push(text);
  }
  for (const candidate of candidates) {
    try {
      return flatten(JSON.parse(candidate));
    } catch {
      // not JSON
    }
  }
  return null;
}

/** The login proof: SHA-256 of "challenge:password", in hex. */
export const loginProof = (challenge, password) =>
  createHash('sha256').update(`${challenge}:${password}`, 'utf8').digest('hex');

/** A form body, encoded as the web interface does (application/x-www-form-urlencoded). */
export const formBody = (fields) => new URLSearchParams(fields).toString();
