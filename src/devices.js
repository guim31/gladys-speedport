// -----------------------------------------------------------------------------
// The Gladys devices of the integration (category/type couples of the core
// table, see test/gladys-rules.test.js):
//
// The box (one device, id = its serial number), each feature only when the
// firmware gives the field:
//   internet            input/binary, 1 = the box is online
//   dsl_sync            input/binary, 1 = the DSL line is synchronised
//   dsl_download/upload datarate/rate in Mbit/s, synchronisation rates of the line
//   internet_download/upload  datarate/rate in Mbit/s, rates of the Internet access
//   connection_time     duration/integer in hours since the connection came up
//   connected_devices   counter-sensor/integer, devices connected (with the password)
//   firmware_version    text/text
//   wifi, guest_wifi    switch/binary, controllable once "Allow the Wi-Fi
//                       control" is ticked (refused before, in red)
//
// A network device the user chose (one device per MAC address):
//   presence            presence-sensor/binary, 1 = connected to the box
//
// The reboot is a scene action and a widget button, off by default.
// Every device is published with should_poll: false: the integration reads
// the box on its own timer (src/hub.js).
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';

export const DEVICE_TYPES = Object.freeze({
  BOX: 'box',
  CLIENT: 'client',
});

// Suffixes of the feature external ids: permanent once published.
export const FEATURE_KEYS = Object.freeze({
  INTERNET: 'internet',
  DSL_SYNC: 'dsl_sync',
  DSL_DOWNLOAD: 'dsl_download',
  DSL_UPLOAD: 'dsl_upload',
  INTERNET_DOWNLOAD: 'internet_download',
  INTERNET_UPLOAD: 'internet_upload',
  CONNECTION_TIME: 'connection_time',
  CONNECTED: 'connected_devices',
  FIRMWARE: 'firmware_version',
  WIFI: 'wifi',
  GUEST_WIFI: 'guest_wifi',
  PRESENCE: 'presence',
});

// Feature names, in the language chosen in the configuration (Gladys does not
// tell a device integration the user's language). Frozen at creation in Gladys.
export const NAMES = {
  en: {
    [FEATURE_KEYS.INTERNET]: 'Internet connected',
    [FEATURE_KEYS.DSL_SYNC]: 'DSL synchronised',
    [FEATURE_KEYS.DSL_DOWNLOAD]: 'DSL sync download',
    [FEATURE_KEYS.DSL_UPLOAD]: 'DSL sync upload',
    [FEATURE_KEYS.INTERNET_DOWNLOAD]: 'Internet download rate',
    [FEATURE_KEYS.INTERNET_UPLOAD]: 'Internet upload rate',
    [FEATURE_KEYS.CONNECTION_TIME]: 'Connected for',
    [FEATURE_KEYS.CONNECTED]: 'Connected devices',
    [FEATURE_KEYS.FIRMWARE]: 'Firmware version',
    [FEATURE_KEYS.WIFI]: 'Wi-Fi',
    [FEATURE_KEYS.GUEST_WIFI]: 'Guest Wi-Fi',
    [FEATURE_KEYS.PRESENCE]: 'Presence',
    client: (mac) => `Device ${mac}`,
  },
  fr: {
    [FEATURE_KEYS.INTERNET]: 'Internet connecté',
    [FEATURE_KEYS.DSL_SYNC]: 'Ligne DSL synchronisée',
    [FEATURE_KEYS.DSL_DOWNLOAD]: 'Synchro DSL descendante',
    [FEATURE_KEYS.DSL_UPLOAD]: 'Synchro DSL montante',
    [FEATURE_KEYS.INTERNET_DOWNLOAD]: 'Débit Internet descendant',
    [FEATURE_KEYS.INTERNET_UPLOAD]: 'Débit Internet montant',
    [FEATURE_KEYS.CONNECTION_TIME]: 'Connecté depuis',
    [FEATURE_KEYS.CONNECTED]: 'Appareils connectés',
    [FEATURE_KEYS.FIRMWARE]: 'Version du firmware',
    [FEATURE_KEYS.WIFI]: 'Wi-Fi',
    [FEATURE_KEYS.GUEST_WIFI]: 'Wi-Fi invités',
    [FEATURE_KEYS.PRESENCE]: 'Présence',
    client: (mac) => `Appareil ${mac}`,
  },
  de: {
    [FEATURE_KEYS.INTERNET]: 'Internet verbunden',
    [FEATURE_KEYS.DSL_SYNC]: 'DSL synchronisiert',
    [FEATURE_KEYS.DSL_DOWNLOAD]: 'DSL-Sync Download',
    [FEATURE_KEYS.DSL_UPLOAD]: 'DSL-Sync Upload',
    [FEATURE_KEYS.INTERNET_DOWNLOAD]: 'Internet-Download-Rate',
    [FEATURE_KEYS.INTERNET_UPLOAD]: 'Internet-Upload-Rate',
    [FEATURE_KEYS.CONNECTION_TIME]: 'Verbunden seit',
    [FEATURE_KEYS.CONNECTED]: 'Verbundene Geräte',
    [FEATURE_KEYS.FIRMWARE]: 'Firmware-Version',
    [FEATURE_KEYS.WIFI]: 'WLAN',
    [FEATURE_KEYS.GUEST_WIFI]: 'Gast-WLAN',
    [FEATURE_KEYS.PRESENCE]: 'Anwesenheit',
    client: (mac) => `Gerät ${mac}`,
  },
  es: {
    [FEATURE_KEYS.INTERNET]: 'Internet conectado',
    [FEATURE_KEYS.DSL_SYNC]: 'Línea DSL sincronizada',
    [FEATURE_KEYS.DSL_DOWNLOAD]: 'Sincronización DSL bajada',
    [FEATURE_KEYS.DSL_UPLOAD]: 'Sincronización DSL subida',
    [FEATURE_KEYS.INTERNET_DOWNLOAD]: 'Velocidad de descarga',
    [FEATURE_KEYS.INTERNET_UPLOAD]: 'Velocidad de subida',
    [FEATURE_KEYS.CONNECTION_TIME]: 'Conectado desde hace',
    [FEATURE_KEYS.CONNECTED]: 'Dispositivos conectados',
    [FEATURE_KEYS.FIRMWARE]: 'Versión del firmware',
    [FEATURE_KEYS.WIFI]: 'Wi-Fi',
    [FEATURE_KEYS.GUEST_WIFI]: 'Wi-Fi de invitados',
    [FEATURE_KEYS.PRESENCE]: 'Presencia',
    client: (mac) => `Dispositivo ${mac}`,
  },
};

