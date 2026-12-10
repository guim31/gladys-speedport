# Telekom Speedport

Siga su router **Speedport** de Deutsche Telekom en Gladys Assistant: quién está en casa, el estado
de Internet y de la línea DSL, las velocidades, el Wi-Fi y el Wi-Fi de invitados y, si usted lo
permite, el control del Wi-Fi y un reinicio. Todo se queda en su red local: la integración lee la
interfaz web del router, como su navegador, sin ninguna nube.

Desarrollada sin el hardware: sus comentarios son bienvenidos, en
[las issues del proyecto](https://github.com/guim31/gladys-speedport/issues). Esta integración no
está afiliada a Deutsche Telekom.

## Presentación

- **Presencia**: cada dispositivo que elija (un teléfono, un portátil, un NAS por cable) se
  convierte en un sensor de presencia, presente mientras el Speedport lo ve conectado, por Wi-Fi o
  por cable.
- **Línea**: Internet conectado, línea DSL sincronizada, las velocidades de sincronización de la
  línea (o las de Internet en un acceso de fibra o híbrido), el tiempo de conexión.
- **Wi-Fi**: el Wi-Fi y el Wi-Fi de invitados como dos interruptores, **control desactivado por
  defecto**.
- **Reinicio, desactivado por defecto**: desde una escena o desde el widget.
- **Escenas**: un dispositivo seguido llega o se va, Internet cortado y restablecido; Wi-Fi de
  invitados activado y desactivado.
- **Widgets**: el Speedport y los dispositivos en casa.

## Requisitos

- Un Speedport con la interfaz web cifrada de la generación Smart: **Speedport Smart 3**,
  **Smart 4** y sus variantes (Smart 4 Plus, Smart 4 Typ A…). Los antiguos Speedport W 724V, W 921V
  y el Speedport Pro (otro firmware) no son compatibles.
- La **contraseña del dispositivo** («Gerätepasswort») de la interfaz web, impresa en la etiqueta
  del router si no la ha cambiado. Sin ella, solo se leen Internet, la línea y el Wi-Fi.
- Gladys Assistant 5.1 o posterior, en la misma red local que el Speedport.

## Configuración

- **Dirección del Speedport**: `speedport.ip` (por defecto) o la dirección IP del router, a menudo
  `192.168.2.1`, con `:puerto` si hace falta. También sirve la dirección copiada del navegador. Si
  Gladys no resuelve `speedport.ip` (Docker con otro DNS), introduzca la dirección IP.
- **Contraseña del dispositivo**: la de la interfaz web. Necesaria para la presencia y los comandos.
- **Intervalo de actualización**: de 30 segundos a 5 minutos (1 minuto por defecto).
- **Retardo de salida (minutos)**: un dispositivo que ya no se ve solo cuenta como ausente tras este
  retardo (5 minutos por defecto, de 0 a 60).
- **Permitir el control del Wi-Fi**: desactivado por defecto. Activado, los interruptores Wi-Fi y
  Wi-Fi de invitados, las acciones de escena y el botón del widget pueden encender y apagar las
  redes. Apagar el Wi-Fi desconecta todos los dispositivos inalámbricos, Gladys también si usa el
  Wi-Fi.
- **Permitir el reinicio**: desactivado por defecto. Activado, la acción de escena y el botón del
  widget pueden reiniciar el Speedport.
- **Idioma de los nombres**: idioma de los nombres de dispositivos y funciones (francés por
  defecto), fijado cuando se añade un dispositivo a Gladys.

## Dispositivos

Abra la pestaña **Descubrir** de la integración: primero aparece el Speedport, luego los
dispositivos que conoce, los seguidos primero, luego los que tienen nombre, luego los vistos más
recientemente (250 como máximo).

### El Speedport

Con el nombre de su modelo («Speedport Smart 4»), con las funciones que expone el router:

| Función                   | Significado                                                 |
| ------------------------- | ----------------------------------------------------------- |
| Internet conectado        | 1 mientras el router está en línea                          |
| Línea DSL sincronizada    | 1 mientras la línea DSL está sincronizada                   |
| Sincronización DSL bajada | velocidad de sincronización de la línea, bajada, en Mbit/s  |
| Sincronización DSL subida | velocidad de sincronización de la línea, subida, en Mbit/s  |
| Velocidad de descarga     | velocidad del acceso a Internet (fibra, híbrido), en Mbit/s |
| Velocidad de subida       | velocidad de subida del acceso a Internet, en Mbit/s        |
| Conectado desde hace      | horas desde el inicio de la conexión a Internet             |
| Dispositivos conectados   | dispositivos conectados al router (requiere la contraseña)  |
| Versión del firmware      | la versión de software del router                           |
| Wi-Fi                     | interruptor del Wi-Fi (requiere contraseña y permiso)       |
| Wi-Fi de invitados        | interruptor del Wi-Fi de invitados (igual)                  |

Un interruptor accionado sin permiso se rechaza en rojo y vuelve al estado del router.

### Dispositivos de la red (presencia)

Cada dispositivo añadido recibe una función, **Presencia**: 1 mientras el Speedport lo ve
conectado, 0 cuando no se ha visto durante el retardo de salida. Un teléfono en reposo deja el
Wi-Fi unos minutos: mantenga un retardo de unos minutos. Cuando el router no se puede leer, las
presencias no cambian.

## Widgets

- **Speedport**: velocidades de bajada y subida, dispositivos conectados, estado de Internet y de
  la línea DSL, redes Wi-Fi, tiempo en línea y firmware, un botón de Wi-Fi de invitados cuando el
  control del Wi-Fi está permitido, y un botón **Reiniciar** con confirmación cuando el reinicio
  está permitido. Ajustes: Mostrar las velocidades de la línea, Mostrar los dispositivos conectados,
  Mostrar línea DSL, tiempo y firmware, Mostrar las redes Wi-Fi, Mostrar el botón Wi-Fi invitados,
  Mostrar el botón Reiniciar.
- **Dispositivos en casa**: los dispositivos seguidos con el nombre que usted les dio en Gladys,
  los presentes primero, y desde cuándo se fue un ausente. Ajuste: todos los dispositivos seguidos
  o solo los presentes.

## Disparadores de escena

- **Ha llegado un dispositivo seguido**: uno de los dispositivos añadidos a Gladys vuelve a estar
  conectado. Variables: dispositivo, nombre del dispositivo, dirección MAC, dirección IP.
- **Se ha ido un dispositivo seguido**: uno de los dispositivos añadidos a Gladys no se ha visto
  durante el retardo de salida. Mismas variables.
- **Internet cortado**: el Speedport pasa a fuera de línea.
- **Internet restablecido**: el Speedport vuelve a estar en línea. Variable: duración del corte
  (minutos).

No se dispara ningún evento en la primera lectura tras un arranque, solo en un cambio.

## Acciones de escena

- **Activar el Wi-Fi de invitados** y **Desactivar el Wi-Fi de invitados**: requieren la contraseña
  del dispositivo y «Permitir el control del Wi-Fi»; si no, la escena muestra el rechazo en rojo.
- **Reiniciar el Speedport**: reinicia el router; Internet, teléfono y red se cortan unos minutos.
  Requiere «Permitir el reinicio».

## Acciones de configuración

- **Probar la conexión**: vuelve a leer el Speedport (e inicia sesión con la contraseña), y muestra
  el modelo, el firmware, Internet, la línea DSL, el número de dispositivos y los comandos
  permitidos. Un fallo se muestra en rojo con su motivo.

## Ejemplos de escenas

- «Cuando **Se ha ido un dispositivo seguido** y no hay nadie presente, apagar las luces.»
- «Cuando **Internet cortado**, encender una lámpara en rojo; cuando **Internet restablecido**,
  enviarme la duración del corte.»
- «Cada noche a las 23:00, **Desactivar el Wi-Fi de invitados**» (con «Permitir el control del
  Wi-Fi»).

## Uso de la red

En cada lectura, la integración lee `Status.json`, público en el router. Con la contraseña, abre
después una sesión corta, lee la lista de dispositivos y cierra la sesión enseguida: el Speedport
solo acepta una sesión web, y la interfaz web queda libre para usted. La contraseña nunca viaja: el
router envía un desafío, la integración responde con un hash SHA-256, y los archivos van cifrados
(AES-CCM) con la clave de la sesión. Nada sale a Internet.

## Solución de problemas

- **El Speedport no responde en esta dirección**: compruebe la dirección; pruebe la dirección IP en
  lugar de `speedport.ip`.
- **No hay interfaz web de Speedport en esta dirección**: otro dispositivo responde ahí, o el modelo
  no es un Speedport de la generación Smart.
- **Contraseña del dispositivo rechazada**: compruébela en la etiqueta o en la interfaz web. Tras un
  rechazo, la integración espera una hora antes de volver a intentarlo, para no bloquear el router;
  guardar la configuración o «Probar la conexión» lo intenta enseguida.
- **Demasiados inicios de sesión fallidos**: el Speedport bloquea cualquier inicio de sesión un
  tiempo; espere y vuelva a probar.
- **La interfaz web está abierta en otro lugar**: cierre la sesión de la interfaz web en su
  navegador (el router acepta una sesión); la integración lo vuelve a intentar en cinco minutos.

`LOG_LEVEL=debug` muestra cada lectura en los registros de la integración; nunca la contraseña.

## Límites

- Desarrollada y probada sin el hardware. El cifrado y el inicio de sesión se comprueban byte a byte con capturas reales de un Speedport Smart 3; la lista de dispositivos, los comandos Wi-Fi, el reinicio y el bloqueo siguen las bibliotecas citadas en el README, y se prueban contra una simulación del router: por confirmar en un router real.
- El Speedport Pro, la serie Speedport W y los routers Telekom de otras marcas no son compatibles.
- La presencia sigue la lista de dispositivos del router: un dispositivo detrás de un repetidor de
  otra marca puede no aparecer, y un teléfono con dirección MAC aleatoria por red aparece con esa
  dirección.
- La integración no cambia los nombres ni las claves del Wi-Fi, ni lee el teléfono.
