// -----------------------------------------------------------------------------
// What the integration writes at the default level (info): the lifecycle
// only. A normal reading writes nothing, a failure that repeats is logged
// once, and its end once. Never the password, the login proof nor the
// challenge (the session key), even at debug. (Adapted from guim31/gladys-sagemcom.)
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_KEY, decrypt } from '../src/speedport/codec.js';
import { PASSWORD, baseConfig, createAll, createWorld, later } from './helpers/world.js';

/** Capture the lines of the SDK logger at the given LOG_LEVEL. */
function captureLogs(t, level = 'info') {
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  t.after(() => {
    process.env.LOG_LEVEL = previous;
  });
  const lines = [];
  const record =
    (stream) =>
    (...args) =>
      lines.push({
        stream,
        text: args.map((arg) => (arg instanceof Error ? arg.stack : String(arg))).join(' '),
      });
  t.mock.method(console, 'log', record('out'));
  t.mock.method(console, 'error', record('err'));
  return { lines, clear: () => lines.splice(0), texts: () => lines.map((line) => line.text) };
}

async function world(t, options = {}) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

test('a normal reading cycle writes nothing at info', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t);
  assert.ok(
    logs.texts().some((text) => text.includes('connected (firmware 010139.4.4.000.0)')),
    'the start is logged',
  );
  await createAll(w);
  logs.clear();
  for (let i = 0; i < 5; i += 1) {
    w.box.set('dsl_downstream', String(200_000_000 + i * 1000));
    w.box.setConnected('00-00-5E-00-53-13', i % 2 === 0);
    await later(w, 1);
  }
  assert.deepEqual(logs.texts(), []);
});

test('a box that stays down is logged once, and once when it is back', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t);
  logs.clear();
  w.box.offline = true;
  for (let i = 0; i < 6; i += 1) {
    await later(w, 1);
  }
  assert.equal(logs.lines.length, 1, logs.texts().join('\n'));
  assert.equal(logs.lines[0].stream, 'err');
  logs.clear();
  w.box.offline = false;
  await later(w, 1);
  await later(w, 1);
  assert.equal(logs.lines.length, 1, logs.texts().join('\n'));
  assert.match(logs.lines[0].text, /connection restored/);
});

test('a web session open elsewhere is logged once, and once when it is gone', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t, { timings: { busyRetryMs: 60_000 } });
  logs.clear();
  w.box.webSession = true;
  for (let i = 0; i < 5; i += 1) {
    await later(w, 1);
  }
  assert.equal(logs.lines.length, 1, logs.texts().join('\n'));
  logs.clear();
  w.box.webSession = false;
  await later(w, 2);
  assert.equal(logs.lines.length, 1, logs.texts().join('\n'));
  assert.match(logs.lines[0].text, /readable again/);
});

test('Gladys refusing the states is logged once', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t);
  await createAll(w);
  logs.clear();
  w.gladys.publishStates = async () => {
    throw new Error('HTTP 500');
  };
  for (let i = 0; i < 4; i += 1) {
    w.box.set('dsl_downstream', String(100_000_000 + i * 1e6));
    await later(w, 1);
  }
  assert.equal(logs.lines.length, 1, logs.texts().join('\n'));
  assert.match(logs.lines[0].text, /States refused/);
});

test('one line per transition of the Internet, one per command', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t, {
    config: baseConfig({ allow_reboot: true, allow_wifi_control: true }),
  });
  logs.clear();
  w.box.setInternet(false);
  await later(w, 1);
  await later(w, 1);
  assert.equal(logs.lines.length, 1, logs.texts().join('\n'));
  assert.match(logs.texts()[0], /Internet is down/);
  logs.clear();
  await w.fake.sceneAction('guest_wifi_on', {});
  await w.fake.sceneAction('reboot_box', {});
  assert.deepEqual(
    logs.texts().map((text) => text.replace(/^.*Speedport Smart 4: /, '')),
    ['guest Wi-Fi switched on', 'reboot requested'],
  );
});

test('LOG_LEVEL=debug: no password, login proof nor session key, ever', async (t) => {
  const logs = captureLogs(t, 'debug');
  const bodies = [];
  const w = await world(t, {
    config: baseConfig({ allow_reboot: true, allow_wifi_control: true }),
  });
  const handle = w.box.handle.bind(w.box);
  w.box.handle = (url, options) => {
    if (options.body) {
      bodies.push(options.body);
    }
    return handle(url, options);
  };
  await createAll(w);
  w.box.offline = true;
  await later(w, 1);
  await later(w, 1);
  w.box.offline = false;
  await later(w, 1);
  await w.fake.action('test_connection', {});
  await w.fake.sceneAction('guest_wifi_on', {});
  await w.fake.sceneAction('reboot_box', {});
  const text = logs.texts().join('\n');
  assert.match(text, /\[DEBUG\].*again/);
  assert.ok(!text.includes(PASSWORD), 'never the password');
  // The challenges given by the box (in its answers to getChallenge).
  const challenges = bodies
    .map((body) => decrypt(body, DEFAULT_KEY))
    .filter((plain) => plain?.includes('getChallenge'));
  assert.ok(challenges.length >= 3);
  for (const call of w.box.calls) {
    assert.ok(!text.includes(call.path.includes('?') ? call.path : '\u0000'));
  }
  assert.ok(!/[0-9A-F]{64}/.test(text), 'no challenge (session key) in the logs');
  assert.ok(!/[0-9a-f]{64}/.test(text), 'no login proof in the logs');
});
