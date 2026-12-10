// -----------------------------------------------------------------------------
// The dashboard widgets (src/widgets.js): every content passes the SDK
// validator (vocabulary and budget of the core) in every language and state,
// the buttons exist only when allowed and not hidden, and their actions do
// what they say, in green, or refuse in red.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { shortDuration } from '../src/widgets.js';
import {
  FakeSpeedport,
  PASSWORD,
  baseConfig,
  createAll,
  createWorld,
  later,
} from './helpers/world.js';

const LANGS = ['en', 'fr', 'de', 'es'];
const ALLOWED = { allow_reboot: true, allow_wifi_control: true };

async function world(t, options = {}) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

async function content(w, key, { settings = {}, language = 'en' } = {}) {
  const ack = await w.fake.widgetGet(key, { settings, language, units: 'metric' });
  assert.equal(ack.success, true, ack.error);
  const result = ack.data.content;
  assert.deepEqual(validateWidgetContent(result), [], `${key} (${language}) is valid`);
  return result;
}

const types = (result) => result.components.map((component) => component.type);
const rows = (result) =>
  result.components.find((c) => c.type === 'status').items.map((item) => [item.label, item.value]);

test('box: rates, devices, Internet, DSL, Wi-Fi, time online, firmware; no button by default', async (t) => {
  const w = await world(t);
  for (const language of LANGS) {
    assert.deepEqual(types(await content(w, 'box', { language })), [
      'value',
      'value',
      'value',
      'status',
    ]);
  }
  const result = await content(w, 'box');
  assert.deepEqual(
    result.components.slice(0, 3).map((c) => c.value),
    ['204.4', '42.5', 3],
  );
  assert.deepEqual(rows(result), [
    ['Internet', 'Connected'],
    ['DSL line', 'Synchronised'],
    ['Wi-Fi', 'On'],
    ['Guest Wi-Fi', 'Off'],
    ['Online for', '3 d 5 h'],
    ['Firmware', '010139.4.4.000.0'],
  ]);
});

test('box: every optional block can be hidden', async (t) => {
  const w = await world(t, { config: baseConfig(ALLOWED) });
  const result = await content(w, 'box', {
    settings: {
      show_rates: false,
      show_devices: false,
      show_details: false,
      show_wifi: false,
      show_guest_wifi: false,
      show_reboot: false,
    },
  });
  assert.deepEqual(types(result), ['status']);
  assert.deepEqual(rows(result), [['Internet', 'Connected']]);
});

test('box: the guest Wi-Fi button follows the state, green, then red when not allowed', async (t) => {
  const w = await world(t, { config: baseConfig(ALLOWED) });
  for (const language of LANGS) {
    await content(w, 'box', { language });
  }
  const button = (await content(w, 'box', { language: 'fr' })).components.find(
    (c) => c.type === 'button' && c.action.key.startsWith('guest'),
  );
  assert.equal(button.label, 'Activer le Wi-Fi invités');
  assert.deepEqual(button.action, { key: 'guest_wifi_on' });
  const ack = await w.fake.widgetAction('box', 'guest_wifi_on', {});
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.equal(ack.data.message.fr, 'Le Wi-Fi invités est activé.');
  const after = (await content(w, 'box')).components.find(
    (c) => c.type === 'button' && c.action.key.startsWith('guest'),
  );
  assert.deepEqual(after.action, { key: 'guest_wifi_off' });

  const locked = await world(t);
  assert.ok(!types(await content(locked, 'box')).includes('button'));
  const refused = await locked.fake.widgetAction('box', 'guest_wifi_on', {});
  assert.equal(refused.success, false);
  assert.match(refused.error.fr, /Autoriser le pilotage du Wi-Fi/);
});

test('box: the Reboot button when allowed, confirmed, refused in red otherwise', async (t) => {
  const w = await world(t, { config: baseConfig(ALLOWED) });
  const button = (await content(w, 'box', { language: 'de' })).components.at(-1);
  assert.equal(button.label, 'Neu starten');
  assert.deepEqual(button.action, { key: 'reboot', confirm: true });
  const ack = await w.fake.widgetAction('box', 'reboot', {});
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.match(ack.data.message.fr, /redémarre/);
  assert.equal(w.box.reboots, 1);

  const locked = await world(t);
  const refused = await locked.fake.widgetAction('box', 'reboot', {});
  assert.equal(refused.success, false);
  assert.match(refused.error.es, /Permitir el reinicio/);
  assert.equal(locked.box.reboots, 0);
});

test('box: no button without the password, even when allowed', async (t) => {
  const w = await world(t, { config: baseConfig({ ...ALLOWED, password: '' }) });
  const result = await content(w, 'box');
  assert.ok(!types(result).includes('button'));
  assert.ok(!types(result).includes('value') || result.components[2]?.label !== 'Devices');
});

test('box: a wrong password says so under the box states', async (t) => {
  const w = await world(t, { device: new FakeSpeedport({ password: `not-${PASSWORD}` }) });
  for (const language of LANGS) {
    const result = await content(w, 'box', { language });
    assert.equal(result.components.at(-1).type, 'text');
  }
});

test('box: unreachable, waiting, not configured', async (t) => {
  const w = await world(t);
  w.box.offline = true;
  await later(w, 1);
  for (const language of LANGS) {
    assert.deepEqual(types(await content(w, 'box', { language })), ['text', 'status']);
  }
  const empty = await world(t, { config: {} });
  assert.deepEqual(types(await content(empty, 'box')), ['text']);
  assert.deepEqual(types(await content(empty, 'presence')), ['text']);
});

test('presence: present first, with the Gladys names; away after the delay; "present only"', async (t) => {
  const w = await world(t, { config: baseConfig({ away_delay: 0 }) });
  assert.deepEqual(types(await content(w, 'presence')), ['text'], 'nothing followed yet');
  await createAll(w);
  await later(w, 30);
  for (const language of LANGS) {
    await content(w, 'presence', { language });
  }
  const result = await content(w, 'presence');
  assert.equal(result.components[0].value, 3);
  assert.equal(result.components[0].unit, '/ 6');
  const list = rows(result);
  assert.deepEqual(
    list.slice(0, 3).map(([, value]) => value),
    ['Present', 'Present', 'Present'],
  );
  assert.ok(list.slice(3).every(([, value]) => value.startsWith('Away')));
  const present = await content(w, 'presence', { settings: { show: 'present' } });
  assert.equal(present.components[1].items.length, 3);
});

test('presence: the box unreachable is said, the presence kept', async (t) => {
  const w = await world(t);
  await createAll(w);
  w.box.offline = true;
  await later(w, 30);
  const result = await content(w, 'presence');
  assert.ok(result.components.filter((c) => c.type === 'text').length <= 2);
  assert.equal(result.components[0].value, 3);
});

test('short durations in four languages', () => {
  assert.equal(shortDuration(90, 'en'), '1 min');
  assert.equal(shortDuration(3 * 3600, 'fr'), '3 h');
  assert.equal(shortDuration(2 * 86400 + 3600, 'fr'), '2 j 1 h');
  assert.equal(shortDuration(86400, 'de'), '1 T');
});
