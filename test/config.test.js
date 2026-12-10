// -----------------------------------------------------------------------------
// The normalization of the configuration (src/config.js).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig, parseAddress } from '../src/config.js';

test('the address: IP, name, port, URL copied from the browser, https', () => {
  assert.deepEqual(parseAddress('192.0.2.1'), { host: '192.0.2.1', port: null, secure: false });
  assert.deepEqual(parseAddress('speedport.ip'), {
    host: 'speedport.ip',
    port: null,
    secure: false,
  });
  assert.deepEqual(parseAddress(' 192.0.2.1:8080 '), {
    host: '192.0.2.1',
    port: 8080,
    secure: false,
  });
  assert.deepEqual(parseAddress('http://192.0.2.1/html/login/index.html'), {
    host: '192.0.2.1',
    port: null,
    secure: false,
  });
  assert.deepEqual(parseAddress('https://192.0.2.1'), {
    host: '192.0.2.1',
    port: null,
    secure: true,
  });
  assert.equal(parseAddress('ftp://192.0.2.1'), null);
  assert.equal(parseAddress('http://admin:pw@192.0.2.1'), null, 'no credentials in the address');
  assert.equal(parseAddress(''), null);
});

test('defaults, bounds and fallbacks', () => {
  const config = normalizeConfig({});
  assert.equal(config.host, 'speedport.ip', 'an empty address is the name of the box');
  assert.equal(config.invalidHost, false);
  assert.equal(config.pollIntervalMs, 60_000);
  assert.equal(config.awayDelayMs, 5 * 60_000);
  assert.equal(config.allowWifiControl, false);
  assert.equal(config.allowReboot, false);
  assert.equal(config.language, 'fr');
  const custom = normalizeConfig({
    host: 'nope://x',
    password: ' spaced ',
    poll_interval: 300,
    away_delay: '2,6',
    allow_wifi_control: 'true',
    allow_reboot: true,
    language: 'xx',
  });
  assert.equal(custom.host, null);
  assert.equal(custom.invalidHost, true);
  assert.equal(custom.password, ' spaced ');
  assert.equal(custom.pollIntervalMs, 300_000);
  assert.equal(custom.awayDelayMs, 3 * 60_000);
  assert.equal(custom.allowWifiControl, true);
  assert.equal(custom.allowReboot, true);
  assert.equal(custom.language, 'fr');
  assert.equal(normalizeConfig({ poll_interval: '15' }).pollIntervalMs, 60_000);
  assert.equal(normalizeConfig({ away_delay: 500 }).awayDelayMs, 60 * 60_000);
});
