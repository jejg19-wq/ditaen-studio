# Ditaen Studio — editor de video para el usuario y Claude

Editor de video local: el video se dibuja en HTML y se exporta con Chrome + ffmpeg. El usuario lo maneja con el ratón; Claude edita el mismo proyecto escribiendo en `proyecto.json`. Los estilos de edición ("skills": texto detrás de la cabeza, collage, captions…) se crean aquí, no se compran.

Hablar siempre en español con el usuario. La interfaz y los nombres del código están en español.

## Cómo se abre
- `node servidor.js` → http://localhost:4747 (o doble clic en `Abrir Ditaen Studio.bat`; en Claude, `preview_start` con `ditaen-studio`).
- El editor no usa dependencias de npm (Electron y electron-builder solo empaquetan). Necesita Node 22+, ffmpeg/ffprobe en el PATH y Chrome o Edge.
- Aplicación de Windows: `npm run app` (prueba) y `npm run instalador` (crea `dist/Ditaen-Studio-Instalador.exe`). La app instalada guarda los proyectos en la carpeta `Ditaen Studio/proyectos` dentro de la carpeta personal del usuario y escribe su puerto en `Ditaen Studio/.puerto` (normalmente 4748). Desde el código fuente los proyectos están en `./proyectos` y el puerto es 4747.
- Si cambias `servidor.js` o `lib/`, hay que reiniciar el servidor. Los archivos de `app/` solo piden recargar la página.

## Publicación
- Código: repositorio público en GitHub. Nunca subir `proyectos/`, `dist/`, claves ni datos personales (ver `.gitignore`). Los commits usan el correo "noreply" de GitHub.
- Instalador: se adjunta a un Release de GitHub con el nombre fijo `Ditaen-Studio-Instalador.exe`.
- Página de descarga: carpeta `sitio/`, publicada en Cloudflare (Workers con archivos estáticos). Su botón apunta a `releases/latest/download/Ditaen-Studio-Instalador.exe`.
- Versión nueva: subir `version` en `package.json`, `npm run instalador`, crear el Release con el .exe.

## Reglas de seguridad (no romper)
- El servidor escucha solo en 127.0.0.1 y valida `Host`, `Origin` y `Sec-Fetch-Site` en `manejar()`.
- Todo acceso a archivos pasa por `dirProyecto()` y `dentroDe()`.
- CSP estricta: nada de scripts en línea ni de recursos externos en `app/`. Los archivos de proyecto se sirven con CSP `sandbox`.
- En la interfaz, los datos del proyecto se insertan con `textContent`, nunca con `innerHTML`.
- ffmpeg/Chrome se lanzan con lista de argumentos (`spawn`/`execFile`), nunca con una consola.
- La ventana de Electron: `contextIsolation`, `sandbox`, sin `nodeIntegration`, sin navegación externa.

## Piezas
- `servidor.js` — API y archivos. Rutas: `/api/proyectos`, `/api/proyecto?p=`, `/api/medios`, `/api/subir`, `/api/onda`, `/api/miniatura`, `/api/exportar`, `/api/eventos` (avisa a la página cuando cambia `proyecto.json`).
- `lib/exportar.js` — abre Chrome sin ventana en `app/render.html`, captura cuadro a cuadro, ffmpeg une y mezcla el audio (nivelado a −14 LUFS si `normalizar`).
- `app/motor.js` — dibuja el proyecto en el instante `t`. Lo comparten la vista previa y la exportación: todo efecto nuevo va aquí y debe depender solo de `t` (nada de animaciones CSS con reloj propio).
- `app/editor.js`, `index.html`, `estilos.css` — la interfaz (monitor, biblioteca, inspector, línea de tiempo).
- `escritorio/principal.js` — la aplicación de Windows (Electron): arranca el servidor y abre la ventana.
- `demo/` — proyecto de demostración que se copia la primera vez. `sitio/` — página de descarga.
- `fuentes/` — cualquier .ttf/.otf/.woff2 que se ponga aquí aparece en la lista de letras.
- `proyectos/<nombre>/` — `proyecto.json`, `media/` (archivos), `exportados/` (MP4 finales), `.cache/`.

## Editar un proyecto desde Claude
Edita `proyectos/<nombre>/proyecto.json` y la página abierta se actualiza sola ("Actualizado por Claude"). Los archivos nuevos se copian a `media/`.

- Proyecto: `ancho`, `alto`, `fps`, `fondo`, `normalizar`, `pistas[]`, `clips[]`, `pedidos[]`.
- Pista: `{ id, tipo: "visual"|"audio", nombre, oculta, silenciada, bloqueada }`. La primera de la lista queda encima.
- Clip (todos): `id`, `pista`, `tipo`, `inicio` y `duracion` en segundos.
  - Visuales (`video`, `imagen`, `texto`, `forma`): `x`, `y` (0–1, centro del elemento), `escala`, `rot`, `opacidad`, `mezcla`, `entrada`/`salida` `{ tipo, dur }` (ninguno, fundido, subir, bajar, izquierda, derecha, zoom, pop, desenfoque, barrido), `zoom { de, a }` (movimiento de cámara), `filtro { brillo, contraste, saturacion, desenfoque }`.
  - `video`: `archivo`, `desde` (segundo del archivo donde empieza), `durOriginal`, `volumen`, `silenciar`, `velocidad`, `ajuste` (cubrir, contener, original).
  - `imagen`: `archivo`, `ajuste`.
  - `texto`: `texto`, `fuente`, `tam` (px del lienzo), `peso`, `color`, `cursiva`, `mayusculas`, `alinear`, `espaciado`, `interlineado`, `anchoMax`, `sombra`, `contorno`, `colorContorno`, `fondo`, `colorFondo`, `animarPor` (bloque, palabra, letra), `entrada.paso` (retraso entre palabras/letras).
  - `forma`: `forma` (rect, circulo), `ancho`, `alto` (0–1 del lienzo), `color`, `radio`, `borde`, `colorBorde`.
  - `audio`: `archivo`, `desde`, `durOriginal`, `volumen`, `fundidoEntrada`, `fundidoSalida`.
- `pedidos[]`: notas que el usuario deja en la pestaña Pedidos `{ id, t, texto, hecho }`. Cuando diga "revisa mis pedidos": leerlos, hacerlos y marcar `hecho: true`.

## Exportar desde Claude
`curl -X POST "http://127.0.0.1:<puerto>/api/exportar?p=<nombre>"` y luego consultar `/api/exportar/estado`. Tarda unas 3 veces la duración del video.

## Pendiente (ideas acordadas, aún sin hacer)
- Subtítulos automáticos por palabra con faster-whisper (ya está instalado en Python).
- Texto detrás de la persona (recorte de la persona con IA).
- Plantillas de estilo propias ("skills") y banco de efectos de sonido.
