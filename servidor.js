// Ditaen Studio — servidor local del editor de video.
// Sin dependencias: solo Node, ffmpeg y Chrome (o Edge) instalados.
const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { spawn, execFile } = require('child_process');
const exportar = require('./lib/exportar');

const RAIZ = __dirname;                                   // código y archivos de la interfaz
const DATOS = process.env.DITAEN_DATOS || RAIZ;           // dónde viven los proyectos del usuario
const DEMO = process.env.DITAEN_DEMO || path.join(RAIZ, 'demo');
let PUERTO = Number(process.env.PORT) || 4747;
const DIR_PROY = path.join(DATOS, 'proyectos');
const DIR_FUENTES = path.join(DATOS, 'fuentes');

// Cabeceras de seguridad para todo lo que sirve el programa.
const CSP_APP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const CSP_ARCHIVO = "default-src 'none'; style-src 'unsafe-inline'; sandbox"; // un archivo subido nunca puede ejecutar código
const SEGURIDAD = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin', 'X-Frame-Options': 'DENY' };

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.mov': 'video/quicktime', '.m4v': 'video/mp4', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4',
  '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.flac': 'audio/flac', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.woff': 'font/woff', '.woff2': 'font/woff2',
};
const EXT_VIDEO = ['.mp4', '.mov', '.webm', '.mkv', '.m4v', '.avi'];
const EXT_AUDIO = ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac'];
const EXT_IMAGEN = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'];
const CODECS_OK = ['h264', 'vp8', 'vp9', 'av1'];

const tipoDe = (archivo) => {
  const e = path.extname(archivo).toLowerCase();
  if (EXT_VIDEO.includes(e)) return 'video';
  if (EXT_AUDIO.includes(e)) return 'audio';
  if (EXT_IMAGEN.includes(e)) return 'imagen';
  return null;
};

// ---------- rutas seguras ----------
function dirProyecto(p) {
  if (!p || !/^[\wáéíóúñÁÉÍÓÚÑ\- ]{1,60}$/.test(p)) throw Object.assign(new Error('Nombre de proyecto no válido'), { codigo: 400 });
  return path.join(DIR_PROY, p);
}
function dentroDe(base, rel) {
  const abs = path.resolve(base, rel);
  if (abs !== path.resolve(base) && !abs.startsWith(path.resolve(base) + path.sep)) throw Object.assign(new Error('Ruta no permitida'), { codigo: 403 });
  return abs;
}
const nombreLimpio = (n) => path.basename(String(n)).replace(/[^\wáéíóúñÁÉÍÓÚÑ\-. ()]/g, '_').replace(/^\.+/, '').slice(0, 120) || 'archivo';

function proyectoNuevo(nombre) {
  return {
    version: 1, nombre, ancho: 1080, alto: 1920, fps: 30, fondo: '#000000', normalizar: true,
    pistas: [
      { id: 'V3', tipo: 'visual', nombre: 'Textos' },
      { id: 'V2', tipo: 'visual', nombre: 'Elementos' },
      { id: 'V1', tipo: 'visual', nombre: 'Video' },
      { id: 'A1', tipo: 'audio', nombre: 'Música' },
      { id: 'A2', tipo: 'audio', nombre: 'Efectos' },
    ],
    clips: [], pedidos: [],
  };
}

// ---------- ffmpeg / ffprobe ----------
function ejecutar(cmd, args, opciones = {}) {
  return new Promise((resolver, rechazar) => {
    execFile(cmd, args, { maxBuffer: 256 * 1024 * 1024, windowsHide: true, ...opciones }, (err, stdout, stderr) => {
      if (err) { err.stderr = String(stderr || ''); rechazar(err); } else resolver(stdout);
    });
  });
}

