// -----------------------------------------------------------------------------
// The Speedport hub: the box read on a timer of the container (the interval
// chosen in the configuration), its states published to Gladys when they
// change, its scene events fired on transitions, and the commands (Wi-Fi
// switches, reboot).
//
// Each reading is the public data/Status.json, then, when the device password
// is set, the device list in a short session (login, read, logout: the box
// allows one web session, left free for the user).
//
// Gladys never polls these devices (should_poll: false): Gladys 5.2 does not
// reliably poll external devices (GladysAssistant/Gladys#3198), and the scene
// events must fire even for a box whose device was not added.
// (Adapted from guim31/gladys-sagemcom.)
// -----------------------------------------------------------------------------

import { DEVICE_TRANSPORTS, createLogger } from '@gladysassistant/integration-sdk';
import {
  DEVICE_TYPES,
  FEATURE_KEYS,
  boxIds,
  boxName,
  buildBoxDevice,
  buildClientDevice,
  clientIds,
  paramOf,
  parseDeviceId,
  slugify,
} from './devices.js';
import { PresenceTracker } from './presence.js';
import { SpeedportClient } from './speedport/client.js';
import { ERROR_KINDS, SpeedportError } from './speedport/errors.js';
import { normalizeMac, parseDevices, parseStatus } from './speedport/model.js';
import { ACTION_TEXT, ActionFailure, CONNECTION_TEXT, REPORT_TEXT, errorMessage } from './texts.js';

const logger = createLogger({ name: 'speedport-hub' });

export const WIDGET_KEYS = Object.freeze({
  BOX: 'box',
  PRESENCE: 'presence',
});

// Scene trigger keys (manifest `scene_triggers`): permanent once published.
export const TRIGGERS = Object.freeze({
  ARRIVED: 'device_arrived',
  LEFT: 'device_left',
  INTERNET_DOWN: 'internet_down',
  INTERNET_UP: 'internet_up',
});

export const WIFI_NETWORKS = Object.freeze({
  [FEATURE_KEYS.WIFI]: 'main',
  [FEATURE_KEYS.GUEST_WIFI]: 'guest',
});

export const HUB_TIMINGS = {
  // The discovery list follows the devices seen, at most this often.
  discoveryMs: 5 * 60_000,
  // A refused password is tried again this late, not at every reading: too
  // many failed logins lock the box. A new configuration or "Test the
  // connection" tries at once.
  authRetryMs: 60 * 60_000,
  // A locked box, or a web session open elsewhere: tried again this late.
  busyRetryMs: 5 * 60_000,
  // A present device is published again this often: the "Check presence"
  // scene action of Gladys reads the date of the last value received.
  presentRefreshMs: 2 * 60_000,
  // Any other unchanged value is published again this often, so Gladys never
  // shows it as "no recent value".
  heartbeatMs: 6 * 60 * 60_000,
  // A device not listed by the box this long leaves the discovery list.
  clientMemoryMs: 7 * 24 * 60 * 60_000,
  // A reboot answers before restarting, or hangs up: never wait long.
  commandTimeoutMs: 15_000,
};

const MAX_STATES_PER_REQUEST = 100;
const FALLBACK_BOX_ID = 'speedport';
const MAX_DISCOVERED_CLIENTS = 250;

// Socket errors of a request already sent: the box cut it while restarting.
const HANG_UP_CODES = new Set(['ECONNRESET', 'EPIPE', 'ECONNABORTED', 'ETIMEDOUT']);

// Errors of the session that the user must act on (password, web interface).
const SESSION_BLOCKERS = new Set([ERROR_KINDS.AUTH, ERROR_KINDS.LOCKED, ERROR_KINDS.BUSY]);

const clientSignature = (config) =>
  JSON.stringify([config.host, config.port, config.secure, config.password]);

const NO_HAS = () => ({
  internet: false,
  dslSync: false,
  dslRates: false,
  internetRates: false,
  connectionTime: false,
  hosts: false,
  wifi: false,
  guestWifi: false,
});

