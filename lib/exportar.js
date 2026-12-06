// Exportación a MP4: Chrome sin ventana dibuja cada cuadro con el mismo motor de la vista previa,
// ffmpeg los une y mezcla el audio. Lo que se ve en el editor es lo que sale.
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { once } = require('events');

let trabajo = { estado: 'inactivo' };

function buscarNavegador() {
  const candidatos = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ].filter(Boolean);
  const exe = candidatos.find((c) => fs.existsSync(c));
  if (!exe) throw new Error('No encontré Chrome ni Edge para exportar');
  return exe;
}

// Cliente mínimo del protocolo de Chrome (DevTools) sobre WebSocket.
class Chrome {
  static async lanzar(ancho, alto) {
    const perfil = await fsp.mkdtemp(path.join(os.tmpdir(), 'ditaen-chrome-'));
    const proc = spawn(buscarNavegador(), [
      '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${perfil}`, '--no-first-run',
      '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', '--autoplay-policy=no-user-gesture-required',
      '--force-device-scale-factor=1', `--window-size=${ancho},${alto}`, '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-extensions', 'about:blank',
    ], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    const wsUrl = await new Promise((resolver, rechazar) => {
      let buf = '';
      const limite = setTimeout(() => rechazar(new Error('El navegador no respondió')), 30000);
      proc.stderr.on('data', (d) => {
        buf += d;
        const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf);
        if (m) { clearTimeout(limite); resolver(m[1]); }
      });
      proc.on('exit', () => { clearTimeout(limite); rechazar(new Error('El navegador se cerró al arrancar')); });
    });
    const c = new Chrome();
    c.proc = proc; c.perfil = perfil; c.id = 0; c.pendientes = new Map();
    c.ws = new WebSocket(wsUrl);
    await new Promise((resolver, rechazar) => { c.ws.onopen = resolver; c.ws.onerror = () => rechazar(new Error('No pude conectar con el navegador')); });
    c.ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      const pend = msg.id && c.pendientes.get(msg.id);
      if (!pend) return;
      c.pendientes.delete(msg.id);
      if (msg.error) pend.rechazar(new Error(msg.error.message)); else pend.resolver(msg.result);
    };
    c.ws.onclose = () => { for (const pend of c.pendientes.values()) pend.rechazar(new Error('El navegador se cerró')); };
    return c;
  }
  enviar(method, params = {}, sessionId) {
    const id = ++this.id;
    return new Promise((resolver, rechazar) => {
      this.pendientes.set(id, { resolver, rechazar });
      this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }
  async evaluar(expresion, sesion) {
    const r = await this.enviar('Runtime.evaluate', { expression: expresion, awaitPromise: true, returnByValue: true }, sesion);
    if (r.exceptionDetails) throw new Error('Error en el cuadro: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  }
  async cerrar() {
    try { await Promise.race([this.enviar('Browser.close'), new Promise((r) => setTimeout(r, 2000))]); } catch { /* ya cerrado */ }
    try { this.proc.kill(); } catch { /* ya cerrado */ }
    setTimeout(() => fsp.rm(this.perfil, { recursive: true, force: true }).catch(() => {}), 1500);
  }
}

const duracionDe = (proyecto) => proyecto.clips.reduce((m, c) => Math.max(m, c.inicio + c.duracion), 0);
const n = (x) => Number(x.toFixed(4));

function tempo(vel) { // atempo acepta 0.5–2 por paso
  const pasos = []; let v = vel;
  while (v > 2) { pasos.push('atempo=2'); v /= 2; }
  while (v < 0.5) { pasos.push('atempo=0.5'); v /= 0.5; }
  if (Math.abs(v - 1) > 0.001) pasos.push(`atempo=${n(v)}`);
  return pasos;
}

async function armarAudio({ dir, proyecto, infoMedio, total, dentroDe }) {
  const pistas = new Map(proyecto.pistas.map((p) => [p.id, p]));
  const entradas = [], filtros = [], etiquetas = [];
  for (const c of proyecto.clips) {
    if (c.tipo !== 'audio' && c.tipo !== 'video') continue;
    const pista = pistas.get(c.pista);
    if (!pista || pista.silenciada || (c.tipo === 'video' && pista.oculta)) continue;
    const vol = c.volumen ?? 1;
    if (c.silenciar || vol <= 0) continue;
    let abs;
    try { abs = dentroDe(path.join(dir, 'media'), String(c.archivo)); } catch { continue; } // nunca fuera de la carpeta del proyecto
    if (!fs.existsSync(abs)) continue;
    const info = await infoMedio(abs);
    if (!info.tieneAudio) continue;
    const vel = c.tipo === 'video' ? (c.velocidad || 1) : 1;
    const idx = entradas.length / 2 + 1; // la entrada 0 es el video
    entradas.push('-i', abs);
    const cadena = [`atrim=start=${n(c.desde || 0)}:duration=${n(c.duracion * vel)}`, 'asetpts=PTS-STARTPTS', ...tempo(vel), `volume=${n(vol)}`];
    const fe = c.fundidoEntrada || 0, fs_ = c.fundidoSalida || 0;
    if (fe > 0) cadena.push(`afade=t=in:st=0:d=${n(fe)}`);
    if (fs_ > 0) cadena.push(`afade=t=out:st=${n(Math.max(0, c.duracion - fs_))}:d=${n(fs_)}`);
    cadena.push('aresample=48000', 'aformat=sample_fmts=fltp:channel_layouts=stereo', `adelay=${Math.round(c.inicio * 1000)}:all=1`);
    filtros.push(`[${idx}:a]${cadena.join(',')}[a${idx}]`);
    etiquetas.push(`[a${idx}]`);
  }
  if (!etiquetas.length) {
    entradas.push('-f', 'lavfi', '-t', String(n(total)), '-i', 'anullsrc=r=48000:cl=stereo');
    return { entradas, filtro: null, mapa: '1:a' };
  }
  const fin = ['apad', `atrim=duration=${n(total)}`];
  if (proyecto.normalizar !== false) fin.push('loudnorm=I=-14:TP=-1.5:LRA=11', 'aresample=48000');
  const mezcla = etiquetas.length > 1 ? `${etiquetas.join('')}amix=inputs=${etiquetas.length}:normalize=0:dropout_transition=0,` : `${etiquetas[0]}`;
  filtros.push(`${mezcla}${fin.join(',')}[salida]`);
  return { entradas, filtro: filtros.join(';'), mapa: '[salida]' };
}

function correrFfmpeg(args, alCrear) {
  return new Promise((resolver, rechazar) => {
    const ff = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
    let err = '';
    ff.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    ff.on('error', rechazar);
    ff.on('close', (codigo) => (codigo === 0 ? resolver() : rechazar(new Error('ffmpeg falló: ' + err.trim().split('\n').slice(-3).join(' | ')))));
    if (alCrear) alCrear(ff);
  });
}

async function procesar({ p, dir, proyecto, puerto, infoMedio, dentroDe }) {
  const fps = proyecto.fps || 30;
  const ancho = proyecto.ancho - (proyecto.ancho % 2), alto = proyecto.alto - (proyecto.alto % 2);
  const total = duracionDe(proyecto);
  if (total <= 0) throw new Error('El proyecto está vacío: agrega algo a la línea de tiempo');
  const cuadros = Math.ceil(total * fps);
  trabajo.total = cuadros;

  const dirSalida = path.join(dir, 'exportados');
  await fsp.mkdir(dirSalida, { recursive: true });
  const d = new Date(), dos = (x) => String(x).padStart(2, '0');
  const sello = `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}_${dos(d.getHours())}${dos(d.getMinutes())}`;
  const nombre = `${(proyecto.nombre || p).replace(/[^\wáéíóúñÁÉÍÓÚÑ\- ]/g, '').trim() || p}_${sello}.mp4`;
  const marca = Date.now();
  const final = path.join(dirSalida, nombre);
  // Varias pestañas dibujan tramos distintos a la vez; luego se pegan.
  const nucleos = os.cpus().length;
  const nTrab = cuadros < 90 ? 1 : Math.min(4, Math.max(1, Math.floor(nucleos / 2)));
  const tramo = Math.ceil(cuadros / nTrab);
  const partes = [], procesos = [];
  const lista = path.join(dirSalida, `_tmp_${marca}_lista.txt`);

  let chrome;
  try {
    chrome = await Chrome.lanzar(ancho, alto);
    trabajo.chrome = chrome;
    const abrirPagina = async () => {
      const { targetId } = await chrome.enviar('Target.createTarget', { url: 'about:blank', newWindow: true, width: ancho, height: alto }); // ventana propia: las pestañas de fondo se congelan
      const { sessionId } = await chrome.enviar('Target.attachToTarget', { targetId, flatten: true });
      await chrome.enviar('Emulation.setDeviceMetricsOverride', { width: ancho, height: alto, deviceScaleFactor: 1, mobile: false }, sessionId);
      await chrome.enviar('Page.enable', {}, sessionId);
      await chrome.enviar('Page.navigate', { url: `http://127.0.0.1:${puerto}/app/render.html?p=${encodeURIComponent(p)}` }, sessionId);
      const limite = Date.now() + 60000;
      for (;;) {
        const estado = await chrome.evaluar('window.listo === true ? "ok" : (window.errorCarga || "")', sessionId).catch(() => '');
        if (estado === 'ok') return sessionId;
        if (estado) throw new Error(estado);
        if (Date.now() > limite) throw new Error('La página de exportación tardó demasiado en cargar');
        await new Promise((r) => setTimeout(r, 150));
      }
    };
    const dibujarTramo = async (k) => {
      const desde = k * tramo, hasta = Math.min(cuadros, desde + tramo);
      if (desde >= hasta) return;
      partes[k] = path.join(dirSalida, `_tmp_${marca}_${k}.mp4`);
      const sessionId = await abrirPagina();
      let ff;
      const videoListo = correrFfmpeg(['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-pix_fmt', 'yuv420p', '-r', String(fps), partes[k]], (f) => { ff = f; });
      videoListo.catch(() => {});
      ff.stdin.on('error', () => {});
      procesos.push(ff);
      for (let i = desde; i < hasta; i++) {
        if (trabajo.cancelado) throw new Error('Exportación cancelada');
        await chrome.evaluar(`window.irA(${i / fps})`, sessionId);
        const captura = await chrome.enviar('Page.captureScreenshot', { format: 'jpeg', quality: 95, optimizeForSpeed: true }, sessionId);
        if (!ff.stdin.write(Buffer.from(captura.data, 'base64'))) await once(ff.stdin, 'drain');
        trabajo.cuadro++;
      }
      ff.stdin.end();
      await videoListo;
    };
    await Promise.all(Array.from({ length: nTrab }, (_, k) => dibujarTramo(k)));
    await chrome.cerrar(); chrome = null;

    trabajo.estado = 'audio';
    await fsp.writeFile(lista, partes.filter(Boolean).map((f) => `file '${f.split(path.sep).join('/').split("'").join("'\\''")}'`).join('\n'));
    const audio = await armarAudio({ dir, proyecto, infoMedio, total, dentroDe });
    const args = ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', lista, ...audio.entradas];
    if (audio.filtro) args.push('-filter_complex', audio.filtro);
    args.push('-map', '0:v', '-map', audio.mapa, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-t', String(n(total)), '-movflags', '+faststart', final);
    try { await correrFfmpeg(args); } catch (e) { await fsp.rm(final, { force: true }).catch(() => {}); throw e; }
    return nombre;
  } finally {
    for (const ff of procesos) { try { ff.kill(); } catch { /* ya terminó */ } }
    if (chrome) await chrome.cerrar();
    await new Promise((r) => setTimeout(r, 300));
    for (const f of [...partes.filter(Boolean), lista]) await fsp.rm(f, { force: true }).catch(() => {});
  }
}

function iniciar(opciones) {
  if (trabajo.estado === 'dibujando' || trabajo.estado === 'audio') return { error: 'Ya hay una exportación en curso' };
  trabajo = { estado: 'dibujando', p: opciones.p, cuadro: 0, total: 0, inicio: Date.now(), proyecto: opciones.proyecto };
  const mio = trabajo;
  procesar(opciones).then((nombre) => {
    mio.estado = 'listo'; mio.salida = nombre; mio.segundos = Math.round((Date.now() - mio.inicio) / 1000);
  }).catch((e) => {
    mio.estado = mio.cancelado ? 'cancelado' : 'error'; mio.error = e.message;
    if (!mio.cancelado) console.error('Exportación fallida:', e);
  });
  return { ok: true };
}
const estado = () => { const { chrome, proyecto, ...resto } = trabajo; return resto; };
const proyectoEnCurso = () => trabajo.proyecto || null;
const cancelar = () => { if (trabajo.estado === 'dibujando') trabajo.cancelado = true; };

module.exports = { iniciar, estado, cancelar, proyectoEnCurso, buscarNavegador, Chrome };
