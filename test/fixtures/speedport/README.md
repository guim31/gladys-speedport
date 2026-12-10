# Speedport fixtures

- `captures-smart3.json`: real encrypted bodies of a login on a Speedport Smart 3
  (the `getChallenge` request, the challenge answer, the login request and the
  login answer), from the tests of
  [hacki11/ioBroker.speedport](https://github.com/hacki11/ioBroker.speedport)
  (MIT). They prove the AES-CCM framing of `src/speedport/codec.js` byte for
  byte.
- `status-smart3.json`: the status fields a real Speedport Smart 3 sends at the
  head of its files (decrypted from the same captures), anonymized.
- `devicelist-smart3-single.json`, `devicelist-smart3-lists.json`: two real
  `DeviceList.json` of a Smart 3 (one list `addmdevice`, or one list per link),
  from the same tests, anonymized: MAC addresses in `00-00-5E-00-53-xx`, IPv4
  in `192.0.2.x`, IPv6 in `2001:db8::/32`. One MAC address of the capture is
  malformed (five digits): kept, the integration must skip it.
- `status-smart4.json`: a `Status.json` of a Speedport Smart 4, reconstructed
  from the fields read by
  [Andre0512/speedport-api](https://github.com/Andre0512/speedport-api) and
  [aarikmudgal/ha-speedport-smart](https://github.com/aarikmudgal/ha-speedport-smart)
  (rates in bit/s, as in their tests); the serial number and the names are
  invented.
