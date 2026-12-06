// Motor de composición: dibuja el proyecto en un instante t.
// Lo usan igual la vista previa del editor y la exportación, así que lo que se ve es lo que sale.

export const EFECTOS = [
  ['ninguno', 'Ninguno'], ['fundido', 'Fundido'], ['subir', 'Subir'], ['bajar', 'Bajar'],
  ['izquierda', 'Desde la izquierda'], ['derecha', 'Desde la derecha'], ['zoom', 'Zoom'],
  ['pop', 'Pop (rebote)'], ['desenfoque', 'Desenfoque'], ['barrido', 'Barrido'],
];
export const FUENTES_SISTEMA = [
  'Segoe UI', 'Arial', 'Arial Black', 'Bahnschrift', 'Impact', 'Georgia', 'Times New Roman',
  'Palatino Linotype', 'Trebuchet MS', 'Verdana', 'Consolas', 'Segoe Script', 'Ink Free',
];

const limitar = (x) => Math.max(0, Math.min(1, x));
const suave = (p) => 1 - Math.pow(1 - p, 3);
const suaveDoble = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const rebote = (p) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2); };

export const duracionProyecto = (proyecto) => proyecto.clips.reduce((m, c) => Math.max(m, c.inicio + c.duracion), 0);
export const esVisual = (c) => c.tipo !== 'audio';

// p va de 0 (oculto) a 1 (visible). Devuelve cómo se deforma el elemento.
function efecto(tipo, p, H) {
  if (p >= 1 || !tipo || tipo === 'ninguno') return null;
  const e = suave(p), d = 1 - e;
  switch (tipo) {
    case 'fundido': return { op: e };
    case 'subir': return { op: e, dy: d * H * 0.05 };
    case 'bajar': return { op: e, dy: -d * H * 0.05 };
    case 'izquierda': return { op: e, dx: -d * H * 0.06 };
    case 'derecha': return { op: e, dx: d * H * 0.06 };
    case 'zoom': return { op: e, s: 0.6 + 0.4 * e };
    case 'pop': return { op: limitar(p * 3), s: Math.max(0, rebote(p)) };
    case 'desenfoque': return { op: e, blur: d * H * 0.012 };
    case 'barrido': return { corte: d * 100 };
    default: return null;
  }
}
function sumar(a, b) {
  if (!a) return b; if (!b) return a;
  return {
    op: (a.op ?? 1) * (b.op ?? 1), dx: (a.dx || 0) + (b.dx || 0), dy: (a.dy || 0) + (b.dy || 0),
    s: (a.s ?? 1) * (b.s ?? 1), blur: (a.blur || 0) + (b.blur || 0), corte: Math.max(a.corte || 0, b.corte || 0),
  };
}

let estilosPuestos = false;
function ponerEstilos() {
  if (estilosPuestos) return; estilosPuestos = true;
  const s = document.createElement('style');
  s.textContent = `
  .esc{position:relative;overflow:hidden;background:#000;contain:strict}
  .esc .clip{position:absolute;left:0;top:0;transform-origin:center center}
  .esc .clip video,.esc .clip img{display:block;width:100%;height:100%;pointer-events:none;user-select:none}
  .esc .clip-texto{pointer-events:auto}
  .esc .clip-texto .caja{white-space:pre-wrap;overflow-wrap:break-word}
  .esc .clip-texto .pal{display:inline-block;white-space:pre}
  .esc .clip-texto .u{display:inline-block;white-space:pre;transform-origin:center 60%}`;
  document.head.appendChild(s);
}