export const names = (language) => NAMES[language] ?? NAMES.en;

// Display bounds (the core never applies them on write).
const MAX_RATE_MBPS = 10_000;
const MAX_HOURS = 100_000;
const MAX_CLIENTS = 1000;

const sensor = (definition) => ({
  read_only: true,
  has_feedback: false,
  keep_history: true,
  ...definition,
});

const binary = () =>
  sensor({
    category: DEVICE_FEATURE_CATEGORIES.INPUT,
    type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
    min: 0,
    max: 1,
  });

const rate = () =>
  sensor({
    category: DEVICE_FEATURE_CATEGORIES.DATARATE,
    type: DEVICE_FEATURE_TYPES.DATARATE.RATE,
    unit: DEVICE_FEATURE_UNITS.MEGABITS_PER_SECOND,
    min: 0,
    max: MAX_RATE_MBPS,
  });

// A Wi-Fi network: a switch, whose state comes back from the box (feedback).
// read_only is false even while the control is not allowed: Gladys keeps the
// read_only of the creation, and the hub refuses the order (in red) instead.
const wifiSwitch = () => ({
  category: DEVICE_FEATURE_CATEGORIES.SWITCH,
  type: DEVICE_FEATURE_TYPES.SWITCH.BINARY,
  read_only: false,
  has_feedback: true,
  keep_history: true,
  min: 0,
  max: 1,
});

