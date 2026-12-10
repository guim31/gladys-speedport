# Telekom Speedport for Gladys Assistant

An external integration for [Gladys Assistant](https://gladysassistant.com)
that follows a **Speedport** router of Deutsche Telekom (Speedport Smart 3,
Smart 4 and their variants) on the local network: presence of the devices you
choose, state of Internet and of the DSL line, rates, Wi-Fi and guest Wi-Fi
switches and a reboot when you allow them, scene triggers and actions, and two
dashboard widgets.

**Developed without the hardware: feedback welcome**, on
[the issues](https://github.com/guim31/gladys-speedport/issues).

> This project is not affiliated with, endorsed by or sponsored by Deutsche
> Telekom. "Telekom", "Speedport" and the T logo are trademarks of their owner,
> used here only to name the hardware the integration talks to.

## Features

- **Presence**: each device you add from the Discovery tab becomes a presence
  sensor, present while the Speedport lists it as connected (Wi-Fi or cable),
  away after a departure delay.
- **Line**: Internet connected, DSL synchronised, DSL synchronisation rates or
  Internet rates (fibre, hybrid), time online, connected devices, firmware.
- **Wi-Fi and guest Wi-Fi** as switches, and a **reboot**, both off by default
  (each has its own allowance in the configuration).
- **Scene triggers**: a followed device arrived or left, Internet down and
  restored (with the outage length).
- **Scene actions**: guest Wi-Fi on, guest Wi-Fi off, reboot.
- **Widgets**: the Speedport (with guest Wi-Fi and Reboot buttons when
  allowed), and the devices at home.
- English, French, German and Spanish.

## Requirements

- A Speedport with the encrypted web interface of the Smart generation
  (Speedport Smart 3, Smart 4, Smart 4 Plus, Smart 4 Typ A…). The Speedport Pro
  and the older W series are not supported.
- The device password ("Gerätepasswort") of the web interface. Without it, only
  the state of Internet, of the line and of the Wi-Fi is read.
- Gladys Assistant 5.1 or later.

## Installation

In Gladys: **Integrations → Install from GitHub**, with the address
`https://github.com/guim31/gladys-speedport`. Then fill in the address of the
box (`speedport.ip` or its IP address) and the device password, and run **Test
the connection**. The full documentation is in [docs/en.md](docs/en.md) (also in
[French](docs/fr.md), [German](docs/de.md) and [Spanish](docs/es.md)).

## How it works

The Speedport encrypts its JSON files (`/data/*.json`) and the forms it
receives with AES-CCM. The public files (`Status.json`, the login exchange) use
a key known to every box; the login gives a challenge, the integration answers
with `SHA-256(challenge:password)`, and the challenge becomes the key of the
session. At each reading the container reads `Status.json` without login; with
the password it opens a short session, reads `DeviceList.json` and logs out at
once, because the box accepts a single web session. Commands (Wi-Fi,
reboot) go the same way, with the token of their page. The devices are
published with `should_poll: false`: the container reads the box on its own
timer and only publishes the values that change (plus a heartbeat). After a
refused password it waits one hour before trying again, so the box does not
lock its logins.

## Development

```bash
npm ci
npm run format:check
npm run lint
npm test
npx -y github:GladysAssistant/integration-store --skip-image-check .
```

The tests run against the fake Gladys of the SDK and a faithful in-memory
Speedport (`test/helpers/fakeSpeedport.js`: real encryption, challenge login,
single session, wrong password and lock), and decrypt real captures of a
Speedport Smart 3 byte for byte (`test/codec.test.js`).

## Limits

- Developed and tested without the hardware.
- Speedport Pro, the W series and the Telekom routers of other brands are not
  supported.
- No change of the Wi-Fi names or keys, no telephone.

## Credits

- [speedport-api](https://github.com/Andre0512/speedport-api) (Andre0512), the
  library of the Home Assistant integration "Speedport": the protocol and the
  fields of `Status.json`.
- [ioBroker.speedport](https://github.com/hacki11/ioBroker.speedport) (MIT,
  hacki11): the login and the real encrypted captures of a Speedport Smart 3
  used as fixtures (anonymized).
- [ha-speedport-smart](https://github.com/aarikmudgal/ha-speedport-smart)
  (aarikmudgal): the fields of a Speedport Smart 4.
- Cover: Telekom logo from
  [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Telekom_Logo_2013_white.svg).

## License

Apache-2.0, see [LICENSE](LICENSE).