export function crearMotor(escenario, opciones = {}) {
  ponerEstilos();
  const modo = opciones.modo || 'vista'; // 'vista' (tiempo real) | 'exacto' (cuadro a cuadro)
  const base = opciones.base || '';     // prefijo de la URL de los medios
  const alCambiar = opciones.alCambiar || (() => {});
  const nodos = new Map();              // id -> { el, medio, firma, unidades }
  let proyecto = null;
  escenario.classList.add('esc');

  const urlDe = (archivo) => base + archivo.split('/').map(encodeURIComponent).join('/');
  const firmaDe = (c) => c.tipo + '|' + (c.archivo || '') + '|' + (c.tipo === 'texto' ? c.texto + '|' + (c.animarPor || 'bloque') : '');

  function construirTexto(caja, clip) {
    caja.textContent = '';
    const por = clip.animarPor || 'bloque';
    const unidades = [];
    if (por === 'bloque') { caja.textContent = clip.texto; return unidades; }
    const lineas = String(clip.texto).split('\n');
    lineas.forEach((linea, i) => {
      linea.split(/(\s+)/).forEach((trozo) => {
        if (!trozo) return;
        if (/^\s+$/.test(trozo)) { caja.appendChild(document.createTextNode(trozo)); return; }
        if (por === 'palabra') {
          const u = document.createElement('span'); u.className = 'u'; u.textContent = trozo;
          caja.appendChild(u); unidades.push(u);
        } else {
          const pal = document.createElement('span'); pal.className = 'pal';
          for (const letra of Array.from(trozo)) {
            const u = document.createElement('span'); u.className = 'u'; u.textContent = letra;
            pal.appendChild(u); unidades.push(u);
          }
          caja.appendChild(pal);
        }
      });
      if (i < lineas.length - 1) caja.appendChild(document.createTextNode('\n'));
    });
    return unidades;
  }

  function crearNodo(clip) {
    const reg = { firma: firmaDe(clip), el: null, medio: null, unidades: [] };
    if (clip.tipo === 'audio') {
      if (modo === 'vista') { reg.medio = new Audio(urlDe(clip.archivo)); reg.medio.preload = 'auto'; }
      return reg;
    }
    const el = document.createElement('div');
    el.className = 'clip clip-' + clip.tipo;
    el.dataset.clip = clip.id;
    el.style.display = 'none';
    if (clip.tipo === 'video') {
      const v = document.createElement('video');
      v.preload = 'auto'; v.playsInline = true; v.muted = modo === 'exacto'; v.src = urlDe(clip.archivo);
      v.addEventListener('loadeddata', alCambiar); v.addEventListener('seeked', alCambiar);
      el.appendChild(v); reg.medio = v;
    } else if (clip.tipo === 'imagen') {
      const img = document.createElement('img');
      img.draggable = false; img.src = urlDe(clip.archivo); img.addEventListener('load', alCambiar);
      el.appendChild(img); reg.medio = img;
    } else if (clip.tipo === 'texto') {
      const caja = document.createElement('div'); caja.className = 'caja';
      el.appendChild(caja); reg.caja = caja; reg.unidades = construirTexto(caja, clip);
    }
    reg.el = el;
    escenario.appendChild(el);
    return reg;
  }

  function quitarNodo(reg) {
    if (reg.medio && reg.medio.pause) { reg.medio.pause(); reg.medio.removeAttribute('src'); reg.medio.load?.(); }
    reg.el?.remove();
  }

  function cargar(nuevo) {
    proyecto = nuevo;
    escenario.style.width = proyecto.ancho + 'px';
    escenario.style.height = proyecto.alto + 'px';
    escenario.style.background = proyecto.fondo || '#000';
    const vivos = new Set();
    for (const clip of proyecto.clips) {
      vivos.add(clip.id);
      const reg = nodos.get(clip.id);
      if (reg && reg.firma === firmaDe(clip)) continue;
      if (reg) quitarNodo(reg);
      nodos.set(clip.id, crearNodo(clip));
    }
    for (const [id, reg] of nodos) if (!vivos.has(id)) { quitarNodo(reg); nodos.delete(id); }
  }

  function tamMedio(clip, reg, W, H) {
    const m = reg.medio;
    const w = m.videoWidth || m.naturalWidth || W, h = m.videoHeight || m.naturalHeight || H;
    const f = clip.ajuste === 'contener' ? Math.min(W / w, H / h) : clip.ajuste === 'original' ? 1 : Math.max(W / w, H / h);
    return [w * f, h * f];
  }

  function estiloTexto(clip, reg, W) {
    const s = reg.caja.style;
    s.fontFamily = `"${clip.fuente || 'Segoe UI'}", "Segoe UI", sans-serif`;
    s.fontSize = (clip.tam || 80) + 'px';
    s.fontWeight = clip.peso || 700;
    s.fontStyle = clip.cursiva ? 'italic' : 'normal';
    s.color = clip.color || '#fff';
    s.textAlign = clip.alinear || 'center';
    s.textTransform = clip.mayusculas ? 'uppercase' : 'none';
    s.letterSpacing = (clip.espaciado || 0) + 'em';
    s.lineHeight = clip.interlineado || 1.1;
    s.width = 'max-content';
    s.maxWidth = (clip.anchoMax ?? 0.86) * W + 'px';
    s.textShadow = clip.sombra ? `0 ${(clip.tam || 80) * 0.04}px ${(clip.tam || 80) * 0.22}px rgba(0,0,0,.55)` : 'none';
    s.webkitTextStroke = clip.contorno ? `${clip.contorno}px ${clip.colorContorno || '#000'}` : '';
    s.paintOrder = 'stroke fill';
    if (clip.fondo) {
      s.background = clip.colorFondo || '#000'; s.padding = '0.18em 0.45em'; s.borderRadius = (clip.radioFondo ?? 0.25) + 'em';
    } else { s.background = 'none'; s.padding = '0'; s.borderRadius = '0'; }
  }

  function aplicarUnidad(u, fx) {
    if (!fx) { if (u._fx) { u.style.opacity = ''; u.style.transform = ''; u.style.filter = ''; u._fx = false; } return; }
    u._fx = true;
    u.style.opacity = fx.op ?? 1;
    u.style.transform = `translate(${fx.dx || 0}px,${fx.dy || 0}px) scale(${fx.s ?? 1})`;
    u.style.filter = fx.blur ? `blur(${fx.blur}px)` : '';
  }

  function sincronizar(medio, clip, local, reproduciendo, volumenPista, esperas) {
    const vel = clip.tipo === 'video' ? (clip.velocidad || 1) : 1;
    const objetivo = (clip.desde || 0) + local * vel;
    if (modo === 'exacto') {
      if (medio.tagName !== 'VIDEO') return;
      if (Math.abs(medio.currentTime - objetivo) < 0.0005 && !medio.seeking) return;
      esperas.push(new Promise((resolver) => {
        let hecho = false;
        const fin = () => { if (!hecho) { hecho = true; resolver(); } };
        medio.addEventListener('seeked', () => {
          // esperar a que el cuadro nuevo esté pintado
          if (medio.requestVideoFrameCallback) medio.requestVideoFrameCallback(fin);
          requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(fin, 30)));
        }, { once: true });
        setTimeout(fin, 4000);
        medio.currentTime = objetivo + 0.0001;
      }));
      return;
    }
    // volumen con fundidos
    let vol = clip.volumen ?? 1;
    const fe = clip.fundidoEntrada || 0, fs = clip.fundidoSalida || 0;
    if (fe > 0) vol *= limitar(local / fe);
    if (fs > 0) vol *= limitar((clip.duracion - local) / fs);
    medio.volume = limitar(vol * volumenPista);
    medio.muted = !!clip.silenciar || volumenPista === 0;
    if (reproduciendo) {
      if (medio.playbackRate !== vel) medio.playbackRate = vel;
      if (medio.paused) { medio.currentTime = objetivo; medio.play().catch(() => {}); }
      else if (Math.abs(medio.currentTime - objetivo) > 0.3) medio.currentTime = objetivo;
    } else {
      if (!medio.paused) medio.pause();
      if (!medio.seeking && Math.abs(medio.currentTime - objetivo) > 0.02) medio.currentTime = objetivo;
    }
  }

  function pintar(t, estado = {}) {
    if (!proyecto) return Promise.resolve();
    const W = proyecto.ancho, H = proyecto.alto;
    const reproduciendo = !!estado.reproduciendo;
    const esperas = [];
    const orden = new Map(proyecto.pistas.map((p, i) => [p.id, { z: proyecto.pistas.length - i, pista: p }]));

    for (const clip of proyecto.clips) {
      const reg = nodos.get(clip.id);
      if (!reg) continue;
      const local = t - clip.inicio;
      const info = orden.get(clip.pista);
      const activo = !!info && local >= 0 && local < clip.duracion;

      if (clip.tipo === 'audio') {
        if (!reg.medio) continue;
        if (activo && !info.pista.silenciada) sincronizar(reg.medio, clip, local, reproduciendo, 1, esperas);
        else if (!reg.medio.paused) reg.medio.pause();
        continue;
      }
      const visible = activo && !info.pista.oculta;
      if (!visible) {
        if (reg.el.style.display !== 'none') reg.el.style.display = 'none';
        if (reg.medio?.pause && !reg.medio.paused) reg.medio.pause();
        continue;
      }
      const el = reg.el, s = el.style;
      if (s.display !== 'block') s.display = 'block';
      s.zIndex = info.z;
      s.pointerEvents = info.pista.bloqueada ? 'none' : 'auto';

      if (clip.tipo === 'video') sincronizar(reg.medio, clip, local, reproduciendo, info.pista.silenciada ? 0 : 1, esperas);
      if (clip.tipo === 'video' || clip.tipo === 'imagen') {
        const [w, h] = tamMedio(clip, reg, W, H);
        s.width = w + 'px'; s.height = h + 'px';
      } else if (clip.tipo === 'forma') {
        s.width = (clip.ancho ?? 0.5) * W + 'px';
        s.height = (clip.alto ?? 0.1) * H + 'px';
        s.background = clip.color || '#fff';
        s.borderRadius = clip.forma === 'circulo' ? '50%' : (clip.radio || 0) + 'px';
        s.border = clip.borde ? `${clip.borde}px solid ${clip.colorBorde || '#fff'}` : 'none';
        s.boxSizing = 'border-box';
      } else if (clip.tipo === 'texto') {
        estiloTexto(clip, reg, W);
      }

      // animación de entrada y salida
      const ent = clip.entrada || {}, sal = clip.salida || {};
      const durE = Math.max(0.001, ent.dur ?? 0.4), durS = Math.max(0.001, sal.dur ?? 0.3);
      let fxEntrada = null;
      if (clip.tipo === 'texto' && reg.unidades.length) {
        const paso = ent.paso ?? ((clip.animarPor || 'bloque') === 'letra' ? 0.025 : 0.07);
        reg.unidades.forEach((u, i) => aplicarUnidad(u, efecto(ent.tipo, limitar((local - i * paso) / durE), H)));
      } else {
        fxEntrada = efecto(ent.tipo, limitar(local / durE), H);
      }
      const fx = sumar(fxEntrada, efecto(sal.tipo, limitar((clip.duracion - local) / durS), H)) || {};

      // movimiento lento (zoom de cámara) a lo largo del clip
      let escala = clip.escala ?? 1;
      if (clip.zoom && (clip.zoom.de !== 1 || clip.zoom.a !== 1)) {
        const p = suaveDoble(limitar(local / clip.duracion));
        escala *= (clip.zoom.de ?? 1) + ((clip.zoom.a ?? 1) - (clip.zoom.de ?? 1)) * p;
      }
      s.left = (clip.x ?? 0.5) * W + 'px';
      s.top = (clip.y ?? 0.5) * H + 'px';
      s.transform = `translate(-50%,-50%) translate(${fx.dx || 0}px,${fx.dy || 0}px) rotate(${clip.rot || 0}deg) scale(${escala * (fx.s ?? 1)})`;
      s.opacity = (clip.opacidad ?? 1) * (fx.op ?? 1);
      s.mixBlendMode = clip.mezcla || 'normal';
      s.clipPath = fx.corte ? `inset(0 ${fx.corte}% 0 0)` : '';
      const f = clip.filtro || {};
      const filtros = [];
      if ((f.brillo ?? 1) !== 1) filtros.push(`brightness(${f.brillo})`);
      if ((f.contraste ?? 1) !== 1) filtros.push(`contrast(${f.contraste})`);
      if ((f.saturacion ?? 1) !== 1) filtros.push(`saturate(${f.saturacion})`);
      const blur = (f.desenfoque || 0) + (fx.blur || 0);
      if (blur) filtros.push(`blur(${blur}px)`);
      s.filter = filtros.join(' ');
    }
    if (modo !== 'exacto') return Promise.resolve();
    // La captura de pantalla ya fuerza un cuadro nuevo; solo hay que esperar a los videos.
    return Promise.all(esperas);
  }

  // Espera a que fuentes, imágenes y videos estén listos (para exportar).
  async function precargar() {
    const tareas = [];
    for (const reg of nodos.values()) {
      const m = reg.medio;
      if (!m) continue;
      if (m.tagName === 'VIDEO' && m.readyState < 2) {
        tareas.push(new Promise((r) => { m.addEventListener('loadeddata', r, { once: true }); m.addEventListener('error', r, { once: true }); setTimeout(r, 20000); }));
      } else if (m.tagName === 'IMG' && !m.complete) {
        tareas.push(new Promise((r) => { m.addEventListener('load', r, { once: true }); m.addEventListener('error', r, { once: true }); setTimeout(r, 20000); }));
      }
    }
    await Promise.all(tareas);
    if (document.fonts?.ready) await document.fonts.ready;
  }

  function pausarTodo() { for (const reg of nodos.values()) if (reg.medio?.pause && !reg.medio.paused) reg.medio.pause(); }
  const nodoDe = (id) => nodos.get(id)?.el || null;

  return { cargar, pintar, precargar, pausarTodo, nodoDe };
}

// Registra las fuentes de la carpeta /fuentes para poder usarlas en los textos.
export async function cargarFuentes() {
  let lista = [];
  try { lista = await (await fetch('/api/fuentes')).json(); } catch { return []; }
  await Promise.all(lista.map(async (f) => {
    try {
      const cara = new FontFace(f.nombre, `url("/fuentes/${encodeURIComponent(f.archivo)}")`);
      await cara.load(); document.fonts.add(cara);
    } catch { /* fuente dañada: se ignora */ }
  }));
  return lista.map((f) => f.nombre);
}
