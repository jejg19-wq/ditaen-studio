# Ditaen Studio

Editor de video para reels y videos cortos que funciona en tu propia computadora. Línea de tiempo por capas, textos animados, música, efectos de sonido y exportación a MP4. Está pensado para editar a cuatro manos: tú con el ratón y Claude escribiendo en el mismo proyecto.

![Ditaen Studio](sitio/captura.png)

## Descargar (Windows)

Página de descarga: **https://ditaen-studio.jejg19.workers.dev**

También puedes bajar el instalador desde la [última versión publicada](../../releases/latest). Ábrelo y sigue los pasos. Queda en el menú Inicio y en el escritorio como una aplicación más.

- Windows puede mostrar el aviso "Windows protegió su PC" porque el instalador todavía no tiene firma digital. Pulsa **Más información → Ejecutar de todas formas**.
- Necesita [ffmpeg](https://ffmpeg.org) instalado (`winget install Gyan.FFmpeg`) y Google Chrome o Microsoft Edge. Si falta algo, la aplicación lo avisa al abrir.
- Tus proyectos se guardan en la carpeta `Ditaen Studio` dentro de tu carpeta de usuario.

## Qué hace

- Biblioteca de videos, música, efectos, fotos y logos (arrastrar y soltar). Los videos de iPhone (HEVC) se convierten solos.
- Línea de tiempo con capas de imagen y de sonido: mover, recortar, cortar, duplicar, deshacer.
- Textos con seis estilos, animados por palabra o por letra; formas y fondos.
- Diez animaciones de entrada y salida, zoom de cámara, filtros de color, velocidad y volumen.
- Formatos 9:16, 16:9, 1:1 y 4:5.
- Exportación a MP4 (H.264 + AAC) idéntica a la vista previa, con el sonido nivelado a −14 LUFS.
- Pestaña **Pedidos**: notas con minuto y segundo para que Claude las resuelva.

## Seguridad

- El programa solo escucha en `127.0.0.1`: no es accesible desde la red ni desde internet.
- Rechaza cualquier petición que no venga de la propia aplicación (comprobación de `Host`, `Origin` y `Sec-Fetch-Site`), así ninguna página web puede darle órdenes.
- Política de contenido estricta (CSP): la interfaz solo carga su propio código; los archivos subidos nunca pueden ejecutar código.
- La ventana de la aplicación no tiene acceso a Node, está aislada (sandbox) y no puede navegar a sitios externos.
- No envía datos a ningún servidor. No hay cuentas, claves ni telemetría.

Para avisar de un fallo de seguridad, lee [SECURITY.md](SECURITY.md).

## Para desarrollar

```
npm install
npm start          # editor en http://localhost:4747
npm run app        # como aplicación de escritorio
npm run instalador # crea dist/Ditaen-Studio-Instalador.exe
```

El editor en sí no usa dependencias de npm; Electron solo se usa para empaquetar la aplicación. La estructura del código y el formato de `proyecto.json` están descritos en [CLAUDE.md](CLAUDE.md).

## Derechos

© Ditaen. Todos los derechos reservados. El código es visible con fines de transparencia; no se concede licencia de uso, copia ni redistribución sin permiso por escrito.
