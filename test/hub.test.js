// -----------------------------------------------------------------------------
// The behaviour of the integration, end to end against the fake Speedport and
// the SDK's fake Gladys: presence with its departure delay, the scene events,
// the Wi-Fi switches and their guard, the reboot, the connection status, the
// password errors, "Test the connection". Every command is checked green
// (success) and red (ActionFailure with its French text).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FakeSpeedport,
  PASSWORD,
  baseConfig,
  createAll,
  createWorld,
  ids,
  later,
} from './helpers/world.js';

const PHONE = '00-00-5E-00-53-13'; // wlan-device1, connected in the fixture

async function world(t, options) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

const boxDevice = (w) => w.fake.discoveredDevices[0];
const feature = (w, key) => boxDevice(w).features.find((f) => f.external_id.endsWith(`:${key}`));

test('presence: present at once, away only after the departure delay, with events', async (t) => {
  const w = await world(t, { config: baseConfig({ away_delay: 3 }) });
  await createAll(w);
  const presence = ids(w.gladys).client(PHONE).feature('presence');
  assert.equal(w.fake.lastState(presence), 1);
  w.box.setConnected(PHONE, false);
  await later(w, 2);
  assert.equal(w.fake.lastState(presence), 1, 'still present within the delay');
  await later(w, 2);
  assert.equal(w.fake.lastState(presence), 0);
  w.box.setConnected(PHONE, true);
  await later(w, 1);
  assert.equal(w.fake.lastState(presence), 1);
  const events = w.fake.sceneEvents.map((event) => [event.key, event.data.mac]);
  assert.deepEqual(events, [
    ['device_left', '00:00:5e:00:53:13'],
    ['device_arrived', '00:00:5e:00:53:13'],
  ]);
  assert.equal(w.fake.sceneEvents[0].data.name, 'wlan-device1');
  assert.equal(w.fake.sceneEvents[0].data.ip, '192.0.2.13');
});

test('an outage of the box never sends the household away', async (t) => {
  const w = await world(t, { config: baseConfig({ away_delay: 1 }) });
  await createAll(w);
  const presence = ids(w.gladys).client(PHONE).feature('presence');
  w.box.offline = true;
  await later(w, 10);
  assert.equal(w.fake.lastState(presence), 1);
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.equal(w.fake.transports.at(-1).transport, 'unreachable');
  w.box.offline = false;
  await later(w, 1);
  assert.equal(w.fake.lastState(presence), 1);
  assert.equal(w.fake.connectionStatus.connected, true);
  assert.deepEqual(w.fake.sceneEvents, []);
});

test('Internet down and restored: one event each, with the outage length', async (t) => {
  const w = await world(t);
  await createAll(w);
  const internet = ids(w.gladys).box().feature('internet');
  w.box.setInternet(false);
  await later(w, 1);
  assert.equal(w.fake.lastState(internet), 0);
  await later(w, 4);
  w.box.setInternet(true);
  await later(w, 1);
  assert.equal(w.fake.lastState(internet), 1);
  assert.deepEqual(
    w.fake.sceneEvents.map((event) => [event.key, event.data]),
    [
      ['internet_down', {}],
      ['internet_up', { down_minutes: 5 }],
    ],
  );
});

test('Wi-Fi switch refused (red) until allowed, and the switch goes back', async (t) => {
  const w = await world(t);
  await createAll(w);
  const guest = feature(w, 'guest_wifi');
  const ack = await w.fake.setValue(boxDevice(w), guest, 1);
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /Autoriser le pilotage du Wi-Fi/);
  assert.equal(w.box.get('wlan_guest_active'), '0', 'nothing sent to the box');
  assert.equal(w.box.commands.length, 0);
  assert.equal(w.fake.lastState(guest.external_id), 0);
});

