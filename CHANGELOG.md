# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

### Changed

- Declared for Germany only (`countries: ["DE"]`): the Gladys catalog of an
  instance located elsewhere no longer lists it in its browse views (the search
  still finds it). Requires Gladys 5.3.0 or later.

## [1.0.0] - 2026-12-10

### Added

- First version: Speedport Smart 3, Smart 4 and their variants on the local
  network, with their encrypted web interface (Gladys 5.1.0 or later).
- Presence of the devices you choose, with a departure delay.
- The Speedport as a device: Internet connected, DSL synchronised, DSL or
  Internet rates, time online, connected devices, firmware version.
- Wi-Fi and guest Wi-Fi switches, and a reboot, both off by default.
- Scene triggers: a followed device arrived or left, Internet down and
  restored; scene actions: guest Wi-Fi on and off, reboot.
- Two widgets: the Speedport, and the devices at home.
- "Test the connection" action, and documentation in English, French, German
  and Spanish.

[Unreleased]: https://github.com/guim31/gladys-speedport/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-speedport/releases/tag/v1.0.0