const cacheInfo = new Map(); // ruta|mtime|tam -> info
async function infoMedio(abs) {
  const st = await fsp.stat(abs);
  const clave = `${abs}|${st.mtimeMs}|${st.size}`;
  if (cacheInfo.has(clave)) return cacheInfo.get(clave);
  const tipo = tipoDe(abs);
  const info = { archivo: path.basename(abs), tipo, tam: st.size, duracion: 0, ancho: 0, alto: 0, tieneAudio: false, codec: '' };
  try {
    const salida = await ejecutar('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', abs]);
    const j = JSON.parse(salida);
    const v = (j.streams || []).find((s) => s.codec_type === 'video');
    const a = (j.streams || []).find((s) => s.codec_type === 'audio');
    info.duracion = Number(j.format?.duration) || 0;
    if (v) {
      info.ancho = v.width; info.alto = v.height; info.codec = v.codec_name;
      const rot = Number(v.side_data_list?.find((d) => d.rotation !== undefined)?.rotation || v.tags?.rotate || 0);
      if (Math.abs(rot) === 90 || Math.abs(rot) === 270) [info.ancho, info.alto] = [info.alto, info.ancho];
    }
    info.tieneAudio = !!a;
    if (tipo === 'imagen') info.duracion = 0;
  } catch { /* archivo ilegible: se lista igual */ }
  cacheInfo.set(clave, info);
  return info;
}

// Convierte a H.264 los videos que Chrome no reproduce (HEVC de iPhone, .mov, .mkv…).
const convirtiendo = new Map(); // abs -> true
async function convertirSiHaceFalta(p, abs, info) {
  if (info.tipo !== 'video' || convirtiendo.has(abs)) return convirtiendo.has(abs);
  const ext = path.extname(abs).toLowerCase();
  const compatible = CODECS_OK.includes(info.codec) && ['.mp4', '.webm', '.m4v'].includes(ext);
  if (compatible || !info.codec) return false;
  convirtiendo.set(abs, true);
  (async () => {
    const dir = path.dirname(abs);
    const base = path.basename(abs, ext);
    const tmp = path.join(dir, `_conv_${base}.mp4`);
    try {
      await ejecutar('ffmpeg', ['-y', '-v', 'error', '-i', abs, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18',
        '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', tmp]);
      await fsp.mkdir(path.join(dir, '_originales'), { recursive: true });
      await fsp.rename(abs, path.join(dir, '_originales', path.basename(abs)));
      await fsp.rename(tmp, path.join(dir, `${base}.mp4`));
    } catch (e) {
      console.error('No se pudo convertir', abs, e.stderr || e.message);
      await fsp.rm(tmp, { force: true });
    } finally {
      convirtiendo.delete(abs);
      avisar(p, 'medios');
    }
  })();
  return true;
}

async function listarMedios(p) {
  const dir = path.join(dirProyecto(p), 'media');
  await fsp.mkdir(dir, { recursive: true });
  const nombres = (await fsp.readdir(dir, { withFileTypes: true }))
    .filter((d) => d.isFile() && !d.name.startsWith('_') && !d.name.startsWith('.') && tipoDe(d.name)).map((d) => d.name);
  const lista = [];
  for (const n of nombres) {
    const abs = path.join(dir, n);
    const info = { ...(await infoMedio(abs)) };
    info.convirtiendo = await convertirSiHaceFalta(p, abs, info);
    lista.push(info);
  }
  return lista.sort((a, b) => a.archivo.localeCompare(b.archivo));
}

async function miniatura(p, archivo) {
  const base = dirProyecto(p);
  const abs = dentroDe(path.join(base, 'media'), archivo);
  const st = await fsp.stat(abs);
  const cache = path.join(base, '.cache');
  await fsp.mkdir(cache, { recursive: true });
  const destino = path.join(cache, `mini_${nombreLimpio(archivo)}_${Math.round(st.mtimeMs)}.jpg`);
  if (!fs.existsSync(destino)) {
    const info = await infoMedio(abs);
    const en = Math.min(1, (info.duracion || 0) / 2);
    await ejecutar('ffmpeg', ['-y', '-v', 'error', '-ss', String(en), '-i', abs, '-frames:v', '1', '-vf', 'scale=240:-2', destino]);
  }
  return destino;
}

