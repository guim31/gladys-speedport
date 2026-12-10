// -----------------------------------------------------------------------------
// What the integration keeps of the files of the box, once decoded
// (src/speedport/codec.js):
//
//   - data/Status.json (public): model, serial number, firmware, Internet
//     (onlinestatus), DSL synchronisation and its rates, the rates of the
//     Internet access, the time online, the main and guest Wi-Fi;
//   - data/DeviceList.json (session): the devices of the home network, on a
//     LAN port, on the 2.4 GHz or on the 5 GHz Wi-Fi.
//
// Every field is optional: Smart 3, Smart 4, Smart 4 Plus and the Typ A/R
// variants do not expose the same ones, and a missing field gives null, never
// a made-up value. Rates arrive in bit/s and leave in Mbit/s.
// -----------------------------------------------------------------------------

import { ERROR_KINDS, SpeedportError } from './errors.js';

const text = (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);

const integer = (value) => {
  const raw = typeof value === 'number' ? value : Number(String(value ?? '').trim());
  return typeof value !== 'boolean' && value !== '' && value !== null && Number.isFinite(raw)
    ? raw
    : null;
};

/** "1"/"0", "online"/"offline": a boolean, or null when absent or unknown. */
const flag = (value, onValues = ['1', 'true', 'online', 'up', 'on']) => {
  const raw = text(String(value ?? ''));
  if (raw === null) {
    return null;
  }
  const lower = raw.toLowerCase();
  if (onValues.includes(lower)) {
    return true;
  }
  if (['0', 'false', 'offline', 'down', 'off', 'idle', 'disabled'].includes(lower)) {
    return false;
  }
  return null;
};

const round = (value, digits) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

/** bit/s (string or number) → Mbit/s, or null. A line never syncs at 0. */

export function mbps(value) {
  const bits = integer(value);
  if (bits === null || bits <= 0) {
    return null;
  }
  return round(bits / 1e6, 2);
}

/** A MAC address as aa:bb:cc:dd:ee:ff, from "AA-BB-CC-DD-EE-FF" or "aa:bb:…"; else null. */
export function normalizeMac(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const parts = value.trim().split(/[-:]/);
  if (parts.length !== 6 || !parts.every((part) => /^[0-9a-f]{2}$/i.test(part))) {
    return null;
  }
  const mac = parts.join(':').toLowerCase();
  return mac === '00:00:00:00:00:00' || mac === 'ff:ff:ff:ff:ff:ff' ? null : mac;
}

/**
 * Seconds since the Internet connection came up: "days_online" + "time_online"
 * (Smart 3), else "inet_uptime", the local date of the connection (Smart 4).
 */
function connectedSeconds(status, now) {
  const days = integer(status.days_online);
  const time = text(status.time_online)?.match(/^(\d{1,2}):(\d{2}):(\d{2})$/);
  if (days !== null && days >= 0 && time) {
    return days * 86_400 + Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]);
  }
  const since = text(status.inet_uptime)?.match(
    /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/,
  );
  if (since) {
    // The box gives its local time; the container runs in the time zone of
    // Gladys (TZ, set by the supervisor), the one of the house.
    const [, y, mo, d, h, mi, s] = since.map(Number);
    const start = new Date(y, mo - 1, d, h, mi, s).getTime();
    const seconds = Math.floor((now - start) / 1000);
    // A clock not set yet (1970) or ahead: no value rather than a wrong one.
    return seconds >= 0 && seconds < 10 * 365 * 86_400 ? seconds : null;
  }
  return null;
}

/**
 * @param {Record<string, unknown>} status flattened data/Status.json
 * @param {number} now ms
 */
export function parseStatus(status, now) {
  const internet = flag(status.onlinestatus ?? status.online_status);
  return {
    model: text(status.device_name)?.slice(0, 60) ?? null,
    serial: text(status.serial_number),
    firmware: text(status.firmware_version),
    internet,
    dslLink: flag(status.dsl_link_status),
    dslDownload: mbps(status.dsl_downstream),
    dslUpload: mbps(status.dsl_upstream),
    internetDownload: mbps(status.inet_download),
    internetUpload: mbps(status.inet_upload),
    connectedSeconds: internet === false ? null : connectedSeconds(status, now),
    // use_wlan on Smart 4, wlan_active on Smart 3.
    wifi: flag(status.use_wlan ?? status.wlan_active),
    guestWifi: flag(status.wlan_guest_active),
    wifiSsid: text(status.wlan_ssid),
    guestSsid: text(status.wlan_guest_ssid),
    rebooting: flag(status.rebooting) === true,
  };
}

// The lists of devices of DeviceList.json: on Smart 4 by link (LAN, 2.4 GHz,
// 5 GHz), on Smart 3 one list for all.
const DEVICE_LISTS = {
  addmlandevice: 'lan',
  addmwlandevice: 'wlan',
  addmwlan5device: 'wlan5',
  addmdevice: null,
};
const LINKS = ['lan', 'wlan', 'wlan5'];

/**
 * The devices of the home network; one entry per MAC address.
 * @param {Record<string, unknown>} list flattened data/DeviceList.json
 * @returns {Array<{ mac: string, name: string|null, ip: string|null, connected: boolean, link: string|null }>}
 */
export function parseDevices(list) {
  // A document without any device list (an error page, a session lost) is not
  // "nobody connected": it would send the whole household away.
  if (!Object.keys(DEVICE_LISTS).some((key) => Array.isArray(list?.[key]))) {
    throw new SpeedportError(ERROR_KINDS.PROTOCOL, 'DeviceList.json holds no device list');
  }
  const byMac = new Map();
  for (const [key, defaultLink] of Object.entries(DEVICE_LISTS)) {
    const entries = Array.isArray(list?.[key]) ? list[key] : [];
    for (const entry of entries) {
      const mac = normalizeMac(entry?.mdevice_mac);
      if (!mac) {
        continue;
      }
      const type = integer(entry.mdevice_type);
      const ip = text(entry.mdevice_ipv4);
      const device = {
        mac,
        name: text(entry.mdevice_name)?.slice(0, 60) ?? null,
        ip: ip && /^\d{1,3}(\.\d{1,3}){3}$/.test(ip) && ip !== '0.0.0.0' ? ip : null,
        connected: flag(entry.mdevice_connected) === true,
        link: defaultLink ?? (type !== null && type >= 0 ? LINKS[type % 3] : null),
      };
      const known = byMac.get(mac);
      // The same device in two lists (it moved from 2.4 to 5 GHz): the
      // connected entry wins.
      if (!known || (!known.connected && device.connected)) {
        byMac.set(mac, device);
      }
    }
  }
  return [...byMac.values()];
}

/** Whether a flattened document answers as a Speedport does (Status.json). */
export const isSpeedportStatus = (status) =>
  Boolean(
    status &&
    typeof status === 'object' &&
    ('device_name' in status || 'onlinestatus' in status || 'router_state' in status),
  );
