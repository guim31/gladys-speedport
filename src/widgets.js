// -----------------------------------------------------------------------------
// Dashboard widgets (manifest `widgets`, Gladys 5.1+):
//
//   - `box`: the state of Internet, the rates of the line, the devices
//     connected, the DSL line, the Wi-Fi networks, the time online and the
//     firmware; a button for the guest Wi-Fi when its control is allowed, a
//     Reboot button with confirmation when the reboot is allowed. Every block
//     but the state of Internet has a setting to hide it;
//   - `presence`: the devices followed as presence sensors, present first,
//     with the names given in Gladys.
//
// Every figure is sent as a value, not bound to a device feature: the widgets
// work before the devices are added to Gladys. Budget of the core: 8
// components, 2 texts. (Adapted from guim31/gladys-sagemcom.)
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { DEVICE_TYPES, boxName, parseDeviceId } from './devices.js';
import { WIDGET_KEYS } from './hub.js';
import { ERROR_KINDS } from './speedport/errors.js';
import { normalizeMac } from './speedport/model.js';
import { CONNECTION_TEXT, ERROR_TEXT, pick } from './texts.js';

// Action keys of the buttons: permanent once published.
export const ACTIONS = Object.freeze({
  GUEST_ON: 'guest_wifi_on',
  GUEST_OFF: 'guest_wifi_off',
  REBOOT: 'reboot',
});
const MAX_ROWS = 10;

export const TEXT = {
  waiting: {
    en: 'Waiting for the first reading of the Speedport…',
    fr: 'En attente de la première lecture du Speedport…',
    de: 'Warte auf die erste Abfrage des Speedport…',
    es: 'Esperando la primera lectura del Speedport…',
  },
  noClient: {
    en: 'No device followed: add them from the Discovery tab of the integration.',
    fr: "Aucun appareil suivi : ajoutez-les depuis l'onglet Découverte de l'intégration.",
    de: 'Kein Gerät verfolgt: Füge sie im Tab „Entdecken“ der Integration hinzu.',
    es: 'Ningún dispositivo seguido: añádalos desde la pestaña Descubrir de la integración.',
  },
  noPassword: {
    en: 'Enter the device password of the Speedport to follow your devices.',
    fr: "Saisissez le mot de passe de l'appareil du Speedport pour suivre vos appareils.",
    de: 'Gib das Gerätepasswort des Speedport ein, um deine Geräte zu verfolgen.',
    es: 'Introduzca la contraseña del dispositivo del Speedport para seguir sus dispositivos.',
  },
  nobody: {
    en: 'No followed device is present.',
    fr: "Aucun appareil suivi n'est présent.",
    de: 'Kein verfolgtes Gerät ist anwesend.',
    es: 'Ningún dispositivo seguido está presente.',
  },
  more: {
    en: 'more devices',
    fr: 'autres appareils',
    de: 'weitere Geräte',
    es: 'dispositivos más',
  },
  download: { en: 'Download', fr: 'Descendant', de: 'Download', es: 'Descarga' },
  upload: { en: 'Upload', fr: 'Montant', de: 'Upload', es: 'Subida' },
  devices: { en: 'Devices', fr: 'Appareils', de: 'Geräte', es: 'Dispositivos' },
  present: { en: 'Present', fr: 'Présents', de: 'Anwesend', es: 'Presentes' },
  internet: { en: 'Internet', fr: 'Internet', de: 'Internet', es: 'Internet' },
  dsl: { en: 'DSL line', fr: 'Ligne DSL', de: 'DSL-Leitung', es: 'Línea DSL' },
  wifi: { en: 'Wi-Fi', fr: 'Wi-Fi', de: 'WLAN', es: 'Wi-Fi' },
  guestWifi: { en: 'Guest Wi-Fi', fr: 'Wi-Fi invités', de: 'Gast-WLAN', es: 'Wi-Fi invitados' },
  online: { en: 'Online for', fr: 'En ligne depuis', de: 'Online seit', es: 'En línea desde' },
  firmware: { en: 'Firmware', fr: 'Firmware', de: 'Firmware', es: 'Firmware' },
  connected: { en: 'Connected', fr: 'Connecté', de: 'Verbunden', es: 'Conectado' },
  disconnected: { en: 'Disconnected', fr: 'Coupé', de: 'Getrennt', es: 'Cortado' },
  synced: { en: 'Synchronised', fr: 'Synchronisée', de: 'Synchron', es: 'Sincronizada' },
  notSynced: {
    en: 'Not synchronised',
    fr: 'Non synchronisée',
    de: 'Nicht synchron',
    es: 'Sin sincronizar',
  },
  on: { en: 'On', fr: 'Activé', de: 'An', es: 'Activado' },
  off: { en: 'Off', fr: 'Désactivé', de: 'Aus', es: 'Desactivado' },
  unreachable: { en: 'Unreachable', fr: 'Injoignable', de: 'Nicht erreichbar', es: 'Inaccesible' },
  error: { en: 'Error', fr: 'Erreur', de: 'Fehler', es: 'Error' },
  isPresent: { en: 'Present', fr: 'Présent', de: 'Anwesend', es: 'Presente' },
  isAway: { en: 'Away', fr: 'Absent', de: 'Abwesend', es: 'Ausente' },
  unknown: { en: 'Unknown', fr: 'Inconnu', de: 'Unbekannt', es: 'Desconocido' },
  guestOn: {
    en: 'Turn on guest Wi-Fi',
    fr: 'Activer le Wi-Fi invités',
    de: 'Gast-WLAN einschalten',
    es: 'Activar Wi-Fi invitados',
  },
  guestOff: {
    en: 'Turn off guest Wi-Fi',
    fr: 'Couper le Wi-Fi invités',
    de: 'Gast-WLAN ausschalten',
    es: 'Apagar Wi-Fi invitados',
  },
  reboot: { en: 'Reboot', fr: 'Redémarrer', de: 'Neu starten', es: 'Reiniciar' },
};

