# Seguridad

## Cómo avisar de un fallo

Si encuentras un problema de seguridad, **no abras un issue público**. Usa el botón **Report a vulnerability** en la pestaña *Security* de este repositorio (aviso privado). Incluye qué pasa, cómo reproducirlo y qué versión usas.

Se revisan los avisos de la última versión publicada.

## Modelo de seguridad

Ditaen Studio es una aplicación local: abre un servidor en `127.0.0.1` y una ventana que lo muestra.

- **Sin exposición de red.** El servidor solo escucha en la interfaz local.
- **Solo la propia aplicación.** Se rechazan las peticiones con `Host` distinto de `127.0.0.1`/`localhost` (protege contra DNS rebinding) y las que traen un `Origin` o `Sec-Fetch-Site` ajeno (protege contra CSRF desde páginas web).
- **Rutas acotadas.** Todo acceso a archivos se resuelve dentro de la carpeta del proyecto; los nombres de proyecto y de archivo se validan.
- **Contenido no confiable.** Los archivos subidos se sirven con una política que impide ejecutar código (`sandbox`), y los textos del proyecto se insertan siempre como texto, nunca como HTML.
- **Procesos externos.** ffmpeg y el navegador se lanzan con argumentos en lista, sin pasar por una consola (no hay inyección de comandos).
- **Ventana aislada.** Sin integración con Node, con aislamiento de contexto y sandbox; no navega a otros orígenes ni abre ventanas externas; todos los permisos del navegador (cámara, micrófono, ubicación…) están denegados.
- **Sin datos hacia fuera.** No hay telemetría, cuentas ni claves.

## Fuera de alcance

- Un programa malicioso que ya se ejecuta en la misma computadora con tu usuario.
- El aviso de SmartScreen por instalador sin firma digital.
