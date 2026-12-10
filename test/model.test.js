// -----------------------------------------------------------------------------
// What the integration keeps of Status.json and DeviceList.json
// (src/speedport/model.js), on the fixtures of a Smart 3 and a Smart 4.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flatten } from '../src/speedport/codec.js';
import { mbps, normalizeMac, parseDevices, parseStatus } from '../src/speedport/model.js';
import { fixture } from './helpers/fakeSpeedport.js';

const NOW = new Date(2026, 11, 1, 10, 0, 0).getTime();

test('Smart 4 status: identity, line, rates in Mbit/s, time online, Wi-Fi', () => {
  const status = parseStatus(flatten(fixture('status-smart4')), NOW);
  assert.deepEqual(status, {
    model: 'Speedport Smart 4',
    serial: 'S000000000000001',
    firmware: '010139.4.4.000.0',
    internet: true,
    dslLink: true,
    dslDownload: 204.41,
    dslUpload: 42.46,
    internetDownload: 192.41,
    internetUpload: 39.97,
    // inet_uptime 2026-11-28 04:12:09, local time
    connectedSeconds: 3 * 86_400 + 5 * 3600 + 47 * 60 + 51,
    wifi: true,
    guestWifi: false,
    wifiSsid: 'Example-Home',
    guestSsid: 'Example-Guest',
    rebooting: false,
  });
});

test('Smart 3 status (real header): no serial nor rates, days_online and time_online', () => {
  const status = parseStatus(flatten(fixture('status-smart3')), NOW);
  assert.equal(status.model, 'Speedport Smart 3');
  assert.equal(status.serial, null);
  assert.equal(status.internet, true);
  assert.equal(status.dslLink, true);
  assert.equal(status.dslDownload, null);
  assert.equal(status.connectedSeconds, 7 * 86_400 + 18 * 3600 + 38 * 60 + 13);
  assert.equal(status.wifi, null);
});

test('offline, odd and missing fields give null, never a made-up value', () => {
  const status = parseStatus(
    {
      onlinestatus: 'offline',
      dsl_link_status: 'training',
      dsl_downstream: '0',
      inet_uptime: '1970-01-01 00:00:00',
      wlan_guest_active: 'true',
    },
    NOW,
  );
  assert.equal(status.internet, false);
  assert.equal(status.dslLink, null);
  assert.equal(status.dslDownload, null);
  assert.equal(status.connectedSeconds, null);
  assert.equal(status.guestWifi, true);
  assert.equal(parseStatus({ inet_uptime: '1970-01-01 00:00:00' }, NOW).connectedSeconds, null);
  assert.equal(mbps('abc'), null);
  assert.equal(mbps(1_500_000), 1.5);
});

test('MAC addresses: dashes or colons, lowercase; malformed ones dropped', () => {
  assert.equal(normalizeMac('00-00-5E-00-53-1A'), '00:00:5e:00:53:1a');
  assert.equal(normalizeMac('00:00:5e:00:53:1a'), '00:00:5e:00:53:1a');
  assert.equal(normalizeMac('0-00-5E-00-53-FF'), null);
  assert.equal(normalizeMac('00:00:00:00:00:00'), null);
  assert.equal(normalizeMac(null), null);
});

test('device list with one list per link (real Smart 3 capture)', () => {
  const devices = parseDevices(flatten(fixture('devicelist-smart3-lists')));
  // 7 entries, one with a malformed MAC address.
  assert.equal(devices.length, 6);
  const byName = Object.fromEntries(devices.map((device) => [device.name, device]));
  assert.deepEqual(byName.Steckdose, {
    mac: '00:00:5e:00:53:12',
    name: 'Steckdose',
    ip: '192.0.2.12',
    connected: true,
    link: 'lan',
  });
  assert.equal(byName['wlan-device1'].link, 'wlan');
  assert.equal(byName.Handy2.link, 'wlan5');
  assert.equal(byName.Handy.connected, false);
  assert.equal(devices.filter((device) => device.connected).length, 3);
});

test('device list with a single list (real Smart 3 capture): link from mdevice_type', () => {
  const devices = parseDevices(flatten(fixture('devicelist-smart3-single')));
  assert.deepEqual(
    devices.map((device) => [device.mac, device.link, device.connected]),
    [
      ['00:00:5e:00:53:10', 'lan', true],
      ['00:00:5e:00:53:11', 'lan', true],
    ],
  );
});

test('a device in two lists keeps its connected entry', () => {
  const devices = parseDevices({
    addmwlandevice: [{ mdevice_mac: '00-00-5E-00-53-30', mdevice_connected: '0' }],
    addmwlan5device: [{ mdevice_mac: '00-00-5E-00-53-30', mdevice_connected: '1' }],
  });
  assert.deepEqual(devices, [
    { mac: '00:00:5e:00:53:30', name: null, ip: null, connected: true, link: 'wlan5' },
  ]);
});

test('a device list without any list is an error, not "nobody connected"', () => {
  assert.throws(() => parseDevices({ status: 'ok' }), { kind: 'protocol' });
  assert.deepEqual(parseDevices({ addmdevice: [] }), []);
});

test('the main Wi-Fi of a Smart 3 (wlan_active)', () => {
  assert.equal(parseStatus({ wlan_active: '1' }, 0).wifi, true);
  assert.equal(parseStatus({ use_wlan: '0', wlan_active: '1' }, 0).wifi, false);
});