// Short time units, for "Away · 2 h" and the time online.
const UNITS = {
  en: { m: 'min', h: 'h', d: 'd' },
  fr: { m: 'min', h: 'h', d: 'j' },
  de: { m: 'min', h: 'h', d: 'T' },
  es: { m: 'min', h: 'h', d: 'd' },
};

// Toasts after a tap (≤ 200 characters).
export const DONE_TEXT = {
  en: {
    guestOn: 'The guest Wi-Fi is on.',
    guestOff: 'The guest Wi-Fi is off.',
    reboot: 'The Speedport is restarting: the network is back in a few minutes.',
  },
  fr: {
    guestOn: 'Le Wi-Fi invités est activé.',
    guestOff: 'Le Wi-Fi invités est coupé.',
    reboot: 'Le Speedport redémarre : le réseau revient dans quelques minutes.',
  },
  de: {
    guestOn: 'Das Gast-WLAN ist an.',
    guestOff: 'Das Gast-WLAN ist aus.',
    reboot: 'Der Speedport startet neu: Das Netzwerk ist in ein paar Minuten zurück.',
  },
  es: {
    guestOn: 'El Wi-Fi de invitados está activado.',
    guestOff: 'El Wi-Fi de invitados está desactivado.',
    reboot: 'El Speedport se está reiniciando: la red vuelve en unos minutos.',
  },
};

const t = (table, language) => pick(table, language);
export const fit = (value, max) =>
  value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;

