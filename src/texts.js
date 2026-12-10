// -----------------------------------------------------------------------------
// Texts the integration sends to Gladys outside the widgets (src/widgets.js):
// connection status, errors, the report of the configuration action, the
// errors of the commands. Four languages, the four of the Gladys interface;
// German says "du", Spanish "usted". test/i18n.test.js checks every table.
// Brand names (Telekom, Speedport) stay as is.
// -----------------------------------------------------------------------------

import { ERROR_KINDS } from './speedport/errors.js';

/**
 * An action failure: Gladys shows the thrown message in red, the returned one
 * in green. The message is the multi-language object.
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

export const INIT_FAILED = {
  en: 'Initialization failed, check the integration logs.',
  fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
  de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
  es: 'La inicialización ha fallado, consulte los registros de la integración.',
};

export const CONNECTION_TEXT = {
  invalidHost: {
    en: 'Address not understood (local address of the Speedport), e.g. 192.168.2.1',
    fr: 'Adresse incomprise (adresse locale du Speedport), ex. 192.168.2.1',
    de: 'Adresse nicht verstanden (lokale Adresse des Speedport), z. B. 192.168.2.1',
    es: 'Dirección no válida (dirección local del Speedport), p. ej. 192.168.2.1',
  },
  connecting: {
    en: 'Connecting to the Speedport…',
    fr: 'Connexion au Speedport…',
    de: 'Verbindung zum Speedport…',
    es: 'Conectando con el Speedport…',
  },
};

// One short explanation per error kind (src/speedport/errors.js).
export const ERROR_TEXT = {
  [ERROR_KINDS.UNREACHABLE]: {
    en: 'the Speedport does not answer at this address',
    fr: 'le Speedport ne répond pas à cette adresse',
    de: 'der Speedport antwortet unter dieser Adresse nicht',
    es: 'el Speedport no responde en esta dirección',
  },
  [ERROR_KINDS.NOT_SPEEDPORT]: {
    en: 'no Speedport web interface at this address',
    fr: "pas d'interface web Speedport à cette adresse",
    de: 'keine Speedport-Weboberfläche unter dieser Adresse',
    es: 'no hay interfaz web de Speedport en esta dirección',
  },
  [ERROR_KINDS.AUTH]: {
    en: 'device password refused by the Speedport',
    fr: "mot de passe de l'appareil refusé par le Speedport",
    de: 'Gerätepasswort vom Speedport abgelehnt',
    es: 'contraseña del dispositivo rechazada por el Speedport',
  },
  [ERROR_KINDS.LOCKED]: {
    en: 'too many failed logins: the Speedport refuses logins for a while',
    fr: 'trop de connexions échouées : le Speedport refuse les connexions un moment',
    de: 'zu viele fehlgeschlagene Anmeldungen: Der Speedport sperrt sie eine Weile',
    es: 'demasiados inicios de sesión fallidos: el Speedport los bloquea un tiempo',
  },
  [ERROR_KINDS.BUSY]: {
    en: 'the web interface of the Speedport is open elsewhere: log out of it',
    fr: "l'interface web du Speedport est ouverte ailleurs : déconnectez-vous-en",
    de: 'die Weboberfläche des Speedport ist woanders offen: Melde dich dort ab',
    es: 'la interfaz web del Speedport está abierta en otro lugar: cierre la sesión',
  },
  [ERROR_KINDS.PROTOCOL]: {
    en: 'unexpected answer from the Speedport, see the logs',
    fr: 'réponse inattendue du Speedport, voir les logs',
    de: 'unerwartete Antwort des Speedport, sieh in den Protokollen nach',
    es: 'respuesta inesperada del Speedport, consulte los registros',
  },
};

// The "Test the connection" report.
export const REPORT_TEXT = {
  en: {
    connected: (name, firmware) => `Connected to ${name} (firmware ${firmware}).`,
    internetOn: 'Internet: connected.',
    internetOff: 'Internet: disconnected.',
    dsl: (down, up) => `DSL line: synchronised at ${down} / ${up} Mbit/s.`,
    dslOff: 'DSL line: not synchronised.',
    hosts: (online, total) => `Devices: ${online} connected, ${total} known by the box.`,
    noPassword: 'Devices: enter the device password to follow them.',
    hostsError: (reason) => `Devices: not readable (${reason}).`,
    wifiOn: 'Wi-Fi control allowed.',
    wifiOff: 'Wi-Fi control not allowed.',
    rebootOn: 'Reboot allowed.',
    rebootOff: 'Reboot not allowed.',
  },
  fr: {
    connected: (name, firmware) => `Connecté à ${name} (firmware ${firmware}).`,
    internetOn: 'Internet : connecté.',
    internetOff: 'Internet : déconnecté.',
    dsl: (down, up) => `Ligne DSL : synchronisée à ${down} / ${up} Mbit/s.`,
    dslOff: 'Ligne DSL : non synchronisée.',
    hosts: (online, total) => `Appareils : ${online} connectés, ${total} connus de la box.`,
    noPassword: "Appareils : saisissez le mot de passe de l'appareil pour les suivre.",
    hostsError: (reason) => `Appareils : illisibles (${reason}).`,
    wifiOn: 'Pilotage du Wi-Fi autorisé.',
    wifiOff: 'Pilotage du Wi-Fi non autorisé.',
    rebootOn: 'Redémarrage autorisé.',
    rebootOff: 'Redémarrage non autorisé.',
  },
  de: {
    connected: (name, firmware) => `Verbunden mit ${name} (Firmware ${firmware}).`,
    internetOn: 'Internet: verbunden.',
    internetOff: 'Internet: getrennt.',
    dsl: (down, up) => `DSL-Leitung: synchronisiert mit ${down} / ${up} Mbit/s.`,
    dslOff: 'DSL-Leitung: nicht synchronisiert.',
    hosts: (online, total) => `Geräte: ${online} verbunden, ${total} der Box bekannt.`,
    noPassword: 'Geräte: Gib das Gerätepasswort ein, um sie zu verfolgen.',
    hostsError: (reason) => `Geräte: nicht lesbar (${reason}).`,
    wifiOn: 'WLAN-Steuerung erlaubt.',
    wifiOff: 'WLAN-Steuerung nicht erlaubt.',
    rebootOn: 'Neustart erlaubt.',
    rebootOff: 'Neustart nicht erlaubt.',
  },
  es: {
    connected: (name, firmware) => `Conectado a ${name} (firmware ${firmware}).`,
    internetOn: 'Internet: conectado.',
    internetOff: 'Internet: desconectado.',
    dsl: (down, up) => `Línea DSL: sincronizada a ${down} / ${up} Mbit/s.`,
    dslOff: 'Línea DSL: no sincronizada.',
    hosts: (online, total) =>
      `Dispositivos: ${online} conectados, ${total} conocidos por el router.`,
    noPassword: 'Dispositivos: introduzca la contraseña del dispositivo para seguirlos.',
    hostsError: (reason) => `Dispositivos: no legibles (${reason}).`,
    wifiOn: 'Control del Wi-Fi permitido.',
    wifiOff: 'Control del Wi-Fi no permitido.',
    rebootOn: 'Reinicio permitido.',
    rebootOff: 'Reinicio no permitido.',
  },
};

// Errors of the commands (switches, scene action, widget buttons), shown in Gladys.
export const ACTION_TEXT = {
  rebootDisabled: {
    en: 'Reboot is not allowed: tick "Allow the reboot" in the configuration.',
    fr: 'Le redémarrage est interdit : cochez « Autoriser le redémarrage » dans la configuration.',
    de: 'Neustart ist nicht erlaubt: Aktiviere „Neustart erlauben“ in der Konfiguration.',
    es: 'El reinicio no está permitido: marque «Permitir el reinicio» en la configuración.',
  },
  wifiDisabled: {
    en: 'Wi-Fi control is not allowed: tick "Allow the Wi-Fi control" in the configuration.',
    fr: 'Le pilotage du Wi-Fi est interdit : cochez « Autoriser le pilotage du Wi-Fi » dans la configuration.',
    de: 'WLAN-Steuerung ist nicht erlaubt: Aktiviere „WLAN-Steuerung erlauben“ in der Konfiguration.',
    es: 'El control del Wi-Fi no está permitido: marque «Permitir el control del Wi-Fi» en la configuración.',
  },
  noPassword: {
    en: 'Enter the device password of the Speedport in the configuration.',
    fr: "Saisissez le mot de passe de l'appareil du Speedport dans la configuration.",
    de: 'Gib das Gerätepasswort des Speedport in der Konfiguration ein.',
    es: 'Introduzca la contraseña del dispositivo del Speedport en la configuración.',
  },
  noFeature: {
    en: 'This Speedport does not expose this Wi-Fi network.',
    fr: "Ce Speedport n'expose pas ce réseau Wi-Fi.",
    de: 'Dieser Speedport stellt dieses WLAN nicht bereit.',
    es: 'Este Speedport no expone esta red Wi-Fi.',
  },
  unknownFeature: {
    en: 'This feature cannot be controlled.',
    fr: 'Cette fonctionnalité ne se pilote pas.',
    de: 'Diese Funktion lässt sich nicht steuern.',
    es: 'Esta función no se puede controlar.',
  },
};

export const LANGUAGE_FALLBACK = 'en';

/** The error text of a kind, as a sentence. */
export const errorMessage = (kind) => {
  const table = ERROR_TEXT[kind] ?? ERROR_TEXT[ERROR_KINDS.PROTOCOL];
  return Object.fromEntries(
    Object.entries(table).map(([language, text]) => [
      language,
      `${text.charAt(0).toUpperCase()}${text.slice(1)}.`,
    ]),
  );
};

export const pick = (table, language) => table?.[language] ?? table?.[LANGUAGE_FALLBACK] ?? '';
