// -----------------------------------------------------------------------------
// Conformity with the Gladys core, on every device discovered from realistic
// fixtures (test/fixtures/speedport/): a Smart 4 with every field and the
// device list of a real Smart 3, a real Smart 3 status (no serial, no rates,
// no Wi-Fi field) with its single device list, a firmware serving plain
// JSON, a box without password (no device list), in every feature-name
// language, after the devices are added and read twice.
//
// The table (test/fixtures/gladys-feature-table.json) is extracted from the
// core code: a category/type couple missing there shows as "undefined" or
// without icon in Gladys, a poll frequency outside its list is a 400 on
// discovery, a feature without min/max is a 422 on "Add to Gladys".
// Do not loosen this test to make it pass: fix the integration.
// (Adapted from guim31/gladys-wled and guim31/gladys-sagemcom.)
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  FakeSpeedport,
  PASSWORD,
  baseConfig,
  createAll,
  createWorld,
  later,
} from './helpers/world.js';

const table = JSON.parse(
  await readFile(new URL('./fixtures/gladys-feature-table.json', import.meta.url), 'utf8'),
);

const ALL = [
  'internet',
  'dsl_sync',
  'dsl_download',
  'dsl_upload',
  'internet_download',
  'internet_upload',
  'connection_time',
  'connected_devices',
  'firmware_version',
  'wifi',
  'guest_wifi',
];
const CONTROLLABLE = new Set(['wifi', 'guest_wifi']);

const scenarios = [
  {
    label: 'Smart 4, every field',
    options: {},
    config: baseConfig(),
    features: ALL,
    clients: 6,
  },
  {
    label: 'Smart 3 real status, single device list, French names',
    options: { status: 'status-smart3', devices: 'devicelist-smart3-single' },
    config: baseConfig({ language: 'fr' }),
    features: ['internet', 'dsl_sync', 'connection_time', 'connected_devices'],
    clients: 2,
  },
  {
    label: 'plain JSON firmware, German names',
    options: { plain: true },
    config: baseConfig({ language: 'de' }),
    features: ALL,
    clients: 6,
  },
  {
    label: 'no password, Spanish names',
    options: {},
    config: baseConfig({ language: 'es', password: '' }),
    features: ALL.filter((key) => key !== 'connected_devices'),
    clients: 0,
  },
];

for (const scenario of scenarios) {
  test(`every discovered device follows the Gladys rules (${scenario.label})`, async () => {
    const box = new FakeSpeedport({ password: PASSWORD, ...scenario.options });
    const w = await createWorld({ device: box, config: scenario.config });
    try {
      await createAll(w);
      await later(w, 1);
      const devices = w.fake.discoveredDevices;
      assert.equal(devices.length, 1 + scenario.clients);
      const deviceIds = new Set();
      const allFeatureIds = new Set();

      for (const device of devices) {
        const where = device.name;
        assert.ok(!deviceIds.has(device.external_id), `${where}: duplicate device external_id`);
        deviceIds.add(device.external_id);
        assert.ok(device.name.length > 0 && device.name.length <= 60, `${where}: name`);

        // should_poll: true if and only if poll_frequency is provided, in ms.
        if (device.poll_frequency === undefined) {
          assert.notEqual(device.should_poll, true, `${where}: should_poll without poll_frequency`);
        } else {
          assert.equal(device.should_poll, true, `${where}: poll_frequency without should_poll`);
          assert.ok(
            table.poll_frequencies_ms.includes(device.poll_frequency),
            `${where}: poll_frequency ${device.poll_frequency} is not one of ${table.poll_frequencies_ms}`,
          );
        }

        assert.ok(device.features.length > 0, `${where}: no feature`);
        const names = new Set();
        for (const feature of device.features) {
          const at = `${where} / ${feature.name}`;
          const pair = table.pairs[`${feature.category}/${feature.type}`];
          assert.ok(
            pair,
            `${at}: ${feature.category}/${feature.type} is not a couple Gladys knows`,
          );
          assert.ok(
            pair.label_en && pair.label_fr && pair.icon,
            `${at}: couple without label or icon`,
          );

          assert.equal(typeof feature.min, 'number', `${at}: min must be a number`);
          assert.equal(typeof feature.max, 'number', `${at}: max must be a number`);
          assert.ok(
            Number.isFinite(feature.min) && Number.isFinite(feature.max),
            `${at}: finite min/max`,
          );
          assert.ok(feature.min <= feature.max, `${at}: min > max`);
          assert.equal(typeof feature.read_only, 'boolean', `${at}: read_only must be a boolean`);
          assert.equal(
            typeof feature.has_feedback,
            'boolean',
            `${at}: has_feedback must be a boolean`,
          );
          const key = feature.external_id.split(':').pop();
          assert.equal(
            feature.read_only,
            !CONTROLLABLE.has(key),
            `${at}: only the Wi-Fi switches are controllable`,
          );
          if (feature.unit !== undefined) {
            assert.ok(table.units.includes(feature.unit), `${at}: unknown unit ${feature.unit}`);
          }

          assert.ok(!allFeatureIds.has(feature.external_id), `${at}: duplicate external_id`);
          allFeatureIds.add(feature.external_id);
          assert.ok(!names.has(feature.name), `${at}: duplicate feature name on the device`);
          names.add(feature.name);
          assert.ok(feature.name.length <= 60, `${at}: name too long`);

          // The value read from the fixtures fits the declared bounds.
          const value = w.fake.lastState(feature.external_id);
          if (value === undefined) {
            continue;
          }
          if (feature.category === 'text') {
            assert.equal(typeof value, 'string', `${at}: a text feature receives { text }`);
            assert.ok(value.length > 0, `${at}: empty text`);
            continue;
          }
          assert.equal(typeof value, 'number', `${at}: ${value} is not a number`);
          assert.ok(value >= feature.min && value <= feature.max, `${at}: ${value} out of bounds`);
          if (feature.type === 'integer' || feature.type === 'binary') {
            assert.ok(Number.isInteger(value), `${at}: ${value} is not an integer`);
          }
        }
      }
      // Every box feature has received a value.
      const boxDevice = devices[0];
      assert.deepEqual(
        boxDevice.features.map((f) => f.external_id.split(':').pop()),
        scenario.features,
      );
      const missing = boxDevice.features.filter(
        (f) => w.fake.lastState(f.external_id) === undefined,
      );
      assert.deepEqual(
        missing.map((f) => f.name),
        [],
      );
    } finally {
      await w.app.stop();
    }
  });
}