test('Wi-Fi switches once allowed (green): the box changes, the state follows', async (t) => {
  const w = await world(t, { config: baseConfig({ allow_wifi_control: true }) });
  await createAll(w);
  const guest = feature(w, 'guest_wifi');
  const ack = await w.fake.setValue(boxDevice(w), guest, 1);
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.equal(w.box.get('wlan_guest_active'), '1');
  assert.equal(w.fake.lastState(guest.external_id), 1);
  const wifi = feature(w, 'wifi');
  assert.equal((await w.fake.setValue(boxDevice(w), wifi, 0)).success, true);
  assert.equal(w.box.get('use_wlan'), '0');
  await later(w, 1);
  assert.equal(w.fake.lastState(wifi.external_id), 0);
  assert.equal(w.box.session, null, 'logged out after each command');
});

test('a Wi-Fi command the box refuses is red, with the reason', async (t) => {
  const w = await world(t, { config: baseConfig({ allow_wifi_control: true }) });
  await createAll(w);
  w.box.webSession = true;
  const ack = await w.fake.sceneAction('guest_wifi_on', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /interface web du Speedport est ouverte ailleurs/);
});

test('scene actions: guest Wi-Fi on and off, refused without the password', async (t) => {
  const w = await world(t, { config: baseConfig({ allow_wifi_control: true }) });
  assert.equal((await w.fake.sceneAction('guest_wifi_on', {})).success, true);
  assert.equal(w.box.get('wlan_guest_active'), '1');
  assert.equal((await w.fake.sceneAction('guest_wifi_off', {})).success, true);
  assert.equal(w.box.get('wlan_guest_active'), '0');
  const noPassword = await world(t, {
    config: baseConfig({ allow_wifi_control: true, password: '' }),
  });
  const ack = await noPassword.fake.sceneAction('guest_wifi_on', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /mot de passe de l'appareil/);
});

test('reboot: refused (red) by default, done (green) once allowed, a hang-up is a success', async (t) => {
  const refused = await world(t);
  const ack = await refused.fake.sceneAction('reboot_box', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /Autoriser le redémarrage/);
  assert.equal(refused.box.reboots, 0);

  const w = await world(t, { config: baseConfig({ allow_reboot: true }) });
  assert.equal((await w.fake.sceneAction('reboot_box', {})).success, true);
  assert.equal(w.box.reboots, 1);
  w.box.hangUpOnReboot = true;
  assert.equal((await w.fake.sceneAction('reboot_box', {})).success, true);
  assert.equal(w.box.reboots, 2);
  w.box.offline = true;
  const down = await w.fake.sceneAction('reboot_box', {});
  assert.equal(down.success, false, 'an order that never left is a failure');
  assert.match(down.error.fr, /ne répond pas/);
});

test('a wrong password: status in red, box states still read, no login storm', async (t) => {
  const box = new FakeSpeedport({ password: PASSWORD, lockAfter: 10 });
  const w = await world(t, { device: box, config: baseConfig({ password: 'wrong' }) });
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.match(w.fake.connectionStatus.message.fr, /mot de passe de l'appareil refusé/i);
  await createAll(w);
  assert.equal(w.fake.lastState(ids(w.gladys).box().feature('internet')), 1);
  for (let i = 0; i < 10; i += 1) {
    await later(w, 1);
  }
  assert.equal(box.logins.failed, 1, 'retried an hour later only');
  const ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /refusé/);
  assert.equal(box.logins.failed, 2, '"Test the connection" tries at once');
  await w.fake.configUpdated({ ...baseConfig(), password: PASSWORD });
  assert.equal(w.fake.connectionStatus.connected, true);
});

test('the lock of the box is respected: no login until its delay is over', async (t) => {
  const box = new FakeSpeedport({ password: PASSWORD });
  box.lockedSeconds = 600;
  const w = await world(t, { device: box });
  assert.match(w.fake.connectionStatus.message.en, /too many failed logins/i);
  const challenges = () => box.calls.filter((c) => c.path === 'data/Login.json').length;
  const before = challenges();
  await later(w, 5);
  assert.equal(challenges(), before);
  box.lockedSeconds = 0;
  await later(w, 6);
  assert.equal(w.fake.connectionStatus.connected, true);
});

test('without password: the box states, no device list, no session', async (t) => {
  const w = await world(t, { config: baseConfig({ password: '' }) });
  assert.equal(w.fake.connectionStatus.connected, true);
  assert.equal(w.fake.discoveredDevices.length, 1);
  assert.equal(w.box.logins.ok + w.box.logins.failed, 0);
  const ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, true);
  assert.match(ack.data.message.fr, /saisissez le mot de passe/);
});

