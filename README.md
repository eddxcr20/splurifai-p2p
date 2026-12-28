# Splurifai P2P

La extensión de archivos de la red de Splurifai: pide y entrega archivos de música entre dispositivos, los tuyos y los de tus amigos. Es un producto aparte de la app, que viene sin extensiones y nunca almacena, indexa ni transmite audio por su cuenta.

- **Splurifai 0.9.0** · [código](splurifai/) · [archivo](repository/splurifai-0.9.0.splurifai) · firmante `9b631e404fc58a75a4ec08e7663c7dd0bb575f70f530a34a89b5e066ab620a97`
  Pide y entrega archivos de música entre dispositivos de la red de Splurifai: los tuyos, los de tus amigos y los de la peda en la que estás, que solo reciben las canciones de la fila de la peda. Sirve las carpetas de música que diste a tu extensión de archivos locales, sin salir de la red de Splurifai ni contactar ningún sitio, y cada oferta lleva el hash del archivo y el dispositivo que la da.

## Qué hace

- Sirve las carpetas de música que diste a tu extensión de archivos locales; sin ella no hay nada que servir.
- Pide a tus dispositivos y a tus amigos los archivos de una canción, para escucharla o descargarla.
- No contacta ningún sitio: todo va por la conexión entre dispositivos de la app, y cada oferta lleva el hash del archivo y el dispositivo que la da.

## Instalar

1. Descarga el archivo `.splurifai` de la [última versión](../../releases/latest).
2. En Splurifai, abre Biblioteca → Ajustes → Extensiones → «Instalar desde archivo» y elige el archivo.
3. Antes de instalar, la app muestra la huella de su firmante y la dirección de este código. Solo instala extensiones de usuarios en los que confíes y revisa que el código no sea malicioso.

Para recibir las versiones nuevas sin descargarlas a mano, en Extensiones usa «Agregar repositorio» con esta dirección:

```
https://raw.githubusercontent.com/eddxcr20/splurifai-p2p/main/repository/index.json
```

Una versión nueva solo se instala si viene firmada con la misma llave, y la app la muestra antes de instalarla.

## Verificar un archivo

Cada archivo lleva la llave pública de su firmante y una firma Ed25519 sobre su contenido exacto: el manifiesto y el código. Con Node.js 18 o más nuevo, sin instalar nada:

```sh
node tools/verify.mjs repository/<archivo>.splurifai splurifai
```

## Si una llave se compromete

El firmante publica en `repository/index.json` una declaración de revocación firmada con esa misma llave. La app la aplica al leer el repositorio y la pasa a tus otros dispositivos y a tus amigos: lo firmado con esa llave deja de usarse al instante, aunque ya esté instalado.

## Licencia

GNU General Public License v3.0: ver [`LICENSE`](LICENSE).