/** "2 h", "3 j 4 h", "12 min". */
export function shortDuration(seconds, language) {
  const units = UNITS[language] ?? UNITS.en;
  const minutes = Math.max(0, Math.floor(seconds / 60));
  if (minutes < 60) {
    return `${minutes} ${units.m}`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours} ${units.h}`;
  }
  const days = Math.floor(hours / 24);
  const rest = hours % 24;
  return rest ? `${days} ${units.d} ${rest} ${units.h}` : `${days} ${units.d}`;
}

const rate = (value) => (value === null || value === undefined ? '–' : value.toFixed(1));
const shown = (value) => value !== false && value !== 'false';

function message(table, language, ttl = 300) {
  return {
    ttl_seconds: ttl,
    components: [{ type: 'text', variant: 'body', text: t(table, language) }],
  };
}

const ttlOf = (hub) => Math.max(10, Math.min(3600, Math.round(hub.config.pollIntervalMs / 1000)));

const onOff = (value, language) => ({
  icon: value ? 'wifi' : 'wifi-off',
  value: t(value ? TEXT.on : TEXT.off, language),
  color: value ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.NEUTRAL,
});

// --- box ---------------------------------------------------------------------------

async function getBox(hub, { settings = {}, language = 'en' }) {
  if (!hub.config.host) {
    return message(CONNECTION_TEXT.invalidHost, language);
  }
  if (!hub.box || hub.snapshot.reachable === null) {
    return message(TEXT.waiting, language, 30);
  }
  if (!hub.snapshot.reachable) {
    const kind = hub.snapshot.error?.kind ?? ERROR_KINDS.UNREACHABLE;
    return {
      ttl_seconds: ttlOf(hub),
      components: [
        { type: 'text', variant: 'body', text: fit(pick(ERROR_TEXT[kind], language), 300) },
        {
          type: 'status',
          items: [
            {
              label: fit(boxName(hub.box), 40),
              icon: 'alert-triangle',
              value: t(kind === ERROR_KINDS.UNREACHABLE ? TEXT.unreachable : TEXT.error, language),
              color: WIDGET_COLORS.DANGER,
            },
          ],
        },
      ],
    };
  }

  const components = [];
  const { status, hosts, hostsError } = hub.snapshot;
  // The rates of the line: its DSL synchronisation, else the Internet access.
  const dsl = status.dslDownload !== null && status.dslLink !== false;
  const download = dsl ? status.dslDownload : status.internetDownload;
  const upload = dsl ? status.dslUpload : status.internetUpload;
  if ((download !== null || upload !== null) && shown(settings.show_rates)) {
    components.push(
      {
        type: 'value',
        value: rate(download),
        unit: 'Mbit/s',
        label: t(TEXT.download, language),
        icon: 'arrow-down',
        color: WIDGET_COLORS.PRIMARY,
      },
      {
        type: 'value',
        value: rate(upload),
        unit: 'Mbit/s',
        label: t(TEXT.upload, language),
        icon: 'arrow-up',
        color: WIDGET_COLORS.INFO,
      },
    );
  }
  if (hosts && shown(settings.show_devices)) {
    components.push({
      type: 'value',
      value: hosts.online,
      label: t(TEXT.devices, language),
      icon: 'monitor',
    });
  }

  const items = [];
  if (status.internet !== null) {
    items.push({
      label: t(TEXT.internet, language),
      icon: status.internet ? 'globe' : 'x-circle',
      value: t(status.internet ? TEXT.connected : TEXT.disconnected, language),
      color: status.internet ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.DANGER,
    });
  }
  const details = shown(settings.show_details);
  if (status.dslLink !== null && details) {
    items.push({
      label: t(TEXT.dsl, language),
      icon: 'activity',
      value: t(status.dslLink ? TEXT.synced : TEXT.notSynced, language),
      color: status.dslLink ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.DANGER,
    });
  }
  if (shown(settings.show_wifi)) {
    if (status.wifi !== null) {
      items.push({ label: t(TEXT.wifi, language), ...onOff(status.wifi, language) });
    }
    if (status.guestWifi !== null) {
      items.push({ label: t(TEXT.guestWifi, language), ...onOff(status.guestWifi, language) });
    }
  }
  if (status.connectedSeconds !== null && details) {
    items.push({
      label: t(TEXT.online, language),
      icon: 'clock',
      value: shortDuration(status.connectedSeconds, language),
      color: WIDGET_COLORS.NEUTRAL,
    });
  }
  if (hub.box.firmware && details) {
    items.push({
      label: t(TEXT.firmware, language),
      icon: 'package',
      value: fit(hub.box.firmware, 40),
      color: WIDGET_COLORS.NEUTRAL,
    });
  }
  if (items.length) {
    components.push({ type: 'status', items });
  }
  if (
    hostsError &&
    [ERROR_KINDS.AUTH, ERROR_KINDS.LOCKED, ERROR_KINDS.BUSY].includes(hostsError.kind)
  ) {
    components.push({
      type: 'text',
      variant: 'caption',
      text: fit(pick(ERROR_TEXT[hostsError.kind], language), 200),
    });
  }
  if (
    hub.config.allowWifiControl &&
    hub.config.password &&
    status.guestWifi !== null &&
    shown(settings.show_guest_wifi)
  ) {
    const on = status.guestWifi;
    components.push({
      type: 'button',
      label: t(on ? TEXT.guestOff : TEXT.guestOn, language),
      icon: on ? 'wifi-off' : 'wifi',
      style: 'secondary',
      action: { key: on ? ACTIONS.GUEST_OFF : ACTIONS.GUEST_ON },
    });
  }
  if (hub.config.allowReboot && hub.config.password && shown(settings.show_reboot)) {
    components.push({
      type: 'button',
      label: t(TEXT.reboot, language),
      icon: 'refresh-cw',
      style: 'danger',
      action: { key: ACTIONS.REBOOT, confirm: true },
    });
  }
  return { ttl_seconds: ttlOf(hub), components };
}

const toasts = (key) =>
  Object.fromEntries(Object.entries(DONE_TEXT).map(([language, table]) => [language, table[key]]));

async function actBox(hub, { actionKey }) {
  if (actionKey === ACTIONS.GUEST_ON || actionKey === ACTIONS.GUEST_OFF) {
    const on = actionKey === ACTIONS.GUEST_ON;
    await hub.setWifi('guest', on);
    return { message: toasts(on ? 'guestOn' : 'guestOff') };
  }
  if (actionKey === ACTIONS.REBOOT) {
    await hub.reboot();
    return { message: toasts('reboot') };
  }
  throw new Error(`Unknown action ${actionKey}`);
}

// --- presence ----------------------------------------------------------------------

/** The followed devices, with their Gladys name and their presence. */
export function presenceRows(hub) {
  const now = hub.now();
  return hub
    .createdDevices(DEVICE_TYPES.CLIENT)
    .map((device) => {
      const mac = normalizeMac(parseDeviceId(hub.gladys, device.external_id).id);
      const record = mac ? hub.presence.get(mac) : null;
      return {
        name: device.name || mac || '?',
        present: record?.present ?? null,
        // Away since it was last seen (nothing when never seen since the start).
        since: record?.present === 0 ? (record.lastSeen ?? null) : null,
        now,
      };
    })
    .sort(
      (a, b) =>
        (b.present === 1) - (a.present === 1) ||
        (b.present === 0) - (a.present === 0) ||
        a.name.localeCompare(b.name),
    );
}

async function getPresence(hub, { settings = {}, language = 'en' }) {
  if (!hub.config.host) {
    return message(CONNECTION_TEXT.invalidHost, language);
  }
  if (!hub.config.password) {
    return message(TEXT.noPassword, language);
  }
  const all = presenceRows(hub);
  if (all.length === 0) {
    return message(TEXT.noClient, language);
  }
  const rows = settings.show === 'present' ? all.filter((row) => row.present === 1) : all;
  const presentCount = all.filter((row) => row.present === 1).length;
  const components = [
    {
      type: 'value',
      value: presentCount,
      unit: `/ ${all.length}`.slice(0, 6),
      label: t(TEXT.present, language),
      icon: 'users',
      color: presentCount ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.NEUTRAL,
    },
  ];
  if (hub.snapshot.reachable === false) {
    components.push({
      type: 'text',
      variant: 'caption',
      text: fit(
        `${t(TEXT.unreachable, language)} · ${hub.box ? boxName(hub.box) : hub.config.host}`,
        80,
      ),
    });
  }
  if (rows.length === 0) {
    components.push({ type: 'text', variant: 'body', text: t(TEXT.nobody, language) });
    return { ttl_seconds: 60, components };
  }
  components.push({
    type: 'status',
    items: rows.slice(0, MAX_ROWS).map((row) => {
      if (row.present === 1) {
        return {
          label: fit(row.name, 40),
          icon: 'user-check',
          value: t(TEXT.isPresent, language),
          color: WIDGET_COLORS.SUCCESS,
        };
      }
      if (row.present === 0) {
        const ago = row.since ? ` · ${shortDuration((row.now - row.since) / 1000, language)}` : '';
        return {
          label: fit(row.name, 40),
          icon: 'user-x',
          value: fit(`${t(TEXT.isAway, language)}${ago}`, 40),
          color: WIDGET_COLORS.NEUTRAL,
        };
      }
      return {
        label: fit(row.name, 40),
        icon: 'help-circle',
        value: t(TEXT.unknown, language),
        color: WIDGET_COLORS.NEUTRAL,
      };
    }),
  });
  const texts = components.filter((component) => component.type === 'text').length;
  if (rows.length > MAX_ROWS && texts < 2) {
    components.push({
      type: 'text',
      variant: 'caption',
      text: `+${rows.length - MAX_ROWS} ${t(TEXT.more, language)}`,
    });
  }
  return { ttl_seconds: 60, components };
}

async function actPresence(_hub, { actionKey }) {
  throw new Error(`Unknown action ${actionKey}`);
}

export const WIDGETS = {
  [WIDGET_KEYS.BOX]: { get: getBox, action: actBox },
  [WIDGET_KEYS.PRESENCE]: { get: getPresence, action: actPresence },
};