async function onda(p, archivo) {
  const base = dirProyecto(p);
  const abs = dentroDe(path.join(base, 'media'), archivo);
  const st = await fsp.stat(abs);
  const cache = path.join(base, '.cache');
  await fsp.mkdir(cache, { recursive: true });
  const destino = path.join(cache, `onda_${nombreLimpio(archivo)}_${Math.round(st.mtimeMs)}.json`);
  if (fs.existsSync(destino)) return fsp.readFile(destino, 'utf8');
  const POR_SEG = 50, FREC = 8000, paso = FREC / POR_SEG;
  const pcm = await new Promise((resolver, rechazar) => {
    const ff = spawn('ffmpeg', ['-v', 'error', '-i', abs, '-vn', '-ac', '1', '-ar', String(FREC), '-f', 's16le', '-'], { windowsHide: true });
    const trozos = [];
    ff.stdout.on('data', (d) => trozos.push(d));
    ff.on('error', rechazar);
    ff.on('close', () => resolver(Buffer.concat(trozos)));
  });
  const muestras = Math.floor(pcm.length / 2);
  const picos = [];
  let max = 1;
  for (let i = 0; i < muestras; i += paso) {
    let m = 0;
    for (let k = i; k < Math.min(muestras, i + paso); k += 4) { const v = Math.abs(pcm.readInt16LE(k * 2)); if (v > m) m = v; }
    picos.push(m); if (m > max) max = m;
  }
  const json = JSON.stringify({ porSeg: POR_SEG, picos: picos.map((v) => Math.round((v / max) * 100) / 100) });
  await fsp.writeFile(destino, json);
  return json;
}

// ¿Está instalado lo que hace falta para exportar?
async function requisitos() {
  const hay = (cmd) => ejecutar(cmd, ['-version']).then(() => true, () => false);
  let navegador = true;
  try { exportar.buscarNavegador(); } catch { navegador = false; }
  return { ffmpeg: (await hay('ffmpeg')) && (await hay('ffprobe')), navegador };
}

// La primera vez se copia el proyecto de demostración.
async function sembrarDemo() {
  if (fs.existsSync(DIR_PROY)) return;
  await fsp.mkdir(DIR_PROY, { recursive: true });
  const copiar = async (de, a) => {
    await fsp.mkdir(a, { recursive: true });
    for (const d of await fsp.readdir(de, { withFileTypes: true })) {
      if (d.isDirectory()) await copiar(path.join(de, d.name), path.join(a, d.name));
      else await fsp.writeFile(path.join(a, d.name), await fsp.readFile(path.join(de, d.name)));
    }
  };
  if (fs.existsSync(DEMO)) await copiar(DEMO, DIR_PROY).catch((e) => console.error('No se pudo copiar el demo:', e.message));
}

// ---------- eventos en vivo (para ver los cambios que hace Claude en el archivo) ----------
const clientes = new Map(); // p -> Set(res)
const vigilantes = new Map(); // p -> watcher
const ultimoEscrito = new Map(); // p -> contenido que escribió la interfaz
const temporizadores = new Map();

function avisar(p, evento) {
  for (const res of clientes.get(p) || []) res.write(`event: ${evento}\ndata: 1\n\n`);
}
function vigilar(p) {
  if (vigilantes.has(p)) return;
  const dir = dirProyecto(p);
  try {
    const w = fs.watch(dir, { recursive: true }, (_ev, archivo) => {
      if (!archivo) return;
      const f = String(archivo).replace(/\\/g, '/');
      let evento = null;
      if (f === 'proyecto.json') evento = 'proyecto';
      else if (f.startsWith('media/') && !f.includes('/_')) evento = 'medios';
      if (!evento) return;
      clearTimeout(temporizadores.get(p + evento));
      temporizadores.set(p + evento, setTimeout(async () => {
        if (evento === 'proyecto') {
          try {
            const contenido = await fsp.readFile(path.join(dir, 'proyecto.json'), 'utf8');
            if (contenido === ultimoEscrito.get(p)) return;
            JSON.parse(contenido); // si está a medio escribir, no avisar
          } catch { return; }
        }
        avisar(p, evento);
      }, 200));
    });
    vigilantes.set(p, w);
  } catch (e) { console.error('No se pudo vigilar', dir, e.message); }
}