test('"Test the connection": green report, red when the box is unreachable', async (t) => {
  const w = await world(t);
  const ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, true);
  assert.match(ack.data.message.en, /Connected to Speedport Smart 4 \(firmware 010139/);
  assert.match(ack.data.message.en, /Devices: 3 connected, 6 known/);
  w.box.offline = true;
  const down = await w.fake.action('test_connection', {});
  assert.equal(down.success, false);
  assert.match(down.error.fr, /ne répond pas à cette adresse/);
});

test('an address not understood is said in the status', async (t) => {
  const w = await world(t, { config: baseConfig({ host: 'ftp://nope' }) });
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.match(w.fake.connectionStatus.message.fr, /Adresse incomprise/);
  assert.equal(w.box.calls.length, 0);
});

test('a device added later gets every state at once', async (t) => {
  const w = await world(t);
  const [box] = w.fake.discoveredDevices;
  w.fake.states.length = 0;
  await w.fake.deviceCreated(box);
  const published = new Set(w.fake.states.map((state) => state.device_feature_external_id));
  for (const f of box.features) {
    assert.ok(published.has(f.external_id), f.name);
  }
});

test('only changes are published, and a heartbeat after 6 hours', async (t) => {
  const w = await world(t);
  await createAll(w);
  const count = () => w.fake.states.length;
  const before = count();
  await later(w, 1);
  await later(w, 1);
  const internet = ids(w.gladys).box().feature('internet');
  const internetStates = () =>
    w.fake.states.filter((s) => s.device_feature_external_id === internet).length;
  const once = internetStates();
  assert.ok(count() - before <= 6, `${count() - before} states for two unchanged readings`);
  await later(w, 6 * 60);
  assert.equal(internetStates(), once + 1);
});

test('another box at the same address: same device, its readings start over', async (t) => {
  const w = await world(t);
  const id = boxDevice(w).external_id;
  w.box.set('serial_number', 'S000000000000002');
  await later(w, 1);
  assert.equal(w.fake.discoveredDevices[0].external_id, id);
  assert.equal(w.hub.box.serial, 'S000000000000002');
});

test('the box keeps its id when a reading lacks the serial number', async (t) => {
  const w = await world(t);
  const id = boxDevice(w).external_id;
  const serial = w.box.get('serial_number');
  w.box.set('serial_number', undefined);
  await later(w, 1);
  assert.equal(w.fake.discoveredDevices[0].external_id, id);
  w.box.set('serial_number', serial);
  await later(w, 1);
  assert.equal(w.fake.discoveredDevices[0].external_id, id);
});

test('a serial number given late does not make a new device', async (t) => {
  const box = new FakeSpeedport({ password: PASSWORD });
  const serial = box.get('serial_number');
  box.set('serial_number', undefined);
  const w = await world(t, { device: box });
  const id = boxDevice(w).external_id;
  box.set('serial_number', serial);
  await later(w, 1);
  assert.equal(w.fake.discoveredDevices[0].external_id, id);
});

test('without serial number, the id does not follow the address', async (t) => {
  const box = new FakeSpeedport({ password: PASSWORD });
  box.set('serial_number', undefined);
  const w = await world(t, { device: box });
  assert.equal(boxDevice(w).external_id, ids(w.gladys).box('speedport').device);
});

test('a refused password: the commands are refused at once, no new login', async (t) => {
  const box = new FakeSpeedport({ password: `not-${PASSWORD}` });
  const w = await world(t, { device: box, config: baseConfig({ allow_wifi_control: true }) });
  const failed = box.logins.failed;
  const ack = await w.fake.sceneAction('guest_wifi_on', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /Mot de passe de l'appareil refusé/);
  assert.equal(box.logins.failed, failed);
});