/** A text usable in an external id: lowercase letters, digits and dashes. */
export function slugify(value) {
  return String(value)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export const boxIds = (gladys, boxId) => gladys.externalIds(DEVICE_TYPES.BOX, boxId);
export const clientIds = (gladys, mac) => gladys.externalIds(DEVICE_TYPES.CLIENT, mac);

/**
 * What kind of device an external id is, and its platform id.
 * @returns {{ type: string, id: string }|null}
 */
export function parseDeviceId(gladys, externalId) {
  if (typeof externalId !== 'string') {
    return null;
  }
  for (const type of Object.values(DEVICE_TYPES)) {
    const prefix = gladys.externalIds(type, '').device;
    if (externalId.startsWith(prefix) && externalId.length > prefix.length) {
      return { type, id: externalId.slice(prefix.length) };
    }
  }
  return null;
}

/** "Speedport Smart 4", from the model the box gives. */
export const boxName = (box) => {
  const model = box?.model;
  if (!model) {
    return 'Speedport';
  }
  return (/speedport/i.test(model) ? model : `Speedport ${model}`).slice(0, 60);
};

/**
 * The features of the box device, from what it exposes.
 * @param {object} box { id, firmware, has: { internet, dslSync, dslRates, internetRates, connectionTime, hosts, wifi, guestWifi } }
 */
export function boxFeatures(gladys, box, language) {
  const ids = boxIds(gladys, box.id);
  const n = names(language);
  const feature = (key, definition) => ({
    ...definition,
    name: n[key],
    external_id: ids.feature(key),
  });
  const { has } = box;
  const features = [];
  if (has.internet) {
    features.push(feature(FEATURE_KEYS.INTERNET, binary()));
  }
  if (has.dslSync) {
    features.push(feature(FEATURE_KEYS.DSL_SYNC, binary()));
  }
  if (has.dslRates) {
    features.push(
      feature(FEATURE_KEYS.DSL_DOWNLOAD, rate()),
      feature(FEATURE_KEYS.DSL_UPLOAD, rate()),
    );
  }
  if (has.internetRates) {
    features.push(
      feature(FEATURE_KEYS.INTERNET_DOWNLOAD, rate()),
      feature(FEATURE_KEYS.INTERNET_UPLOAD, rate()),
    );
  }
  if (has.connectionTime) {
    features.push(
      feature(
        FEATURE_KEYS.CONNECTION_TIME,
        sensor({
          category: DEVICE_FEATURE_CATEGORIES.DURATION,
          type: DEVICE_FEATURE_TYPES.DURATION.INTEGER,
          unit: DEVICE_FEATURE_UNITS.HOURS,
          min: 0,
          max: MAX_HOURS,
          // A counter that only grows: its history says nothing a drop would not.
          keep_history: false,
        }),
      ),
    );
  }
  if (has.hosts) {
    features.push(
      feature(
        FEATURE_KEYS.CONNECTED,
        sensor({
          category: DEVICE_FEATURE_CATEGORIES.COUNTER_SENSOR,
          type: DEVICE_FEATURE_TYPES.SENSOR.INTEGER,
          min: 0,
          max: MAX_CLIENTS,
        }),
      ),
    );
  }
  if (box.firmware) {
    features.push(
      feature(
        FEATURE_KEYS.FIRMWARE,
        sensor({
          category: DEVICE_FEATURE_CATEGORIES.TEXT,
          type: DEVICE_FEATURE_TYPES.TEXT.TEXT,
          keep_history: false,
          min: 0,
          max: 0,
        }),
      ),
    );
  }
  if (has.wifi) {
    features.push(feature(FEATURE_KEYS.WIFI, wifiSwitch()));
  }
  if (has.guestWifi) {
    features.push(feature(FEATURE_KEYS.GUEST_WIFI, wifiSwitch()));
  }
  return features;
}

/** The discovery payload of the box. */
export function buildBoxDevice(gladys, box, language) {
  return {
    name: boxName(box),
    external_id: boxIds(gladys, box.id).device,
    model: box.model ?? undefined,
    should_poll: false,
    params: [
      { name: 'BOX_ADDRESS', value: box.host },
      ...(box.model ? [{ name: 'MODEL', value: box.model }] : []),
      ...(box.serial ? [{ name: 'SERIAL', value: box.serial }] : []),
    ],
    features: boxFeatures(gladys, box, language),
  };
}

/** The name proposed for a network device: its name in the box, else its MAC. */
export const clientName = (client, language) => client.name ?? names(language).client(client.mac);

/** The discovery payload of a network device. */
export function buildClientDevice(gladys, client, language) {
  const ids = clientIds(gladys, client.mac);
  return {
    name: clientName(client, language).slice(0, 60),
    external_id: ids.device,
    should_poll: false,
    params: [
      { name: 'MAC_ADDRESS', value: client.mac },
      ...(client.ip ? [{ name: 'IP_ADDRESS', value: client.ip }] : []),
    ],
    features: [
      {
        name: names(language)[FEATURE_KEYS.PRESENCE],
        external_id: ids.feature(FEATURE_KEYS.PRESENCE),
        ...sensor({
          category: DEVICE_FEATURE_CATEGORIES.PRESENCE_SENSOR,
          type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
          min: 0,
          max: 1,
        }),
      },
    ],
  };
}

/** The value of a param of a device received from Gladys. */
export const paramOf = (device, name) =>
  (device?.params ?? []).find((param) => param.name === name)?.value ?? null;