export class SpeedportHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake Gladys)
   * @param {object} [options.seams] { request, timeoutMs } network seams (tests)
   * @param {boolean} [options.timers] periodic timer (off in tests)
   * @param {object} [options.timings] HUB_TIMINGS overrides
   * @param {() => number} [options.now]
   */
  constructor({ gladys, seams = {}, timers = true, timings, now }) {
    this.gladys = gladys;
    this.seams = seams;
    this.timersEnabled = timers;
    this.timings = { ...HUB_TIMINGS, ...timings };
    this.now = now ?? (() => Date.now());
    this.config = null;
    this.client = null;
    this.signature = null;
    this.box = null;
    this.resumePending = false;
    this.resetReading();
    /** Last value published per feature external id: { key, at }. */
    this.published = new Map();
    this.transports = new Map();
    this.connection = null;
    this.discoveryKey = null;
    this.discoveryAt = 0;
    this.pollTimer = null;
    this.polling = null;
    this.commandQueue = Promise.resolve();
    this.stopped = false;
    /** Problems already logged, by key: repeats go to debug. */
    this.warned = new Set();
  }

  /** Forget what was read from the box (a new box, a new address). */
  resetReading() {
    this.snapshot = {
      reachable: null,
      error: null,
      status: null,
      hosts: null,
      hostsError: null,
    };
    this.clients = new Map();
    this.seen = new Set();
    this.hostsRetryAfter = 0;
    this.internetDownSince = null;
    this.presence = new PresenceTracker({
      awayDelayMs: this.config?.awayDelayMs ?? 0,
      now: () => this.now(),
    });
  }

  // --- Logs ------------------------------------------------------------------
  // Info keeps the lifecycle only (box connected, lost, back, Internet down
  // and back, the commands). A problem that repeats every reading is logged
  // once, then at debug until it clears. LOG_LEVEL=debug shows everything.
  // Never the password, the login proof nor the challenge.

  problem(key, message, level = 'warn') {
    if (this.warned.has(key)) {
      logger.debug(message);
      return;
    }
    this.warned.add(key);
    logger[level](message);
  }

  resolved(key, message) {
    if (this.warned.delete(key) && message) {
      logger.info(message);
    }
  }

  // --- Lifecycle -------------------------------------------------------------

  start(config) {
    return this.reconfigure(config);
  }

  /** Gladys reconnected (it restarted): send everything again. */
  async resync(config) {
    this.published.clear();
    this.transports.clear();
    this.connection = null;
    this.discoveryKey = null;
    await this.reconfigure(config);
  }

  async reconfigure(config) {
    const previous = this.config;
    this.config = config;
    const signature = clientSignature(config);
    if (signature !== this.signature) {
      this.signature = signature;
      await this.polling?.catch(() => {});
      await this.commandQueue.catch(() => {});
      this.client = config.host
        ? new SpeedportClient({
            host: config.host,
            port: config.port,
            secure: config.secure,
            password: config.password,
            request: this.seams.request,
            timeoutMs: this.seams.timeoutMs,
          })
        : null;
      if (previous?.host !== config.host || previous?.port !== config.port) {
        this.box = null;
        this.resetReading();
      }
      this.snapshot.hostsError = null;
      this.warned.clear();
    }
    // Saving the configuration tries at once, even after a refused password.
    this.hostsRetryAfter = 0;
    this.presence.awayDelayMs = config.awayDelayMs;
    // The names may have changed.
    this.discoveryKey = null;
    await this.pollAll();
    this.schedulePoll();
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.pollTimer);
    await this.polling?.catch(() => {});
    await this.commandQueue.catch(() => {});
  }

  ready() {
    return Boolean(this.config?.host && this.client);
  }

  schedulePoll() {
    clearTimeout(this.pollTimer);
    if (!this.timersEnabled || this.stopped || !this.ready()) {
      return;
    }
    this.pollTimer = setTimeout(async () => {
      try {
        await this.pollAll();
        this.resolved('poll');
      } catch (err) {
        this.problem('poll', `Reading failed: ${err.message}`, 'error');
      }
      this.schedulePoll();
    }, this.config.pollIntervalMs);
  }

  /** Commands and readings never overlap: the box allows one session. */
  serialized(fn) {
    const run = this.commandQueue.then(fn, fn);
    this.commandQueue = run.catch(() => {});
    return run;
  }

  // --- Reading the box ---------------------------------------------------------

  /** One reading; concurrent calls share it. */
  pollAll() {
    this.polling ??= this.serialized(() => this.poll()).finally(() => {
      this.polling = null;
    });
    return this.polling;
  }

  /** Gladys asks for a refresh (onPoll): a reading covers every device. */
  async pollDevice() {
    if (!this.timersEnabled || !this.pollTimer) {
      await this.pollAll();
    }
  }

  async poll() {
    if (!this.ready()) {
      await this.publishConnectionStatus();
      return;
    }
    const now = this.now();
    let status;
    try {
      status = parseStatus(await this.client.status(), now);
    } catch (err) {
      if (!(err instanceof SpeedportError)) {
        throw err;
      }
      await this.applyFailure(err);
      return;
    }
    let devices;
    if (this.config.password && now >= this.hostsRetryAfter && !status.rebooting) {
      try {
        devices = parseDevices(await this.client.deviceList());
        this.applyHostsSuccess();
      } catch (err) {
        if (!(err instanceof SpeedportError)) {
          throw err;
        }
        this.applyHostsFailure(err);
      }
    }
    logger.debug(
      `${this.label()}: read (Internet ${status.internet}, ${devices ? `${devices.length} devices` : 'no device list'})`,
    );
    await this.applyReading(status, devices, now);
  }

  label() {
    return this.box ? boxName(this.box) : 'Speedport';
  }

  /** The name of the box for the widgets: the one given in Gladys, once added. */
  displayName() {
    return this.createdDevices(DEVICE_TYPES.BOX)[0]?.name || this.label();
  }

  /**
   * What identifies the box: its serial number. A reading without one (a box
   * restarting, a Smart 3 that never gives it) keeps the current id, else a
   * constant one: there is one box per integration, and its address may
   * change (speedport.ip → IP) without making a new device.
   */
  identify(status) {
    const boxId = status.serial
      ? `sn-${slugify(status.serial)}`
      : (this.box?.id ?? FALLBACK_BOX_ID);
    // Only another serial number means another box.
    if (this.box && this.box.id !== boxId && this.box.id !== FALLBACK_BOX_ID) {
      // Another box at the same address: start over.
      this.resetReading();
      this.box = null;
    }
    const has = this.box?.has ?? NO_HAS();
    this.box = {
      id: boxId,
      host: this.config.host,
      model: status.model ?? this.box?.model ?? null,
      firmware: status.firmware ?? this.box?.firmware ?? null,
      has,
    };
    // A feature, once seen, stays: a field missing in one reading (a box
    // restarting) never removes it from the device.
    has.internet ||= status.internet !== null;
    has.dslSync ||= status.dslLink !== null;
    has.dslRates ||= status.dslDownload !== null && status.dslUpload !== null;
    has.internetRates ||= status.internetDownload !== null && status.internetUpload !== null;
    has.connectionTime ||= status.connectedSeconds !== null;
    has.wifi ||= status.wifi !== null;
    has.guestWifi ||= status.guestWifi !== null;
  }

  async applyFailure(err) {
    const wasError = this.snapshot.error?.kind;
    const wasReachable = this.snapshot.reachable;
    this.snapshot.error = { kind: err.kind, message: err.message };
    this.snapshot.reachable = false;
    // One warning when the problem starts (or changes), not one per reading.
    if (wasError !== err.kind) {
      logger.warn(`${this.label()}: ${err.message}`);
    } else {
      logger.debug(`${this.label()}: ${err.message} (again)`);
    }
    await this.publishTransports();
    await this.publishConnectionStatus();
    if (wasReachable !== false) {
      this.refreshWidgets();
    }
  }

  applyHostsSuccess() {
    if (this.snapshot.hostsError) {
      logger.info(`${this.label()}: device list readable again`);
    }
    this.snapshot.hostsError = null;
    this.hostsRetryAfter = 0;
  }

  applyHostsFailure(err) {
    const before = this.snapshot.hostsError?.kind;
    this.snapshot.hostsError = { kind: err.kind, message: err.message };
    if (before !== err.kind) {
      logger.warn(`${this.label()}: device list not read: ${err.message}`);
    } else {
      logger.debug(`${this.label()}: device list not read: ${err.message} (again)`);
    }
    const now = this.now();
    if (err.kind === ERROR_KINDS.AUTH) {
      this.hostsRetryAfter = now + this.timings.authRetryMs;
    } else if (err.kind === ERROR_KINDS.LOCKED) {
      this.hostsRetryAfter =
        now + Math.max(this.timings.busyRetryMs, (err.retryAfterSeconds ?? 0) * 1000);
    } else if (err.kind === ERROR_KINDS.BUSY || err.afterPassword) {
      this.hostsRetryAfter = now + this.timings.busyRetryMs;
    }
  }

  async applyReading(status, devices, now) {
    if (this.snapshot.error) {
      logger.info(`${this.label()}: connection restored`);
    }
    const first = this.snapshot.reachable !== true && !this.snapshot.error;
    const resumed = Boolean(this.snapshot.error) || this.resumePending;
    this.identify(status);
    if (first) {
      logger.info(`${this.label()}: connected (firmware ${this.box.firmware ?? '?'})`);
    }
    if (resumed) {
      // Back after an outage or a reboot: its device list is filling up again,
      // so the departure delay counts from now, not from before.
      this.presence.resume();
    }
    this.resumePending = false;
    this.snapshot.error = null;
    this.snapshot.reachable = true;
    const before = this.snapshot.status;
    this.snapshot.status = status;

    const widgetsChanged = new Set();
    if (
      before &&
      (before.wifi !== status.wifi ||
        before.guestWifi !== status.guestWifi ||
        before.dslLink !== status.dslLink)
    ) {
      widgetsChanged.add(WIDGET_KEYS.BOX);
    }
    await this.applyInternet(before, status, now, widgetsChanged);

    if (devices) {
      this.box.has.hosts = true;
      this.seen = new Set(devices.filter((device) => device.connected).map((d) => d.mac));
      for (const device of devices) {
        const known = this.clients.get(device.mac);
        this.clients.set(device.mac, {
          mac: device.mac,
          ip: device.ip ?? known?.ip ?? null,
          name: device.name ?? known?.name ?? null,
          link: device.link ?? known?.link ?? null,
          lastSeenAt: device.connected ? now : (known?.lastSeenAt ?? null),
          listedAt: now,
        });
      }
      for (const [mac, client] of this.clients) {
        if (now - (client.listedAt ?? 0) > this.timings.clientMemoryMs) {
          this.clients.delete(mac);
        }
      }
      const previousOnline = this.snapshot.hosts?.online;
      this.snapshot.hosts = { online: this.seen.size, total: devices.length };
      if (previousOnline !== this.seen.size) {
        widgetsChanged.add(WIDGET_KEYS.BOX);
      }
      const changes = this.presence.update(this.followedClients(), this.seen);
      if (changes.length > 0) {
        widgetsChanged.add(WIDGET_KEYS.PRESENCE);
      }
      await this.firePresence(changes);
    } else if (!this.config.password) {
      this.snapshot.hosts = null;
    }

    await this.publishDevices();
    await this.publishStates();
    await this.publishTransports();
    await this.publishConnectionStatus();
    for (const key of widgetsChanged) {
      this.gladys.requestWidgetRefresh(key);
    }
  }

  /** Internet up and down: one event each, never on the first reading. */
  async applyInternet(before, status, now, widgetsChanged) {
    if (status.internet === null) {
      return;
    }
    if (!before || before.internet === null) {
      if (!status.internet) {
        this.internetDownSince = now;
      }
      return;
    }
    if (before.internet && !status.internet) {
      this.internetDownSince = now;
      logger.info(`${this.label()}: Internet is down`);
      widgetsChanged.add(WIDGET_KEYS.BOX);
      await this.fire(TRIGGERS.INTERNET_DOWN, {});
    } else if (!before.internet && status.internet) {
      const since = this.internetDownSince ?? now;
      this.internetDownSince = null;
      const downMinutes = Math.round((now - since) / 60_000);
      logger.info(`${this.label()}: Internet is back after ${downMinutes} min`);
      widgetsChanged.add(WIDGET_KEYS.BOX);
      await this.fire(TRIGGERS.INTERNET_UP, { down_minutes: downMinutes });
    }
  }

  /** "Device arrived" / "Device left", for the followed devices. */
  async firePresence(changes) {
    for (const { mac, before, present } of changes) {
      if (before === null) {
        continue; // the first state after the start is no arrival nor departure
      }
      const device = this.createdDevices(DEVICE_TYPES.CLIENT).find(
        (item) => item.external_id === clientIds(this.gladys, mac).device,
      );
      const client = this.clients.get(mac);
      await this.fire(present === 1 ? TRIGGERS.ARRIVED : TRIGGERS.LEFT, {
        device: clientIds(this.gladys, mac).device,
        name: device?.name || client?.name || mac,
        mac,
        ip: client?.ip ?? '',
      });
    }
  }

  async fire(key, data) {
    try {
      await this.gladys.publishSceneEvent(key, data);
      this.resolved('scene-event');
    } catch (err) {
      this.problem('scene-event', `Scene event ${key} refused: ${err.message}`);
    }
  }

  // --- Devices -------------------------------------------------------------------

  /** The devices the user added to Gladys, by type. */
  createdDevices(type) {
    return (this.gladys.devices ?? []).filter(
      (device) => parseDeviceId(this.gladys, device.external_id)?.type === type,
    );
  }

  /** MAC addresses of the network devices added to Gladys. */
  followedClients() {
    const macs = [];
    for (const device of this.createdDevices(DEVICE_TYPES.CLIENT)) {
      const mac =
        normalizeMac(paramOf(device, 'MAC_ADDRESS')) ??
        normalizeMac(parseDeviceId(this.gladys, device.external_id).id);
      if (mac) {
        macs.push(mac);
      }
    }
    return macs;
  }

  discoveredClients() {
    const followed = new Set(this.followedClients());
    const list = [...this.clients.values()];
    // The followed ones first (always listed), then the named ones, then the
    // most recently seen.
    list.sort(
      (a, b) =>
        Number(followed.has(b.mac)) - Number(followed.has(a.mac)) ||
        Number(Boolean(b.name)) - Number(Boolean(a.name)) ||
        (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0) ||
        a.mac.localeCompare(b.mac),
    );
    const result = list.slice(0, MAX_DISCOVERED_CLIENTS);
    for (const mac of followed) {
      if (!this.clients.has(mac)) {
        result.push({ mac, ip: null, name: null });
      }
    }
    return result;
  }

  async publishDevices({ force = false } = {}) {
    const language = this.config.language;
    const devices = [];
    if (this.box) {
      devices.push(buildBoxDevice(this.gladys, this.box, language));
    }
    const clients = this.discoveredClients();
    devices.push(...clients.map((client) => buildClientDevice(this.gladys, client, language)));

    // The box publishes at once; the device list at most every few minutes.
    const structure = JSON.stringify(devices.slice(0, devices.length - clients.length));
    const members = clients
      .map((client) => `${client.mac}=${client.name ?? ''}`)
      .sort()
      .join(',');
    const key = `${structure}|${members}`;
    if (!force && key === this.discoveryKey) {
      return;
    }
    const structureChanged = !this.discoveryKey?.startsWith(`${structure}|`);
    if (!force && !structureChanged && this.now() - this.discoveryAt < this.timings.discoveryMs) {
      return;
    }
    try {
      await this.gladys.publishDiscoveredDevices(devices);
      this.discoveryKey = key;
      this.discoveryAt = this.now();
      this.resolved('discovery');
    } catch (err) {
      this.problem('discovery', `Discovered devices refused: ${err.message}`);
    }
  }

  /** "Search" in the Discovery tab: read the box, publish everything again. */
  async rediscover() {
    await this.pollAll();
    await this.publishDevices({ force: true });
  }

  /** The user added a device: its states sent before were dropped by Gladys. */
  async onDeviceCreated(device) {
    for (const feature of device.features ?? []) {
      this.published.delete(feature.external_id);
    }
    const parsed = parseDeviceId(this.gladys, device.external_id);
    if (parsed?.type === DEVICE_TYPES.CLIENT && this.snapshot.hosts) {
      // Follow it at once, from the last reading (no event: it is its first state).
      const mac = normalizeMac(paramOf(device, 'MAC_ADDRESS')) ?? normalizeMac(parsed.id);
      if (mac) {
        this.presence.update([mac], this.seen);
      }
    }
    await this.publishStates();
    this.refreshWidgets();
  }

  // --- Publishing to Gladys ------------------------------------------------------------

  /** Every value to publish: { externalId, value, heartbeat }. */
  stateEntries() {
    const entries = [];
    const add = (externalId, value, heartbeat = this.timings.heartbeatMs) => {
      if (value === null || value === undefined) {
        return;
      }
      entries.push({ externalId, value, heartbeat });
    };
    const bit = (value) => (value === null ? null : value ? 1 : 0);
    const { status, hosts } = this.snapshot;
    if (this.box && this.snapshot.reachable && status) {
      const ids = boxIds(this.gladys, this.box.id);
      add(ids.feature(FEATURE_KEYS.INTERNET), bit(status.internet));
      add(ids.feature(FEATURE_KEYS.DSL_SYNC), bit(status.dslLink));
      add(ids.feature(FEATURE_KEYS.DSL_DOWNLOAD), status.dslDownload);
      add(ids.feature(FEATURE_KEYS.DSL_UPLOAD), status.dslUpload);
      add(ids.feature(FEATURE_KEYS.INTERNET_DOWNLOAD), status.internetDownload);
      add(ids.feature(FEATURE_KEYS.INTERNET_UPLOAD), status.internetUpload);
      if (status.connectedSeconds !== null) {
        add(ids.feature(FEATURE_KEYS.CONNECTION_TIME), Math.floor(status.connectedSeconds / 3600));
      } else if (status.internet === false) {
        add(ids.feature(FEATURE_KEYS.CONNECTION_TIME), 0);
      }
      add(ids.feature(FEATURE_KEYS.CONNECTED), hosts?.online);
      if (this.box.firmware) {
        add(ids.feature(FEATURE_KEYS.FIRMWARE), { text: this.box.firmware });
      }
      add(ids.feature(FEATURE_KEYS.WIFI), bit(status.wifi));
      add(ids.feature(FEATURE_KEYS.GUEST_WIFI), bit(status.guestWifi));
    }
    for (const mac of this.followedClients()) {
      const present = this.presence.presence(mac);
      add(
        clientIds(this.gladys, mac).feature(FEATURE_KEYS.PRESENCE),
        present,
        // Refreshed only while the device list is read: "Check presence" must
        // not take a stale presence for a fresh one.
        present === 1 && !this.snapshot.hostsError
          ? this.timings.presentRefreshMs
          : this.timings.heartbeatMs,
      );
    }
    return entries;
  }

  /** Publish the values that changed (or whose heartbeat is due), for the added devices only. */
  async publishStates() {
    const created = new Set(
      (this.gladys.devices ?? []).flatMap((device) =>
        (device.features ?? []).map((feature) => feature.external_id),
      ),
    );
    const now = this.now();
    const keyOf = (value) => (typeof value === 'object' ? `text:${value.text}` : value);
    const due = this.stateEntries().filter(({ externalId, value, heartbeat }) => {
      if (!created.has(externalId)) {
        return false; // Gladys would drop it, and count it in its quota
      }
      const last = this.published.get(externalId);
      return !last || last.key !== keyOf(value) || now - last.at >= heartbeat;
    });
    for (let at = 0; at < due.length; at += MAX_STATES_PER_REQUEST) {
      const batch = due.slice(at, at + MAX_STATES_PER_REQUEST);
      try {
        await this.gladys.publishStates(
          batch.map(({ externalId, value }) =>
            typeof value === 'object'
              ? { device_feature_external_id: externalId, text: value.text }
              : { device_feature_external_id: externalId, state: value },
          ),
        );
        for (const { externalId, value } of batch) {
          this.published.set(externalId, { key: keyOf(value), at: now });
        }
        this.resolved('states');
      } catch (err) {
        this.problem('states', `States refused by Gladys: ${err.message}`);
      }
    }
  }

  async publishTransports() {
    if (this.snapshot.reachable === null || !this.box) {
      return;
    }
    const transport = this.snapshot.reachable
      ? DEVICE_TRANSPORTS.LOCAL
      : DEVICE_TRANSPORTS.UNREACHABLE;
    const id = boxIds(this.gladys, this.box.id).device;
    if (this.transports.get(id) === transport) {
      return;
    }
    try {
      await this.gladys.publishTransports([{ external_id: id, transport }]);
      this.transports.set(id, transport);
      this.resolved('transports');
    } catch (err) {
      this.problem('transports', `Transports refused: ${err.message}`);
    }
  }

  /** The status under the integration name. */
  connectionStatus() {
    if (!this.config.host) {
      return { connected: false, message: CONNECTION_TEXT.invalidHost };
    }
    if (this.snapshot.error) {
      return { connected: false, message: errorMessage(this.snapshot.error.kind) };
    }
    if (!this.snapshot.reachable) {
      return { connected: false, message: CONNECTION_TEXT.connecting };
    }
    // The box answers, but the password or a session elsewhere blocks the
    // device list: the user has something to do.
    const hostsKind = this.snapshot.hostsError?.kind;
    if (SESSION_BLOCKERS.has(hostsKind)) {
      return { connected: false, message: errorMessage(hostsKind) };
    }
    return { connected: true };
  }

  async publishConnectionStatus() {
    const status = this.connectionStatus();
    const key = JSON.stringify(status);
    if (key === this.connection) {
      return;
    }
    try {
      await this.gladys.setConnectionStatus(status.connected, status.message);
      this.connection = key;
      this.resolved('connection-status');
    } catch (err) {
      this.problem('connection-status', `Connection status refused: ${err.message}`);
    }
  }

  refreshWidgets() {
    for (const key of Object.values(WIDGET_KEYS)) {
      this.gladys.requestWidgetRefresh(key);
    }
  }

  // --- Commands --------------------------------------------------------------------------

  requireSession(allowed, refusal) {
    if (!allowed) {
      throw new ActionFailure(refusal);
    }
    if (!this.config.host) {
      throw new ActionFailure(CONNECTION_TEXT.invalidHost);
    }
    if (!this.config.password) {
      throw new ActionFailure(ACTION_TEXT.noPassword);
    }
    // A refused password or a locked box: a command would only add a failed
    // login. Saving the configuration or "Test the connection" retries.
    const blocker = this.snapshot.hostsError?.kind;
    if (SESSION_BLOCKERS.has(blocker) && this.now() < this.hostsRetryAfter) {
      throw new ActionFailure(errorMessage(blocker));
    }
  }

  /** A switch of the box device was used in Gladys. */
  async setValue(device, feature, value) {
    const key = this.box ? feature?.external_id?.split(':').pop() : null;
    const network = WIFI_NETWORKS[key];
    if (
      !network ||
      device?.external_id !== boxIds(this.gladys, this.box.id).device ||
      feature.external_id !== boxIds(this.gladys, this.box.id).feature(key)
    ) {
      throw new ActionFailure(ACTION_TEXT.unknownFeature);
    }
    try {
      await this.setWifi(network, Number(value) === 1);
    } catch (err) {
      // The switch goes back to the real state of the box.
      this.published.delete(feature.external_id);
      await this.publishStates();
      throw err;
    }
  }

  /**
   * Switch a Wi-Fi network of the box (switch, scene, widget). Throws an ActionFailure.
   * @param {'main'|'guest'} network
   */
  async setWifi(network, enabled) {
    this.requireSession(this.config?.allowWifiControl, ACTION_TEXT.wifiDisabled);
    const field = network === 'guest' ? 'guestWifi' : 'wifi';
    if (this.box && !this.box.has[field]) {
      throw new ActionFailure(ACTION_TEXT.noFeature);
    }
    await this.serialized(async () => {
      try {
        await this.client.setWifi(network, enabled);
      } catch (err) {
        logger.warn(`${this.label()}: Wi-Fi command failed: ${err.message}`);
        throw new ActionFailure(
          errorMessage(err instanceof SpeedportError ? err.kind : ERROR_KINDS.PROTOCOL),
        );
      }
    });
    logger.info(`${this.label()}: ${network} Wi-Fi switched ${enabled ? 'on' : 'off'}`);
    if (this.snapshot.status) {
      this.snapshot.status = { ...this.snapshot.status, [field]: enabled };
    }
    await this.publishStates();
    this.gladys.requestWidgetRefresh(WIDGET_KEYS.BOX);
    return { enabled };
  }

  /** Restart the box (scene action, widget button). Throws an ActionFailure. */
  async reboot() {
    this.requireSession(this.config?.allowReboot, ACTION_TEXT.rebootDisabled);
    await this.serialized(async () => {
      try {
        await this.client.reboot({ timeoutMs: this.timings.commandTimeoutMs });
      } catch (err) {
        // The box may hang up once the order is sent: it is restarting. A
        // refused or unrouted connection means the order never left.
        const cut =
          err instanceof SpeedportError && err.phase === 'command' && HANG_UP_CODES.has(err.code);
        if (!cut) {
          logger.warn(`${this.label()}: reboot failed: ${err.message}`);
          throw new ActionFailure(
            errorMessage(err instanceof SpeedportError ? err.kind : ERROR_KINDS.PROTOCOL),
          );
        }
      }
    });
    logger.info(`${this.label()}: reboot requested`);
    // The presences wait for the device list to fill up again.
    this.resumePending = true;
    return { rebooting: true };
  }

  // --- Reports ---------------------------------------------------------------------------

  /** "Test the connection": read everything again, password included. */
  async testConnection() {
    // A reading in progress started before the reset: wait for it, then read again.
    await this.polling?.catch(() => {});
    this.hostsRetryAfter = 0;
    await this.pollAll();
    if (!this.ready() || !this.snapshot.reachable) {
      throw new ActionFailure(
        this.connectionStatus().message ?? errorMessage(ERROR_KINDS.UNREACHABLE),
      );
    }
    const blocker = this.snapshot.hostsError?.kind;
    if (SESSION_BLOCKERS.has(blocker)) {
      throw new ActionFailure(errorMessage(blocker));
    }
    const message = {};
    for (const language of Object.keys(REPORT_TEXT)) {
      message[language] = this.report(language);
    }
    return message;
  }

  report(language) {
    const text = REPORT_TEXT[language];
    const { status, hosts, hostsError } = this.snapshot;
    const lines = [text.connected(boxName(this.box), this.box.firmware ?? '?')];
    if (status.internet !== null) {
      lines.push(status.internet ? text.internetOn : text.internetOff);
    }
    if (status.dslLink === true && status.dslDownload !== null) {
      lines.push(text.dsl(status.dslDownload, status.dslUpload ?? '?'));
    } else if (status.dslLink === false) {
      lines.push(text.dslOff);
    }
    if (!this.config.password) {
      lines.push(text.noPassword);
    } else if (hostsError) {
      lines.push(text.hostsError(hostsError.message.slice(0, 120)));
    } else if (hosts) {
      lines.push(text.hosts(hosts.online, hosts.total));
    }
    lines.push(this.config.allowWifiControl ? text.wifiOn : text.wifiOff);
    lines.push(this.config.allowReboot ? text.rebootOn : text.rebootOff);
    return lines.join('\n').slice(0, 2000);
  }
}
