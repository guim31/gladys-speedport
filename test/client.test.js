// -----------------------------------------------------------------------------
// The Speedport client (src/speedport/client.js) against the fake box: the
// public status, the session (challenge, proof, cookie, token, logout), a
// wrong password, the lock, a session open elsewhere, an expired session, the
// commands, and what never travels in clear.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SpeedportClient } from '../src/speedport/client.js';
import { ERROR_KINDS } from '../src/speedport/errors.js';
import { FakeSpeedport, createNetwork } from './helpers/fakeSpeedport.js';

const HOST = '192.0.2.1';

function setup({ password = 'device-pw', box = new FakeSpeedport() } = {}) {
  const network = createNetwork({ [HOST]: box });
  const bodies = [];
  const request = (url, options) => {
    bodies.push(String(options.body ?? ''));
    return network.request(url, options);
  };
  const client = new SpeedportClient({ host: HOST, password, request });
  return { client, box, bodies };
}

const kindOf = async (promise) => {
  try {
    await promise;
  } catch (err) {
    return err.kind;
  }
  return 'resolved';
};

test('the public status needs no login', async () => {
  const { client, box } = setup({ password: '' });
  const status = await client.status();
  assert.equal(status.device_name, 'Speedport Smart 4');
  assert.equal(box.logins.ok, 0);
});

test('a plain-JSON firmware is read too, and its forms are posted in plain', async () => {
  const { client, box } = setup({ box: new FakeSpeedport({ plain: true }) });
  assert.equal((await client.status()).serial_number, 'S000000000000001');
  const list = await client.deviceList();
  assert.ok(list.addmlandevice.length > 0);
  assert.equal(box.logins.ok, 1);
});

test('the device list: login, token of the page, then logout (the web interface stays free)', async () => {
  const { client, box, bodies } = setup();
  const list = await client.deviceList();
  assert.equal(list.addmwlandevice.length, 3);
  assert.equal(box.logins.ok, 1);
  assert.equal(box.logouts, 1);
  assert.equal(box.session, null);
  assert.equal(client.sessionKey, null);
  assert.ok(
    box.calls.some((call) => call.path === 'html/content/network/devices.html'),
    'token read from the page of the list',
  );
  for (const body of bodies) {
    assert.ok(!body.includes('device-pw'), 'the password never travels in clear');
  }
});

test('a wrong password is AUTH, and too many lock the box (LOCKED)', async () => {
  const box = new FakeSpeedport({ lockAfter: 2 });
  const { client } = setup({ password: 'wrong', box });
  assert.equal(await kindOf(client.deviceList()), ERROR_KINDS.AUTH);
  assert.equal(await kindOf(client.deviceList()), ERROR_KINDS.AUTH);
  let error;
  await client.deviceList().catch((err) => {
    error = err;
  });
  assert.equal(error.kind, ERROR_KINDS.LOCKED);
  assert.equal(error.retryAfterSeconds, 120);
  assert.equal(box.logins.failed, 2, 'no login is attempted while locked');
});

test('a session open in a browser is BUSY, never forced', async () => {
  const box = new FakeSpeedport();
  box.webSession = true;
  const { client } = setup({ box });
  assert.equal(await kindOf(client.deviceList()), ERROR_KINDS.BUSY);
  assert.equal(box.logins.ok + box.logins.failed, 0);
});

test('a session that ends on the box during a read is opened again once', async () => {
  const box = new FakeSpeedport();
  const { client } = setup({ box });
  const handle = box.handle.bind(box);
  let expired = false;
  box.handle = (url, options) => {
    if (!expired && url.includes('data/DeviceList.json')) {
      expired = true;
      box.expireSession();
    }
    return handle(url, options);
  };
  const list = await client.deviceList();
  assert.ok(list.addmlandevice);
  assert.equal(box.logins.ok, 2);
});

test('the Wi-Fi commands: main on Modules.json, guest on WLANBasic.json, with the token', async () => {
  const { client, box } = setup();
  await client.setWifi('guest', true);
  assert.equal(box.get('wlan_guest_active'), '1');
  await client.setWifi('main', false);
  assert.equal(box.get('use_wlan'), '0');
  assert.deepEqual(
    box.commands.map((c) => [c.path, c.form.use_wlan ?? c.form.wlan_guest_active]),
    [
      ['data/WLANBasic.json', '1'],
      ['data/Modules.json', '0'],
    ],
  );
  assert.equal(box.logouts, 2);
});

test('a refused command is a PROTOCOL error', async () => {
  const { client, box } = setup();
  box.command = function () {
    return this.answer(
      [{ vartype: 'status', varid: 'status', varvalue: 'error' }],
      this.session.key,
    );
  };
  assert.equal(await kindOf(client.setWifi('guest', true)), ERROR_KINDS.PROTOCOL);
});

test('reboot: the order leaves once; a hang-up is marked as after the order', async () => {
  const box = new FakeSpeedport();
  const { client } = setup({ box });
  await client.reboot();
  assert.equal(box.reboots, 1);
  box.hangUpOnReboot = true;
  let error;
  await client.reboot().catch((err) => {
    error = err;
  });
  assert.equal(box.reboots, 2);
  assert.equal(error.code, 'ECONNRESET');
  assert.equal(error.phase, 'command');
});

test('nothing at the address, or another device: UNREACHABLE, NOT_SPEEDPORT', async () => {
  const unreachable = new SpeedportClient({
    host: '198.51.100.9',
    request: createNetwork({}).request,
  });
  assert.equal(await kindOf(unreachable.status()), ERROR_KINDS.UNREACHABLE);
  const other = new SpeedportClient({
    host: HOST,
    request: async () => ({ status: 200, headers: {}, body: '<html>NAS</html>' }),
  });
  assert.equal(await kindOf(other.status()), ERROR_KINDS.NOT_SPEEDPORT);
  const missing = new SpeedportClient({
    host: HOST,
    request: async () => ({ status: 404, headers: {}, body: 'Not Found' }),
  });
  assert.equal(await kindOf(missing.status()), ERROR_KINDS.NOT_SPEEDPORT);
});

test('a reboot answered with an unreadable body is done, never sent twice', async () => {
  const { client, box } = setup();
  const original = box.command.bind(box);
  box.command = (path, body, headers) => {
    const answer = original(path, body, headers);
    return path === 'data/Reboot.json' ? box.respond(200, '') : answer;
  };
  await client.reboot();
  assert.equal(box.reboots, 1);
  assert.equal(box.logins.ok, 1);
});