// ---------- utilidades HTTP ----------
function json(res, datos, codigo = 200) {
  const cuerpo = typeof datos === 'string' ? datos : JSON.stringify(datos);
  res.writeHead(codigo, { ...SEGURIDAD, 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
  res.end(cuerpo);
}
function leerCuerpo(req, limite = 20 * 1024 * 1024) {
  return new Promise((resolver, rechazar) => {
    const trozos = []; let total = 0;
    req.on('data', (d) => { total += d.length; if (total > limite) { rechazar(Object.assign(new Error('Demasiado grande'), { codigo: 413 })); req.destroy(); } else trozos.push(d); });
    req.on('end', () => resolver(Buffer.concat(trozos).toString('utf8')));
    req.on('error', rechazar);
  });
}
async function servirArchivo(req, res, abs, cache = 'no-cache', csp = CSP_APP) {
  const extra = { ...SEGURIDAD, 'Content-Security-Policy': csp };
  let st;
  try { st = await fsp.stat(abs); } catch { res.writeHead(404); return res.end('No existe'); }
  if (!st.isFile()) { res.writeHead(404); return res.end('No existe'); }
  const tipo = MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream';
  const rango = req.headers.range && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
  if (rango) {
    let ini = rango[1] === '' ? Math.max(0, st.size - Number(rango[2])) : Number(rango[1]);
    let fin = rango[1] !== '' && rango[2] !== '' ? Math.min(Number(rango[2]), st.size - 1) : st.size - 1;
    if (ini > fin || ini >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
    res.writeHead(206, { ...extra, 'Content-Type': tipo, 'Content-Range': `bytes ${ini}-${fin}/${st.size}`, 'Content-Length': fin - ini + 1, 'Accept-Ranges': 'bytes', 'Cache-Control': cache });
    return fs.createReadStream(abs, { start: ini, end: fin }).pipe(res);
  }
  res.writeHead(200, { ...extra, 'Content-Type': tipo, 'Content-Length': st.size, 'Accept-Ranges': 'bytes', 'Cache-Control': cache });
  fs.createReadStream(abs).pipe(res);
}

// ---------- rutas ----------
async function manejar(req, res) {
  // Solo se atiende a esta misma computadora y a la propia aplicación:
  // ninguna página web abierta en el navegador puede dar órdenes al editor.
  const anfitrion = String(req.headers.host || '').toLowerCase();
  if (anfitrion !== `127.0.0.1:${PUERTO}` && anfitrion !== `localhost:${PUERTO}`) { res.writeHead(403); return res.end('Acceso no permitido'); }
  const url = new URL(req.url, `http://${anfitrion}`);
  const ruta = decodeURIComponent(url.pathname);
  const p = url.searchParams.get('p');
  const M = req.method;
  if (!['GET', 'HEAD', 'POST', 'PUT'].includes(M)) { res.writeHead(405); return res.end(); }
  const origen = req.headers.origin, sitio = req.headers['sec-fetch-site'];
  const ajeno = (origen && origen !== `http://${anfitrion}`) || (sitio && sitio !== 'same-origin' && sitio !== 'none');
  if (ajeno && (M !== 'GET' || !ruta.startsWith('/app'))) { res.writeHead(403); return res.end('Acceso no permitido'); }

  if (ruta === '/') { res.writeHead(302, { Location: '/app/' }); return res.end(); }
  if (ruta === '/app/' || ruta === '/app') return servirArchivo(req, res, path.join(RAIZ, 'app', 'index.html'));
  if (ruta.startsWith('/app/')) return servirArchivo(req, res, dentroDe(path.join(RAIZ, 'app'), ruta.slice(5)));
  if (ruta.startsWith('/fuentes/')) return servirArchivo(req, res, dentroDe(DIR_FUENTES, ruta.slice(9)), 'max-age=3600', CSP_ARCHIVO);

  // /m/<proyecto>/<media|exportados>/<archivo>
  const m = /^\/m\/([^/]+)\/(media|exportados)\/(.+)$/.exec(ruta);
  if (m) return servirArchivo(req, res, dentroDe(path.join(dirProyecto(m[1]), m[2]), m[3]), 'no-cache', CSP_ARCHIVO);

  if (ruta === '/api/proyectos' && M === 'GET') {
    await fsp.mkdir(DIR_PROY, { recursive: true });
    const dirs = (await fsp.readdir(DIR_PROY, { withFileTypes: true })).filter((d) => d.isDirectory() && fs.existsSync(path.join(DIR_PROY, d.name, 'proyecto.json')));
    return json(res, dirs.map((d) => d.name));
  }
  if (ruta === '/api/proyectos' && M === 'POST') {
    const { nombre } = JSON.parse(await leerCuerpo(req));
    const limpio = String(nombre || '').trim().replace(/[^\wáéíóúñÁÉÍÓÚÑ\- ]/g, '').slice(0, 60);
    const dir = dirProyecto(limpio);
    if (fs.existsSync(path.join(dir, 'proyecto.json'))) return json(res, { error: 'Ya existe un proyecto con ese nombre' }, 409);
    await fsp.mkdir(path.join(dir, 'media'), { recursive: true });
    await fsp.writeFile(path.join(dir, 'proyecto.json'), JSON.stringify(proyectoNuevo(limpio), null, 2));
    return json(res, { carpeta: limpio });
  }
  if (ruta === '/api/proyecto' && M === 'GET') return json(res, await fsp.readFile(path.join(dirProyecto(p), 'proyecto.json'), 'utf8'));
  if (ruta === '/api/proyecto' && M === 'PUT') {
    const cuerpo = await leerCuerpo(req);
    const contenido = JSON.stringify(JSON.parse(cuerpo), null, 2);
    ultimoEscrito.set(p, contenido);
    await fsp.writeFile(path.join(dirProyecto(p), 'proyecto.json'), contenido);
    return json(res, { ok: true });
  }
  if (ruta === '/api/eventos') {
    dirProyecto(p);
    res.writeHead(200, { ...SEGURIDAD, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write('retry: 2000\n\n');
    if (!clientes.has(p)) clientes.set(p, new Set());
    clientes.get(p).add(res);
    vigilar(p);
    const latido = setInterval(() => res.write(': ok\n\n'), 25000);
    req.on('close', () => { clearInterval(latido); clientes.get(p)?.delete(res); });
    return;
  }
  if (ruta === '/api/medios') return json(res, await listarMedios(p));
  if (ruta === '/api/miniatura') return servirArchivo(req, res, await miniatura(p, url.searchParams.get('archivo')), 'max-age=600', CSP_ARCHIVO);
  if (ruta === '/api/requisitos') return json(res, await requisitos());
  if (ruta === '/api/onda') return json(res, await onda(p, url.searchParams.get('archivo')));
  if (ruta === '/api/subir' && M === 'POST') {
    const dir = path.join(dirProyecto(p), 'media');
    await fsp.mkdir(dir, { recursive: true });
    let nombre = nombreLimpio(url.searchParams.get('nombre'));
    if (!tipoDe(nombre)) return json(res, { error: 'Ese tipo de archivo no se puede usar (solo video, audio o imagen)' }, 415);
    const ext = path.extname(nombre), baseN = path.basename(nombre, ext);
    for (let i = 2; fs.existsSync(path.join(dir, nombre)); i++) nombre = `${baseN} (${i})${ext}`;
    const tmp = path.join(dir, `_subiendo_${Date.now()}${ext}`);
    await new Promise((resolver, rechazar) => {
      const salida = fs.createWriteStream(tmp);
      req.pipe(salida); salida.on('finish', resolver); salida.on('error', rechazar); req.on('error', rechazar);
    });
    await fsp.rename(tmp, path.join(dir, nombre));
    return json(res, { archivo: nombre });
  }
  if (ruta === '/api/borrar-medio' && M === 'POST') {
    const abs = dentroDe(path.join(dirProyecto(p), 'media'), url.searchParams.get('archivo'));
    const papelera = path.join(dirProyecto(p), 'media', '_papelera');
    await fsp.mkdir(papelera, { recursive: true });
    await fsp.rename(abs, path.join(papelera, `${Date.now()}_${path.basename(abs)}`)); // no se borra: va a _papelera
    return json(res, { ok: true });
  }
  if (ruta === '/api/fuentes') {
    await fsp.mkdir(DIR_FUENTES, { recursive: true });
    const archivos = (await fsp.readdir(DIR_FUENTES)).filter((f) => /\.(ttf|otf|woff2?)$/i.test(f));
    return json(res, archivos.map((f) => ({ archivo: f, nombre: path.basename(f, path.extname(f)).replace(/[-_]+/g, ' ') })));
  }
  if (ruta === '/api/exportar' && M === 'POST') {
    const dir = dirProyecto(p);
    const proyecto = JSON.parse(await fsp.readFile(path.join(dir, 'proyecto.json'), 'utf8'));
    return json(res, exportar.iniciar({ p, dir, proyecto, puerto: PUERTO, infoMedio, dentroDe }));
  }
  if (ruta === '/api/exportar/estado') return json(res, exportar.estado());
  if (ruta === '/api/exportar/proyecto') return json(res, exportar.proyectoEnCurso()); // la copia exacta que se está exportando
  if (ruta === '/api/exportar/cancelar' && M === 'POST') { exportar.cancelar(); return json(res, { ok: true }); }
  if (ruta === '/api/abrir-carpeta' && M === 'POST') {
    const cual = url.searchParams.get('cual') === 'media' ? 'media' : 'exportados';
    const dir = path.join(dirProyecto(p), cual);
    await fsp.mkdir(dir, { recursive: true });
    spawn('explorer.exe', [dir], { detached: true, stdio: 'ignore' }).unref();
    return json(res, { ok: true });
  }
  res.writeHead(404); res.end('No existe');
}

// Arranca el servidor. Solo escucha en esta computadora (127.0.0.1), nunca en la red.
function iniciar(opciones = {}) {
  if (opciones.puerto) PUERTO = opciones.puerto;
  const servidor = http.createServer((req, res) => {
    manejar(req, res).catch((e) => {
      const codigo = e.codigo || (e.code === 'ENOENT' ? 404 : 500);
      if (codigo === 500) console.error(e);
      if (!res.headersSent) json(res, { error: codigo === 500 ? 'Error interno del programa' : e.message }, codigo); else res.end();
    });
  });
  return new Promise((resolver, rechazar) => {
    const escuchar = (puerto) => {
      servidor.once('error', (e) => {
        if (e.code === 'EADDRINUSE' && opciones.alterno) { servidor.removeAllListeners('error'); escuchar(0); } else rechazar(e);
      });
      servidor.listen(puerto, '127.0.0.1', async () => {
        PUERTO = servidor.address().port;
        await sembrarDemo();
        resolver(PUERTO);
      });
    };
    escuchar(PUERTO);
  });
}

module.exports = { iniciar };
if (require.main === module) {
  iniciar().then((puerto) => console.log(`Ditaen Studio listo en http://localhost:${puerto}`))
    .catch((e) => { console.error('No se pudo arrancar:', e.message); process.exit(1); });
}
