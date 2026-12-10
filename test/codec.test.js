// -----------------------------------------------------------------------------
// The encryption of the Speedport web interface, checked byte for byte against
// real captures of a Speedport Smart 3 (test/fixtures/speedport/captures-smart3.json).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_KEY,
  decode,
  decrypt,
  encrypt,
  flatten,
  keyBytes,
  loginProof,
} from '../src/speedport/codec.js';
import { fixture } from './helpers/fakeSpeedport.js';

const captures = fixture('captures-smart3');

test('the getChallenge request is encrypted as the box expects (fixed key)', () => {
  const { plain, cipher } = captures.defaultKeyRequest;
  assert.equal(encrypt(plain, DEFAULT_KEY), cipher);
  assert.equal(decrypt(cipher, DEFAULT_KEY), plain);
});

test('the challenge of a real box decodes with the fixed key', () => {
  const doc = decode(captures.challengeResponse.cipher, [DEFAULT_KEY]);
  assert.equal(doc.status, 'ok');
  assert.equal(doc.challenge, captures.challengeResponse.challenge);
});

test('the login request is encrypted with the challenge, as a real browser did', () => {
  const { challenge, plain, cipher } = captures.loginRequest;
  assert.equal(encrypt(plain, challenge), cipher);
});

test('the login answer of a real box decodes (challenge tried first, then the fixed key)', () => {
  const doc = decode(captures.loginResponse.cipher, [captures.loginRequest.challenge, DEFAULT_KEY]);
  assert.equal(doc.login, 'success');
  assert.equal(doc.dsl_link_status, 'online');
});

test('a wrong key, garbage or an empty body decode to null; plain JSON decodes', () => {
  const other = 'AF22090AA85785D29936E4FA641075E8789C0DC8D4054708E241152897B94D35';
  assert.equal(decrypt(captures.challengeResponse.cipher, other), null);
  assert.equal(decode(captures.challengeResponse.cipher, [other]), null);
  assert.equal(decode('<html>login</html>'), null);
  assert.equal(decode(''), null);
  assert.deepEqual(decode('[{"vartype":"value","varid":"a","varvalue":"1"}]'), { a: '1' });
  assert.equal(keyBytes('xyz'), null);
  assert.equal(keyBytes('abcd'), null);
});

test('flatten: templates become objects gathered by id, the first duplicate wins', () => {
  const doc = flatten([
    { vartype: 'value', varid: 'bngscrat', varvalue: '1' },
    { vartype: 'value', varid: 'bngscrat', varvalue: '9' },
    {
      vartype: 'template',
      varid: 'addmdevice',
      varvalue: [{ vartype: 'value', varid: 'mdevice_mac', varvalue: 'AA' }],
    },
    {
      vartype: 'template',
      varid: 'addmdevice',
      varvalue: [{ vartype: 'value', varid: 'mdevice_mac', varvalue: 'BB' }],
    },
  ]);
  assert.equal(doc.bngscrat, '1');
  assert.deepEqual(doc.addmdevice, [{ mdevice_mac: 'AA' }, { mdevice_mac: 'BB' }]);
});

test('the login proof is SHA-256 of "challenge:password" in hex', () => {
  // echo -n 'C9EA:pw' | sha256sum
  assert.equal(
    loginProof('C9EA', 'pw'),
    'd320277643afb6ccfcd1e9471bf2a477ff3fca648088aefd40921e0cf81ac5af',
  );
  assert.notEqual(loginProof('C9EB', 'pw'), loginProof('C9EA', 'pw'));
});
