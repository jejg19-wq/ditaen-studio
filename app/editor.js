// Ditaen Studio — interfaz del editor.
import { crearMotor, cargarFuentes, duracionProyecto, EFECTOS, FUENTES_SISTEMA } from './motor.js';

const $ = (id) => document.getElementById(id);
const crear = (etiqueta, clase, texto) => { const e = document.createElement(etiqueta); if (clase) e.className = clase; if (texto !== undefined) e.textContent = texto; return e; };
async function api(ruta, opciones) {
  const r = await fetch(ruta, opciones);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Algo falló');
  return j;
}

const E = {
  carpeta: null, proyecto: null, medios: [], fuentes: [], t: 0, reproduciendo: false, sel: null,
  pxs: 90, sucio: true, escala: 1, hist: [], hi: -1, tBase: 0, relojBase: 0,
};
let motor = null, eventos = null;
const q = () => 'p=' + encodeURIComponent(E.carpeta);
const fps = () => E.proyecto.fps || 30;
const porId = (id) => E.proyecto.clips.find((c) => c.id === id);
const pistaDe = (clip) => E.proyecto.pistas.find((p) => p.id === clip.pista);
const medioDe = (archivo) => E.medios.find((m) => m.archivo === archivo);
const nuevoId = () => 'c' + Math.random().toString(36).slice(2, 8);
const redondear = (t) => Math.round(t * 1000) / 1000;
const aCuadro = (t) => Math.round(t * fps()) / fps();
const dos = (n) => String(Math.floor(n)).padStart(2, '0');
const reloj = (t) => `${dos(t / 60)}:${dos(t % 60)}:${dos((t % 1) * fps() + 0.0001)}`;
const relojCorto = (t) => `${dos(t / 60)}:${dos(t % 60)}`;

// ---------- guardar / historial ----------
let tGuardar = null, guardando = Promise.resolve();
function guardar() {
  $('estadoGuardado').textContent = 'Guardando…'; $('estadoGuardado').classList.add('pendiente');
  clearTimeout(tGuardar);
  tGuardar = setTimeout(guardarYa, 350);
}
function guardarYa() {
  clearTimeout(tGuardar); tGuardar = null;
  const cuerpo = JSON.stringify(E.proyecto), carpeta = E.carpeta;
  guardando = guardando.then(() => fetch('/api/proyecto?p=' + encodeURIComponent(carpeta), { method: 'PUT', body: cuerpo }))
    .then(() => { if (!tGuardar) { $('estadoGuardado').textContent = 'Guardado'; $('estadoGuardado').classList.remove('pendiente'); } })
    .catch(() => { $('estadoGuardado').textContent = 'No se pudo guardar'; });
  return guardando;
}
function confirmar() {
  const foto = JSON.stringify(E.proyecto);
  if (foto === E.hist[E.hi]) return;
  E.hist.splice(E.hi + 1); E.hist.push(foto);
  if (E.hist.length > 200) E.hist.shift();
  E.hi = E.hist.length - 1;
  pintarBotones();
}
function viajar(delta) {
  const destino = E.hi + delta;
  if (destino < 0 || destino >= E.hist.length) return;
  E.hi = destino; E.proyecto = JSON.parse(E.hist[E.hi]);
  if (E.sel && !porId(E.sel)) E.sel = null;
  refrescarTodo(); guardar();
}
function cambioLigero() { motor.cargar(E.proyecto); E.sucio = true; pintarLinea(); guardar(); }
function cambio(op = {}) {
  cambioLigero(); confirmar();
  if (op.inspector !== false) pintarInspector();
}
function refrescarTodo() {
  motor.cargar(E.proyecto); E.sucio = true;
  ajustarVista(); pintarLinea(); pintarInspector(); pintarPedidos(); pintarBotones();
}
function pintarBotones() {
  $('btnDeshacer').disabled = E.hi <= 0; $('btnRehacer').disabled = E.hi >= E.hist.length - 1;
  const hay = !!E.sel;
  $('btnDuplicar').disabled = !hay; $('btnBorrar').disabled = !hay;
}

// ---------- proyectos ----------
function normalizar(p) {
  p.pistas ||= []; p.clips ||= []; p.pedidos ||= [];
  p.ancho ||= 1080; p.alto ||= 1920; p.fps ||= 30;
  return p;
}
async function abrir(carpeta) {
  if (tGuardar) await guardarYa();
  eventos?.close();
  pausar();
  E.carpeta = carpeta; E.sel = null; E.t = 0;
  localStorage.setItem('ditaen.proyecto', carpeta);
  E.proyecto = normalizar(await api('/api/proyecto?' + q()));
  E.hist = []; E.hi = -1; confirmar();
  $('escenario').textContent = '';
  motor = crearMotor($('escenario'), { modo: 'vista', base: `/m/${encodeURIComponent(carpeta)}/media/`, alCambiar: () => { E.sucio = true; } });
  await recargarMedios();
  refrescarTodo();
  eventos = new EventSource('/api/eventos?' + q());
  eventos.addEventListener('proyecto', async () => {
    if (tGuardar) return; // hay cambios míos sin guardar: gana la interfaz
    E.proyecto = normalizar(await api('/api/proyecto?' + q()));
    if (E.sel && !porId(E.sel)) E.sel = null;
    confirmar(); refrescarTodo();
    $('estadoGuardado').textContent = 'Actualizado por Claude';
  });
  eventos.addEventListener('medios', recargarMedios);
}
async function pintarProyectos() {
  const lista = await api('/api/proyectos');
  const sel = $('selProyecto'); sel.textContent = '';
  for (const n of lista) { const o = crear('option', '', n); o.value = n; o.selected = n === E.carpeta; sel.append(o); }
}

// ---------- reproducción ----------
function reproducir() {
  const dur = duracionProyecto(E.proyecto);
  if (dur <= 0) return;
  if (E.t >= dur - 0.02) E.t = 0;
  E.reproduciendo = true; E.tBase = E.t; E.relojBase = performance.now();
  $('btnPlay').textContent = '⏸';
}
function pausar() {
  E.reproduciendo = false; E.sucio = true;
  $('btnPlay').textContent = '▶';
  motor?.pausarTodo();
}
function irA(t) {
  E.t = Math.max(0, t);
  if (E.reproduciendo) { E.tBase = E.t; E.relojBase = performance.now(); }
  E.sucio = true;
}
function bucle(ahora) {
  if (E.proyecto && motor) {
    if (E.reproduciendo) {
      E.t = E.tBase + (ahora - E.relojBase) / 1000;
      const dur = duracionProyecto(E.proyecto);
      if (E.t >= dur) { E.t = dur; pausar(); }
      E.sucio = true;
    }
    if (E.sucio) {
      E.sucio = false;
      motor.pintar(E.t, { reproduciendo: E.reproduciendo });
      pintarCursor(); pintarSeleccion();
    }
  }
  requestAnimationFrame(bucle);
}
function pintarCursor() {
  const x = E.t * E.pxs;
  $('cursor').style.left = x + 'px';
  $('reloj').textContent = reloj(E.t);
  $('relojTotal').textContent = reloj(duracionProyecto(E.proyecto));
  $('tiempoPedido').textContent = relojCorto(E.t);
  if (E.reproduciendo) {
    const c = $('carril');
    if (x > c.scrollLeft + c.clientWidth - 30 || x < c.scrollLeft) c.scrollLeft = Math.max(0, x - 60);
  }
}

// ---------- monitor ----------
function ajustarVista() {
  if (!E.proyecto) return;
  const r = $('lienzo').getBoundingClientRect(), W = E.proyecto.ancho, H = E.proyecto.alto;
  const s = Math.max(0.02, Math.min((r.width - 28) / W, (r.height - 28) / H));
  E.escala = s;
  const m = $('marco').style;
  m.width = W + 'px'; m.height = H + 'px'; m.transform = `scale(${s})`;
  m.left = (r.width - W * s) / 2 + 'px'; m.top = (r.height - H * s) / 2 + 'px';
  $('infoFormato').textContent = `${W} × ${H} · ${fps()} fps`;
  E.sucio = true;
}
function pintarSeleccion() {
  const caja = $('cajaSeleccion');
  const nodo = E.sel && motor.nodoDe(E.sel);
  if (!nodo || nodo.style.display === 'none') { caja.hidden = true; return; }
  const a = nodo.getBoundingClientRect(), b = $('lienzo').getBoundingClientRect();
  caja.hidden = false;
  caja.style.left = a.left - b.left - 1.5 + 'px'; caja.style.top = a.top - b.top - 1.5 + 'px';
  caja.style.width = a.width + 'px'; caja.style.height = a.height + 'px';
}
function seleccionar(id) {
  if (E.sel === id) return;
  E.sel = id; E.sucio = true;
  pintarLinea(); pintarInspector(); pintarBotones();
}
function arrastrar(alMover, alSoltar) {
  const mover = (e) => alMover(e);
  const soltar = (e) => {
    window.removeEventListener('pointermove', mover); window.removeEventListener('pointerup', soltar);
    alSoltar?.(e);
  };
  window.addEventListener('pointermove', mover); window.addEventListener('pointerup', soltar);
}
$('lienzo').addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  if (e.target.id === 'asaEscala') {
    const clip = porId(E.sel); if (!clip) return;
    const r = motor.nodoDe(clip.id).getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const d0 = Math.hypot(e.clientX - cx, e.clientY - cy) || 1, s0 = clip.escala ?? 1;
    e.preventDefault();
    arrastrar((ev) => {
      clip.escala = redondear(Math.max(0.02, s0 * Math.hypot(ev.clientX - cx, ev.clientY - cy) / d0));
      cambioLigero();
    }, () => cambio());
    return;
  }
  const el = e.target.closest('[data-clip]');
  if (!el) { seleccionar(null); return; }
  const clip = porId(el.dataset.clip);
  const yaElegido = E.sel === clip.id;
  seleccionar(clip.id);
  if (clip.tipo === 'video' && !yaElegido) return; // el video de fondo no se mueve por accidente: primero se elige, luego se arrastra
  const x0 = clip.x ?? 0.5, y0 = clip.y ?? 0.5, px = e.clientX, py = e.clientY;
  let movido = false;
  e.preventDefault();
  arrastrar((ev) => {
    const dx = ev.clientX - px, dy = ev.clientY - py;
    if (!movido && Math.hypot(dx, dy) < 4) return;
    movido = true;
    let x = x0 + dx / (E.proyecto.ancho * E.escala), y = y0 + dy / (E.proyecto.alto * E.escala);
    if (Math.abs(x - 0.5) < 0.012) x = 0.5; // imán al centro
    if (Math.abs(y - 0.5) < 0.012) y = 0.5;
    clip.x = redondear(x); clip.y = redondear(y);
    cambioLigero();
  }, () => { if (movido) cambio(); });
});
new ResizeObserver(ajustarVista).observe($('lienzo'));

// ---------- medios ----------
async function recargarMedios() {
  E.medios = await api('/api/medios?' + q());
  const lista = $('listaMedios'); lista.textContent = '';
  if (!E.medios.length) lista.append(crear('div', 'vacio', 'Todavía no hay archivos en este proyecto.'));
  for (const m of E.medios) {
    const el = crear('div', 'medio'); el.draggable = !m.convirtiendo; el.title = m.archivo + '\nDoble clic para ponerlo en la línea de tiempo';
    const mini = crear('div', 'mini');
    const dir = `/m/${encodeURIComponent(E.carpeta)}/media/${encodeURIComponent(m.archivo)}`;
    if (m.tipo === 'video') mini.style.backgroundImage = `url("/api/miniatura?${q()}&archivo=${encodeURIComponent(m.archivo)}")`;
    else if (m.tipo === 'imagen') { mini.style.backgroundImage = `url("${dir}")`; mini.style.backgroundSize = 'contain'; }
    else mini.textContent = '♪';
    const tipo = crear('span', 'tipo t-' + m.tipo, m.tipo === 'video' ? 'VIDEO' : m.tipo === 'audio' ? 'SONIDO' : 'IMAGEN');
    const quitar = crear('button', 'quitar', '×'); quitar.title = 'Quitar del proyecto';
    const meta = crear('div', 'meta');
    meta.append(crear('span', '', m.convirtiendo ? 'convirtiendo…' : m.duracion ? relojCorto(m.duracion) : ''), crear('span', '', m.ancho ? `${m.ancho}×${m.alto}` : ''));
    el.append(mini, tipo, quitar, crear('div', 'nombre', m.archivo), meta);
    el.addEventListener('dragstart', (e) => { e.dataTransfer.setData('application/x-ditaen-medio', m.archivo); e.dataTransfer.effectAllowed = 'copy'; });
    el.addEventListener('dblclick', () => agregarMedio(m));
    quitar.addEventListener('click', async (e) => {
      e.stopPropagation();
      const usos = E.proyecto.clips.filter((c) => c.archivo === m.archivo).length;
      if (!confirm(`¿Quitar "${m.archivo}" del proyecto?` + (usos ? `\nSe usa ${usos} vez/veces en la línea de tiempo; esos clips también se quitan.` : '') + '\n(El archivo queda guardado en la carpeta _papelera.)')) return;
      await api(`/api/borrar-medio?${q()}&archivo=${encodeURIComponent(m.archivo)}`, { method: 'POST' });
      if (usos) { E.proyecto.clips = E.proyecto.clips.filter((c) => c.archivo !== m.archivo); if (E.sel && !porId(E.sel)) E.sel = null; cambio(); }
      recargarMedios();
    });
    lista.append(el);
  }
  if (E.proyecto) pintarLinea();
}
async function subir(archivos) {
  const aviso = $('avisoSubida'); aviso.hidden = false;
  const lista = [...archivos]; let fallos = 0;
  for (let i = 0; i < lista.length; i++) {
    aviso.textContent = `Subiendo ${lista[i].name} (${i + 1} de ${lista.length})…`;
    try { await api(`/api/subir?${q()}&nombre=${encodeURIComponent(lista[i].name)}`, { method: 'POST', body: lista[i] }); }
    catch (e) { fallos++; aviso.textContent = `${lista[i].name}: ${e.message}`; await new Promise((r) => setTimeout(r, 2500)); }
  }
  aviso.hidden = true;
  if (fallos < lista.length) activarPestana('medios');
  await recargarMedios();
}
$('btnImportar').addEventListener('click', () => $('entradaArchivos').click());
$('entradaArchivos').addEventListener('change', (e) => { if (e.target.files.length) subir(e.target.files); e.target.value = ''; });
window.addEventListener('dragover', (e) => { e.preventDefault(); if (e.dataTransfer.types.includes('Files')) $('zonaSoltar').classList.add('encima'); });
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('zonaSoltar').classList.remove('encima'); });
window.addEventListener('drop', (e) => {
  e.preventDefault(); $('zonaSoltar').classList.remove('encima');
  if (e.dataTransfer.files.length) subir(e.dataTransfer.files);
});
$('lienzo').addEventListener('drop', (e) => {
  const m = medioDe(e.dataTransfer.getData('application/x-ditaen-medio'));
  if (m) agregarMedio(m);
});

// ---------- agregar cosas ----------
function pistaLibre(tipoClip, t, dur, corto) {
  const P = E.proyecto, clase = tipoClip === 'audio' ? 'audio' : 'visual';
  let candidatas = P.pistas.filter((p) => p.tipo === clase && !p.bloqueada);
  if (tipoClip === 'video' || (tipoClip === 'audio' && corto)) candidatas = candidatas.reverse();
  const libre = candidatas.find((p) => !P.clips.some((c) => c.pista === p.id && c.inicio < t + dur - 0.001 && c.inicio + c.duracion > t + 0.001));
  return libre ? libre.id : nuevaPista(clase).id;
}
function nuevaPista(clase) {
  const P = E.proyecto, letra = clase === 'audio' ? 'A' : 'V';
  let n = 1; while (P.pistas.some((p) => p.id === letra + n)) n++;
  const pista = { id: letra + n, tipo: clase, nombre: clase === 'audio' ? 'Sonido' : 'Capa' };
  if (clase === 'audio') P.pistas.push(pista); else P.pistas.unshift(pista);
  return pista;
}
function ponerClip(clip, pistaId) {
  const pista = E.proyecto.pistas.find((p) => p.id === pistaId);
  const clase = clip.tipo === 'audio' ? 'audio' : 'visual';
  clip.pista = pista && pista.tipo === clase && !pista.bloqueada ? pista.id : pistaLibre(clip.tipo, clip.inicio, clip.duracion, clip.duracion < 8);
  E.proyecto.clips.push(clip);
  E.sel = clip.id;
  cambio(); pintarBotones();
}
function agregarMedio(m, t = E.t, pistaId) {
  if (m.convirtiendo) return;
  const clip = { id: nuevoId(), tipo: m.tipo, archivo: m.archivo, inicio: redondear(aCuadro(t)), duracion: m.tipo === 'imagen' ? 4 : redondear(m.duracion || 5) };
  if (m.tipo === 'video') Object.assign(clip, { desde: 0, durOriginal: m.duracion, volumen: 1, velocidad: 1, x: 0.5, y: 0.5, escala: 1, ajuste: 'cubrir' });
  if (m.tipo === 'imagen') Object.assign(clip, { x: 0.5, y: 0.5, escala: 1, ajuste: 'contener', entrada: { tipo: 'fundido', dur: 0.3 }, salida: { tipo: 'fundido', dur: 0.3 } });
  if (m.tipo === 'audio') Object.assign(clip, { desde: 0, durOriginal: m.duracion, volumen: 0.8, fundidoEntrada: 0, fundidoSalida: 0 });
  ponerClip(clip, pistaId);
}
const TEXTOS = [
  { nombre: 'Título', ayuda: 'grande, entra palabra por palabra', clip: { texto: 'TU TÍTULO AQUÍ', fuente: 'Arial Black', tam: 120, peso: 900, mayusculas: true, sombra: true, y: 0.28, animarPor: 'palabra', entrada: { tipo: 'pop', dur: 0.45 }, salida: { tipo: 'fundido', dur: 0.25 } } },
  { nombre: 'Subtítulo', ayuda: 'frase que sube', clip: { texto: 'Escribe aquí tu frase', fuente: 'Segoe UI', tam: 64, peso: 600, sombra: true, y: 0.72, animarPor: 'palabra', entrada: { tipo: 'subir', dur: 0.35 }, salida: { tipo: 'fundido', dur: 0.25 } } },
  { nombre: 'Elegante', ayuda: 'serif en cursiva, letra por letra', clip: { texto: 'Elegante', fuente: 'Georgia', cursiva: true, peso: 400, tam: 220, color: '#8fc0ff', y: 0.24, animarPor: 'letra', entrada: { tipo: 'desenfoque', dur: 0.6 }, salida: { tipo: 'fundido', dur: 0.3 } } },
  { nombre: 'ETIQUETA', ayuda: 'con fondo de color', clip: { texto: 'NUEVO', fuente: 'Bahnschrift', tam: 56, peso: 700, fondo: true, colorFondo: '#ff6a3d', color: '#160a05', y: 0.14, entrada: { tipo: 'izquierda', dur: 0.35 }, salida: { tipo: 'fundido', dur: 0.2 } } },
  { nombre: 'hecho a mano', ayuda: 'manuscrita, se descubre', clip: { texto: 'hecho a mano', fuente: 'Segoe Script', tam: 96, peso: 400, rot: -4, sombra: true, entrada: { tipo: 'barrido', dur: 0.7 }, salida: { tipo: 'fundido', dur: 0.3 } } },
  { nombre: '10x', ayuda: 'número gigante', clip: { texto: '10x', fuente: 'Impact', tam: 340, peso: 400, color: '#ffd089', sombra: true, entrada: { tipo: 'zoom', dur: 0.4 }, salida: { tipo: 'fundido', dur: 0.2 } } },
];
const FORMAS = [
  { nombre: 'Rectángulo', clip: { forma: 'rect', ancho: 0.6, alto: 0.1, color: '#ff6a3d', radio: 24, entrada: { tipo: 'zoom', dur: 0.3 } } },
  { nombre: 'Círculo', clip: { forma: 'circulo', ancho: 0.3, redondo: true, color: '#ffd089', entrada: { tipo: 'pop', dur: 0.4 } } },
  { nombre: 'Línea', clip: { forma: 'rect', ancho: 0.5, alto: 0.005, color: '#ffffff', y: 0.6, entrada: { tipo: 'barrido', dur: 0.5 } } },
  { nombre: 'Oscurecer todo el fondo', clip: { forma: 'rect', ancho: 1, alto: 1, color: '#000000', opacidad: 0.45, entrada: { tipo: 'fundido', dur: 0.3 }, salida: { tipo: 'fundido', dur: 0.3 } } },
  { nombre: 'Franja de abajo', clip: { forma: 'rect', ancho: 1, alto: 0.22, y: 0.89, color: '#000000', opacidad: 0.6, entrada: { tipo: 'subir', dur: 0.3 } } },
];
function pintarPlantillas() {
  for (const t of TEXTOS) {
    const b = crear('div', 'plantilla');
    const m = crear('div', '', t.nombre);
    Object.assign(m.style, { fontFamily: `"${t.clip.fuente}"`, fontWeight: t.clip.peso, fontStyle: t.clip.cursiva ? 'italic' : 'normal', fontSize: '20px', color: t.clip.fondo ? t.clip.color : (t.clip.color || '#fff') });
    if (t.clip.fondo) Object.assign(m.style, { background: t.clip.colorFondo, padding: '2px 10px', borderRadius: '6px', display: 'inline-block' });
    const caja = crear('div'); caja.append(m, crear('small', '', t.ayuda)); b.append(caja);
    b.addEventListener('click', () => ponerClip({ id: nuevoId(), tipo: 'texto', inicio: redondear(aCuadro(E.t)), duracion: 3, x: 0.5, y: 0.5, escala: 1, color: '#ffffff', anchoMax: 0.86, ...structuredClone(t.clip) }));
    $('listaTextos').append(b);
  }
  for (const f of FORMAS) {
    const b = crear('div', 'plantilla', f.nombre);
    b.addEventListener('click', () => {
      const clip = { id: nuevoId(), tipo: 'forma', inicio: redondear(aCuadro(E.t)), duracion: 3, x: 0.5, y: 0.5, escala: 1, ...structuredClone(f.clip) };
      if (clip.redondo) { clip.alto = redondear(clip.ancho * E.proyecto.ancho / E.proyecto.alto); delete clip.redondo; }
      ponerClip(clip);
    });
    $('listaFormas').append(b);
  }
}
function activarPestana(nombre) {
  for (const b of $('pestanas').children) b.classList.toggle('activa', b.dataset.pestana === nombre);
  for (const s of document.querySelectorAll('.pestana')) s.classList.toggle('activa', s.id === 'p-' + nombre);
}
$('pestanas').addEventListener('click', (e) => { if (e.target.dataset.pestana) activarPestana(e.target.dataset.pestana); });

// ---------- pedidos para Claude ----------
function pintarPedidos() {
  const lista = $('listaPedidos'); lista.textContent = '';
  const pedidos = [...E.proyecto.pedidos].sort((a, b) => a.t - b.t);
  for (const p of pedidos) {
    const el = crear('div', 'pedido' + (p.hecho ? ' hecho' : ''));
    const tiempo = crear('span', 'tiempo', relojCorto(p.t)); tiempo.title = 'Ir a este momento';
    tiempo.addEventListener('click', () => irA(p.t));
    const hecho = crear('button', '', p.hecho ? '↺' : '✓'); hecho.title = p.hecho ? 'Marcar como pendiente' : 'Marcar como hecho';
    hecho.addEventListener('click', () => { p.hecho = !p.hecho; cambio({ inspector: false }); pintarPedidos(); });
    const quitar = crear('button', '', '×'); quitar.title = 'Borrar pedido';
    quitar.addEventListener('click', () => { E.proyecto.pedidos = E.proyecto.pedidos.filter((x) => x !== p); cambio({ inspector: false }); pintarPedidos(); });
    const botones = crear('span'); botones.append(hecho, quitar);
    el.append(tiempo, crear('span', 'cuerpoPedido', p.texto), botones);
    lista.append(el);
  }
}
$('btnPedido').addEventListener('click', () => {
  const texto = $('textoPedido').value.trim(); if (!texto) return;
  E.proyecto.pedidos.push({ id: nuevoId(), t: redondear(E.t), texto, hecho: false });
  $('textoPedido').value = '';
  cambio({ inspector: false }); pintarPedidos();
});

// ---------- inspector ----------
const leer = (obj, ruta) => ruta.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
function escribir(obj, ruta, v) {
  const ks = ruta.split('.'); let o = obj;
  for (const k of ks.slice(0, -1)) { if (o[k] == null || typeof o[k] !== 'object') o[k] = {}; o = o[k]; }
  o[ks.at(-1)] = v;
}
function campo(cont, obj, d) {
  const fila = crear('div', 'campo' + (d.t === 'area' ? ' ancho' : ''));
  if (d.t !== 'area') fila.append(crear('span', '', d.e));
  const f = d.f || 1;
  const valor = () => { const v = leer(obj, d.r); return v === undefined || v === null ? d.pd : v; };
  const poner = (v, fin) => { escribir(obj, d.r, v); if (fin) cambio({ inspector: !!d.repinta }); else cambioLigero(); if (fin && d.luego) d.luego(); };
  const num = (txt) => { let v = parseFloat(String(txt).replace(',', '.')); if (!isFinite(v)) return null; if (d.min !== undefined) v = Math.max(d.min, v); if (d.max !== undefined) v = Math.min(d.max, v); return redondear(v / f); };
  const mostrar = (v) => Math.round((v ?? 0) * f * 100) / 100;
  if (d.t === 'num' || d.t === 'rango') {
    const n = crear('input'); n.type = 'number'; n.step = d.paso ?? 1; n.value = mostrar(valor());
    if (d.min !== undefined) n.min = d.min; if (d.max !== undefined) n.max = d.max;
    n.addEventListener('input', () => { const v = num(n.value); if (v !== null) { poner(v, false); if (r) r.value = mostrar(v); } });
    n.addEventListener('change', () => { const v = num(n.value); if (v !== null) { n.value = mostrar(v); poner(v, true); } });
    let r = null;
    if (d.t === 'rango') {
      r = crear('input'); r.type = 'range'; r.min = d.min; r.max = d.max; r.step = d.paso ?? 1; r.value = mostrar(valor());
      r.addEventListener('input', () => { const v = num(r.value); n.value = mostrar(v); poner(v, false); });
      r.addEventListener('change', () => poner(num(r.value), true));
      const doble = crear('div', 'doble'); doble.append(r, n); fila.append(doble);
    } else fila.append(n);
  } else if (d.t === 'color') {
    const c = crear('input'); c.type = 'color'; c.value = valor() || '#ffffff';
    c.addEventListener('input', () => poner(c.value, false)); c.addEventListener('change', () => poner(c.value, true));
    fila.append(c);
  } else if (d.t === 'sel') {
    const s = crear('select');
    for (const [v, e] of d.op) { const o = crear('option', '', e); o.value = v; s.append(o); }
    s.value = String(valor());
    s.addEventListener('change', () => poner(d.numero ? Number(s.value) : s.value, true));
    fila.append(s);
  } else if (d.t === 'chk') {
    const c = crear('input'); c.type = 'checkbox'; c.checked = !!valor();
    c.addEventListener('change', () => poner(c.checked, true));
    fila.append(c);
  } else if (d.t === 'texto' || d.t === 'area') {
    const a = crear(d.t === 'area' ? 'textarea' : 'input'); if (d.t === 'area') a.rows = 3; else a.type = 'text';
    a.value = valor() ?? '';
    a.addEventListener('input', () => poner(a.value, false)); a.addEventListener('change', () => poner(a.value, true));
    fila.append(a);
  }
  cont.append(fila);
}
function seccion(cont, titulo, obj, campos) {
  cont.append(crear('h3', '', titulo));
  for (const d of campos) campo(cont, obj, d);
}
const C_TIEMPO = [
  { r: 'inicio', e: 'Empieza (s)', t: 'num', paso: 0.1, min: 0 },
  { r: 'duracion', e: 'Dura (s)', t: 'num', paso: 0.1, min: 0.1 },
];
const C_POSICION = [
  { r: 'x', e: 'Horizontal', t: 'rango', f: 100, min: -20, max: 120, pd: 0.5 },
  { r: 'y', e: 'Vertical', t: 'rango', f: 100, min: -20, max: 120, pd: 0.5 },
  { r: 'escala', e: 'Tamaño %', t: 'rango', f: 100, min: 5, max: 400, pd: 1 },
  { r: 'rot', e: 'Giro °', t: 'rango', min: -180, max: 180, pd: 0 },
  { r: 'opacidad', e: 'Opacidad %', t: 'rango', f: 100, min: 0, max: 100, pd: 1 },
  { r: 'mezcla', e: 'Mezcla', t: 'sel', pd: 'normal', op: [['normal', 'Normal'], ['screen', 'Aclarar (screen)'], ['multiply', 'Oscurecer (multiply)'], ['overlay', 'Superponer'], ['soft-light', 'Luz suave'], ['difference', 'Diferencia']] },
];
const C_ANIMACION = [
  { r: 'entrada.tipo', e: 'Al entrar', t: 'sel', pd: 'ninguno', op: EFECTOS },
  { r: 'entrada.dur', e: 'Duración (s)', t: 'num', paso: 0.05, min: 0.05, max: 5, pd: 0.4 },
  { r: 'salida.tipo', e: 'Al salir', t: 'sel', pd: 'ninguno', op: EFECTOS },
  { r: 'salida.dur', e: 'Duración (s)', t: 'num', paso: 0.05, min: 0.05, max: 5, pd: 0.3 },
];
const C_CAMARA = [
  { r: 'zoom.de', e: 'Zoom inicial %', t: 'rango', f: 100, min: 50, max: 250, pd: 1 },
  { r: 'zoom.a', e: 'Zoom final %', t: 'rango', f: 100, min: 50, max: 250, pd: 1 },
];
const C_COLOR = [
  { r: 'filtro.brillo', e: 'Brillo %', t: 'rango', f: 100, min: 0, max: 200, pd: 1 },
  { r: 'filtro.contraste', e: 'Contraste %', t: 'rango', f: 100, min: 0, max: 200, pd: 1 },
  { r: 'filtro.saturacion', e: 'Color %', t: 'rango', f: 100, min: 0, max: 200, pd: 1 },
  { r: 'filtro.desenfoque', e: 'Desenfoque', t: 'rango', min: 0, max: 60, pd: 0 },
];
const C_AJUSTE = { r: 'ajuste', e: 'Encaje', t: 'sel', pd: 'cubrir', op: [['cubrir', 'Llenar la pantalla'], ['contener', 'Verse completo'], ['original', 'Tamaño real']] };

function pintarInspector() {
  const cont = $('inspector'); cont.textContent = '';
  const clip = E.sel && porId(E.sel);
  if (!clip) return pintarInspectorProyecto(cont);
  const nombres = { video: 'VIDEO', imagen: 'IMAGEN', texto: 'TEXTO', forma: 'FORMA', audio: 'SONIDO' };
  $('tituloInspector').textContent = nombres[clip.tipo] + (clip.archivo ? ' · ' + clip.archivo : '');
  if (clip.tipo === 'texto') {
    const fuentes = E.fuentes.map((f) => [f, f]);
    if (clip.fuente && !E.fuentes.includes(clip.fuente)) fuentes.unshift([clip.fuente, clip.fuente]);
    seccion(cont, 'Texto', clip, [
      { r: 'texto', t: 'area' },
      { r: 'fuente', e: 'Letra', t: 'sel', pd: 'Segoe UI', op: fuentes },
      { r: 'tam', e: 'Tamaño', t: 'rango', min: 10, max: 600, pd: 80 },
      { r: 'peso', e: 'Grosor', t: 'sel', numero: true, pd: 700, op: [[300, 'Fina'], [400, 'Normal'], [600, 'Semi negrita'], [700, 'Negrita'], [900, 'Extra negrita']] },
      { r: 'color', e: 'Color', t: 'color', pd: '#ffffff' },
      { r: 'alinear', e: 'Alineación', t: 'sel', pd: 'center', op: [['left', 'Izquierda'], ['center', 'Centro'], ['right', 'Derecha']] },
      { r: 'mayusculas', e: 'MAYÚSCULAS', t: 'chk' },
      { r: 'cursiva', e: 'Cursiva', t: 'chk' },
      { r: 'espaciado', e: 'Espacio letras', t: 'rango', f: 100, min: -10, max: 60, pd: 0 },
      { r: 'interlineado', e: 'Entre líneas', t: 'rango', f: 100, min: 70, max: 220, pd: 1.1 },
      { r: 'anchoMax', e: 'Ancho máx. %', t: 'rango', f: 100, min: 10, max: 100, pd: 0.86 },
      { r: 'sombra', e: 'Sombra', t: 'chk' },
      { r: 'contorno', e: 'Contorno', t: 'rango', min: 0, max: 30, pd: 0 },
      { r: 'colorContorno', e: 'Color contorno', t: 'color', pd: '#000000' },
      { r: 'fondo', e: 'Fondo', t: 'chk' },
      { r: 'colorFondo', e: 'Color fondo', t: 'color', pd: '#000000' },
    ]);
    seccion(cont, 'Animación', clip, [
      { r: 'animarPor', e: 'Aparece', t: 'sel', pd: 'bloque', op: [['bloque', 'Todo junto'], ['palabra', 'Palabra por palabra'], ['letra', 'Letra por letra']] },
      ...C_ANIMACION,
    ]);
    seccion(cont, 'Posición', clip, C_POSICION);
  } else if (clip.tipo === 'video' || clip.tipo === 'imagen') {
    if (clip.tipo === 'video') seccion(cont, 'Sonido y velocidad', clip, [
      { r: 'volumen', e: 'Volumen %', t: 'rango', f: 100, min: 0, max: 200, pd: 1 },
      { r: 'silenciar', e: 'Sin sonido', t: 'chk' },
      { r: 'velocidad', e: 'Velocidad', t: 'sel', numero: true, pd: 1, op: [[0.25, '0.25× (muy lento)'], [0.5, '0.5× (lento)'], [0.75, '0.75×'], [1, 'Normal'], [1.25, '1.25×'], [1.5, '1.5×'], [2, '2× (rápido)'], [4, '4×']] },
    ]);
    seccion(cont, 'Encuadre', clip, [C_AJUSTE, ...C_POSICION]);
    seccion(cont, 'Movimiento de cámara', clip, C_CAMARA);
    seccion(cont, 'Animación', clip, C_ANIMACION);
    seccion(cont, 'Color', clip, C_COLOR);
  } else if (clip.tipo === 'forma') {
    seccion(cont, 'Forma', clip, [
      { r: 'forma', e: 'Tipo', t: 'sel', pd: 'rect', op: [['rect', 'Rectángulo'], ['circulo', 'Círculo / óvalo']] },
      { r: 'ancho', e: 'Ancho %', t: 'rango', f: 100, min: 0.2, max: 100, paso: 0.1, pd: 0.5 },
      { r: 'alto', e: 'Alto %', t: 'rango', f: 100, min: 0.2, max: 100, paso: 0.1, pd: 0.1 },
      { r: 'color', e: 'Color', t: 'color', pd: '#ffffff' },
      { r: 'radio', e: 'Esquinas', t: 'rango', min: 0, max: 300, pd: 0 },
      { r: 'borde', e: 'Borde', t: 'rango', min: 0, max: 40, pd: 0 },
      { r: 'colorBorde', e: 'Color borde', t: 'color', pd: '#ffffff' },
    ]);
    seccion(cont, 'Posición', clip, C_POSICION);
    seccion(cont, 'Animación', clip, C_ANIMACION);
  } else if (clip.tipo === 'audio') {
    seccion(cont, 'Sonido', clip, [
      { r: 'volumen', e: 'Volumen %', t: 'rango', f: 100, min: 0, max: 200, pd: 1 },
      { r: 'fundidoEntrada', e: 'Sube en (s)', t: 'num', paso: 0.1, min: 0, max: 20, pd: 0 },
      { r: 'fundidoSalida', e: 'Baja en (s)', t: 'num', paso: 0.1, min: 0, max: 20, pd: 0 },
    ]);
  }
  seccion(cont, 'Tiempo', clip, C_TIEMPO);
}
const FORMATOS = [['9:16', 1080, 1920, 'Reel'], ['16:9', 1920, 1080, 'YouTube'], ['1:1', 1080, 1080, 'Cuadrado'], ['4:5', 1080, 1350, 'Post']];
function pintarInspectorProyecto(cont) {
  const P = E.proyecto;
  $('tituloInspector').textContent = 'PROYECTO';
  seccion(cont, 'Nombre del video', P, [{ r: 'nombre', t: 'area' }]);
  cont.append(crear('h3', '', 'Formato'));
  const fila = crear('div', 'formatos');
  for (const [nombre, w, h, uso] of FORMATOS) {
    const b = crear('button', 'boton' + (P.ancho === w && P.alto === h ? ' activo' : ''), nombre); b.title = `${uso} · ${w}×${h}`;
    b.addEventListener('click', () => { P.ancho = w; P.alto = h; cambio(); ajustarVista(); });
    fila.append(b);
  }
  cont.append(fila);
  for (const d of [
    { r: 'fps', e: 'Cuadros/seg', t: 'sel', numero: true, pd: 30, op: [[24, '24'], [25, '25'], [30, '30'], [60, '60']], luego: ajustarVista },
    { r: 'fondo', e: 'Color de fondo', t: 'color', pd: '#000000' },
    { r: 'normalizar', e: 'Nivelar volumen', t: 'chk', pd: true },
  ]) campo(cont, P, d);
  cont.append(crear('p', 'nota', 'Toca cualquier elemento del video o de la línea de tiempo para cambiar sus ajustes aquí.'));
  cont.append(crear('h3', '', 'Carpetas'));
  for (const [texto, cual] of [['Abrir videos exportados', 'exportados'], ['Abrir carpeta de archivos', 'media']]) {
    const b = crear('button', 'boton', texto); b.style.cssText = 'width:100%;margin-bottom:6px';
    b.addEventListener('click', () => api(`/api/abrir-carpeta?${q()}&cual=${cual}`, { method: 'POST' }));
    cont.append(b);
  }
}

// ---------- línea de tiempo ----------
const ICONOS = {
  ojo: '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  sonido: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M17 9a4 4 0 0 1 0 6"/></svg>',
  candado: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
};
const ondas = new Map();
function pedirOnda(archivo) {
  if (!ondas.has(archivo)) ondas.set(archivo, api(`/api/onda?${q()}&archivo=${encodeURIComponent(archivo)}`).catch(() => null));
  return ondas.get(archivo);
}
async function dibujarOnda(lienzo, clip, alto) {
  const datos = await pedirOnda(clip.archivo);
  if (!datos || !lienzo.isConnected) return;
  const w = Math.max(1, Math.min(3000, Math.round(clip.duracion * E.pxs)));
  lienzo.width = w; lienzo.height = alto;
  const g = lienzo.getContext('2d'); g.fillStyle = '#fff';
  const vel = clip.tipo === 'video' ? (clip.velocidad || 1) : 1, medio = clip.tipo === 'video' ? alto * 0.68 : alto / 2, amp = clip.tipo === 'video' ? alto * 0.28 : alto * 0.46;
  for (let x = 0; x < w; x++) {
    const v = datos.picos[Math.floor(((clip.desde || 0) + (x / w) * clip.duracion * vel) * datos.porSeg)] || 0;
    const h = Math.max(1, v * amp * 2);
    g.fillRect(x, medio - h / 2, 1, h);
  }
}
function etiquetaClip(c) {
  if (c.tipo === 'texto') return String(c.texto).replace(/\s+/g, ' ');
  if (c.tipo === 'forma') return c.forma === 'circulo' ? 'Círculo' : 'Forma';
  return c.archivo;
}
function pintarLinea() {
  const P = E.proyecto, dur = duracionProyecto(P), carril = $('carril');
  const ancho = Math.max(carril.clientWidth, (dur + 6) * E.pxs);
  $('contenido').style.width = ancho + 'px';

  // regla
  const regla = $('regla'); regla.textContent = '';
  const paso = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120].find((s) => s * E.pxs >= 70) || 300;
  for (let i = 0; i * paso * E.pxs < ancho; i++) {
    const t = i * paso;
    const m = crear('div', 'marca-t', paso < 1 ? `${relojCorto(t)}.${Math.round((t % 1) * 10)}` : relojCorto(t));
    m.style.left = t * E.pxs + 'px'; regla.append(m);
  }
  for (const pd of P.pedidos) if (!pd.hecho) { const m = crear('div', 'marca-pedido'); m.style.left = pd.t * E.pxs + 'px'; m.title = pd.texto; regla.append(m); }

  // pistas
  const cabezas = $('cabezas'), filas = $('filas');
  cabezas.textContent = ''; filas.textContent = '';
  for (const pista of P.pistas) {
    const alto = pista.tipo === 'audio' ? 46 : 36;
    const cab = crear('div', 'cabeza'); cab.style.height = alto + 'px';
    cab.append(crear('span', 'id', pista.id), crear('span', 'nom', pista.nombre || ''));
    const boton = (icono, clave, encendido, apagado) => {
      const b = crear('button', pista[clave] ? 'encendido' : ''); b.innerHTML = ICONOS[icono]; b.title = pista[clave] ? apagado : encendido;
      b.addEventListener('click', () => { pista[clave] = !pista[clave]; cambio({ inspector: false }); });
      cab.append(b);
    };
    if (pista.tipo === 'visual') boton('ojo', 'oculta', 'Ocultar esta pista', 'Mostrar esta pista');
    boton('sonido', 'silenciada', 'Silenciar esta pista', 'Activar el sonido de esta pista');
    boton('candado', 'bloqueada', 'Bloquear esta pista', 'Desbloquear esta pista');
    const clips = P.clips.filter((c) => c.pista === pista.id);
    if (!clips.length && P.pistas.filter((x) => x.tipo === pista.tipo).length > 1) {
      const b = crear('button', '', '×'); b.title = 'Quitar esta pista vacía';
      b.addEventListener('click', () => { P.pistas = P.pistas.filter((x) => x !== pista); cambio({ inspector: false }); });
      cab.append(b);
    }
    cabezas.append(cab);

    const fila = crear('div', 'fila ' + pista.tipo + (pista.bloqueada ? ' bloqueada' : '')); fila.style.height = alto + 'px'; fila.dataset.pista = pista.id;
    if (pista.oculta || (pista.tipo === 'audio' && pista.silenciada)) fila.style.opacity = 0.4;
    for (const c of clips) {
      const el = crear('div', 'tclip ' + c.tipo + (c.id === E.sel ? ' elegido' : '')); el.dataset.id = c.id;
      el.style.left = c.inicio * E.pxs + 'px'; el.style.width = Math.max(4, c.duracion * E.pxs) + 'px';
      const conOnda = c.tipo === 'audio' || (c.tipo === 'video' && medioDe(c.archivo)?.tieneAudio && !c.silenciar);
      if (conOnda) { const lz = crear('canvas'); el.append(lz); dibujarOnda(lz, c, alto - 6); }
      el.append(crear('span', 'etiqueta', etiquetaClip(c)), crear('i', 'borde-i'), crear('i', 'borde-d'));
      fila.append(el);
    }
    filas.append(fila);
  }
  pintarCursor();
}
const tiempoEn = (e) => Math.max(0, (e.clientX - $('contenido').getBoundingClientRect().left) / E.pxs);
function iman(t, propio) {
  const umbral = 7 / E.pxs; let mejor = null, d = umbral;
  const puntos = [0, E.t];
  for (const c of E.proyecto.clips) if (c !== propio) puntos.push(c.inicio, c.inicio + c.duracion);
  for (const p of puntos) if (Math.abs(p - t) < d) { d = Math.abs(p - t); mejor = p; }
  return mejor;
}
$('contenido').addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  const el = e.target.closest('.tclip');
  if (!el) {
    if (!e.target.closest('.regla')) seleccionar(null);
    irA(aCuadro(tiempoEn(e)));
    arrastrar((ev) => irA(aCuadro(tiempoEn(ev))));
    return;
  }
  const clip = porId(el.dataset.id);
  seleccionar(clip.id);
  if (pistaDe(clip)?.bloqueada) return;
  const modo = e.target.classList.contains('borde-i') ? 'izq' : e.target.classList.contains('borde-d') ? 'der' : 'mover';
  const o = { inicio: clip.inicio, duracion: clip.duracion, desde: clip.desde || 0, x: e.clientX };
  const conMedio = clip.tipo === 'video' || clip.tipo === 'audio';
  const vel = clip.tipo === 'video' ? (clip.velocidad || 1) : 1;
  const clase = clip.tipo === 'audio' ? 'audio' : 'visual';
  let movido = false;
  e.preventDefault();
  arrastrar((ev) => {
    const dt = (ev.clientX - o.x) / E.pxs;
    if (!movido && Math.abs(ev.clientX - o.x) < 3) return;
    movido = true;
    if (modo === 'mover') {
      let ini = Math.max(0, o.inicio + dt);
      const a = iman(ini, clip), b = iman(ini + o.duracion, clip);
      if (a !== null) ini = a; else if (b !== null) ini = Math.max(0, b - o.duracion);
      clip.inicio = redondear(ini);
      const fila = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.fila');
      const pista = fila && E.proyecto.pistas.find((p) => p.id === fila.dataset.pista);
      if (pista && pista.tipo === clase && !pista.bloqueada) clip.pista = pista.id;
    } else if (modo === 'izq') {
      let ini = o.inicio + dt;
      const a = iman(ini, clip); if (a !== null) ini = a;
      let min = 0; if (conMedio) min = Math.max(0, o.inicio - o.desde / vel);
      ini = Math.min(Math.max(ini, min), o.inicio + o.duracion - 0.1);
      clip.inicio = redondear(ini); clip.duracion = redondear(o.duracion - (ini - o.inicio));
      if (conMedio) clip.desde = redondear(o.desde + (ini - o.inicio) * vel);
    } else {
      let fin = o.inicio + o.duracion + dt;
      const a = iman(fin, clip); if (a !== null) fin = a;
      let durMax = Infinity; if (conMedio && clip.durOriginal) durMax = (clip.durOriginal - o.desde) / vel;
      clip.duracion = redondear(Math.min(Math.max(0.1, fin - o.inicio), durMax));
    }
    cambioLigero();
  }, () => { if (movido) cambio(); });
});
$('carril').addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('application/x-ditaen-medio')) e.preventDefault(); });
$('carril').addEventListener('drop', (e) => {
  const m = medioDe(e.dataTransfer.getData('application/x-ditaen-medio'));
  if (!m) return;
  e.stopPropagation(); e.preventDefault();
  const t = iman(tiempoEn(e), null) ?? tiempoEn(e);
  agregarMedio(m, t, document.elementFromPoint(e.clientX, e.clientY)?.closest('.fila')?.dataset.pista);
});
function ponerZoom(pxs, ancla) {
  const carril = $('carril');
  const xAncla = ancla ?? carril.clientWidth / 2, tAncla = (carril.scrollLeft + xAncla) / E.pxs;
  E.pxs = Math.max(10, Math.min(400, pxs));
  $('zoomLinea').value = E.pxs;
  pintarLinea();
  carril.scrollLeft = Math.max(0, tAncla * E.pxs - xAncla);
}
$('zoomLinea').addEventListener('input', (e) => ponerZoom(Number(e.target.value)));
$('carril').addEventListener('wheel', (e) => {
  if (!e.ctrlKey) return;
  e.preventDefault();
  ponerZoom(E.pxs * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX - $('carril').getBoundingClientRect().left);
}, { passive: false });
new ResizeObserver(() => E.proyecto && pintarLinea()).observe($('carril'));

// ---------- acciones ----------
function cortar() {
  const t = aCuadro(E.t), P = E.proyecto;
  const candidatos = E.sel ? [porId(E.sel)] : P.clips.filter((c) => !pistaDe(c)?.bloqueada);
  let hecho = false;
  for (const c of candidatos) {
    if (!c || t <= c.inicio + 0.03 || t >= c.inicio + c.duracion - 0.03) continue;
    const vel = c.tipo === 'video' ? (c.velocidad || 1) : 1, izq = t - c.inicio;
    const der = { ...structuredClone(c), id: nuevoId(), inicio: redondear(t), duracion: redondear(c.duracion - izq) };
    if (c.desde !== undefined) der.desde = redondear(c.desde + izq * vel);
    delete der.entrada; if (c.tipo === 'audio') der.fundidoEntrada = 0;
    c.duracion = redondear(izq); delete c.salida; if (c.tipo === 'audio') c.fundidoSalida = 0;
    P.clips.push(der); hecho = true;
  }
  if (hecho) cambio();
}
function duplicar() {
  const c = E.sel && porId(E.sel); if (!c) return;
  const copia = { ...structuredClone(c), id: nuevoId(), inicio: redondear(c.inicio + c.duracion) };
  E.proyecto.clips.push(copia); E.sel = copia.id; cambio(); pintarBotones();
}
function borrar() {
  if (!E.sel) return;
  E.proyecto.clips = E.proyecto.clips.filter((c) => c.id !== E.sel);
  E.sel = null; cambio(); pintarBotones();
}
$('btnCortar').addEventListener('click', cortar);
$('btnDuplicar').addEventListener('click', duplicar);
$('btnBorrar').addEventListener('click', borrar);
$('btnPistaVisual').addEventListener('click', () => { nuevaPista('visual'); cambio({ inspector: false }); });
$('btnPistaAudio').addEventListener('click', () => { nuevaPista('audio'); cambio({ inspector: false }); });
$('btnDeshacer').addEventListener('click', () => viajar(-1));
$('btnRehacer').addEventListener('click', () => viajar(1));
$('btnPlay').addEventListener('click', () => (E.reproduciendo ? pausar() : reproducir()));
$('btnInicio').addEventListener('click', () => irA(0));
$('selProyecto').addEventListener('change', (e) => abrir(e.target.value));
$('btnNuevo').addEventListener('click', async () => {
  const nombre = await pedirTexto('Proyecto nuevo', 'Escribe el nombre del video que vas a editar.'); if (!nombre) return;
  try {
    const { carpeta } = await api('/api/proyectos', { method: 'POST', body: JSON.stringify({ nombre }) });
    await abrir(carpeta); await pintarProyectos();
  } catch (e) { modal('No se pudo crear', e.message, null, [['Cerrar', cerrarModal, true]]); }
});
window.addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea, select') && !(e.target.type === 'range')) return;
  if (!$('modal').hidden) return;
  const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  if (k === ' ') { e.preventDefault(); E.reproduciendo ? pausar() : reproducir(); }
  else if (ctrl && k === 'z' && !e.shiftKey) { e.preventDefault(); viajar(-1); }
  else if (ctrl && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); viajar(1); }
  else if (ctrl && k === 'd') { e.preventDefault(); duplicar(); }
  else if (k === 'delete' || k === 'backspace') { e.preventDefault(); borrar(); }
  else if (k === 's' && !ctrl) cortar();
  else if (k === 'arrowleft') { e.preventDefault(); irA(aCuadro(E.t - (e.shiftKey ? 1 : 1 / fps()))); }
  else if (k === 'arrowright') { e.preventDefault(); irA(aCuadro(E.t + (e.shiftKey ? 1 : 1 / fps()))); }
  else if (k === 'home') irA(0);
  else if (k === 'end') irA(duracionProyecto(E.proyecto));
  else if (k === 'escape') seleccionar(null);
});

// ---------- exportar ----------
function modal(titulo, texto, progreso, botones) {
  $('modal').hidden = false;
  $('modalTitulo').textContent = titulo; $('modalTexto').textContent = texto;
  $('modalBarra').parentElement.hidden = progreso === null;
  $('modalBarra').style.width = Math.round((progreso || 0) * 100) + '%';
  $('modalEntrada').hidden = true;
  const acc = $('modalAcciones'); acc.textContent = '';
  for (const [nombre, accion, primario] of botones) { const b = crear('button', 'boton' + (primario ? ' primario' : ''), nombre); b.addEventListener('click', accion); acc.append(b); }
}
const cerrarModal = () => { $('modal').hidden = true; };
// Pregunta un texto corto (reemplaza a la ventanita del navegador, que no existe en la aplicación).
function pedirTexto(titulo, ayuda) {
  return new Promise((resolver) => {
    const fin = (v) => { cerrarModal(); resolver(v); };
    modal(titulo, ayuda, null, [['Cancelar', () => fin(null)], ['Crear', () => fin(entrada.value.trim() || null), true]]);
    const entrada = $('modalEntrada'); entrada.hidden = false; entrada.value = '';
    entrada.onkeydown = (e) => { if (e.key === 'Enter') fin(entrada.value.trim() || null); if (e.key === 'Escape') fin(null); };
    setTimeout(() => entrada.focus(), 30);
  });
}
$('btnExportar').addEventListener('click', async () => {
  pausar();
  if (duracionProyecto(E.proyecto) <= 0) return modal('No hay nada que exportar', 'Pon primero un video, texto o sonido en la línea de tiempo.', null, [['Entendido', cerrarModal, true]]);
  await guardarYa();
  const r = await api('/api/exportar?' + q(), { method: 'POST' }).catch((e) => ({ error: e.message }));
  if (r.error) return modal('No se pudo exportar', r.error, null, [['Cerrar', cerrarModal, true]]);
  const cancelar = [['Cancelar', () => api('/api/exportar/cancelar', { method: 'POST' })]];
  modal('Exportando el video…', 'Preparando…', 0, cancelar);
  const revisar = async () => {
    const s = await api('/api/exportar/estado').catch(() => ({ estado: 'error', error: 'Se perdió la conexión con el programa' }));
    if (s.estado === 'dibujando') modal('Exportando el video…', s.total ? `Dibujando el cuadro ${s.cuadro} de ${s.total}` : 'Preparando…', s.total ? 0.95 * s.cuadro / s.total : 0, cancelar);
    else if (s.estado === 'audio') modal('Exportando el video…', 'Mezclando el sonido…', 0.97, []);
    else if (s.estado === 'listo') return modal('¡Video listo!', `${s.salida}\nTardó ${s.segundos} segundos. Está en la carpeta "exportados" del proyecto.`, 1, [
      ['Abrir carpeta', () => api(`/api/abrir-carpeta?${q()}&cual=exportados`, { method: 'POST' })],
      ['Ver video', () => window.open(`/m/${encodeURIComponent(E.carpeta)}/exportados/${encodeURIComponent(s.salida)}`, '_blank')],
      ['Cerrar', cerrarModal, true]]);
    else if (s.estado === 'cancelado') return cerrarModal();
    else return modal('No se pudo exportar', s.error || 'Error desconocido', null, [['Cerrar', cerrarModal, true]]);
    setTimeout(revisar, 400);
  };
  revisar();
});

// ---------- arranque ----------
async function iniciar() {
  E.fuentes = [...(await cargarFuentes()), ...FUENTES_SISTEMA];
  pintarPlantillas();
  let lista = await api('/api/proyectos');
  if (!lista.length) {
    await api('/api/proyectos', { method: 'POST', body: JSON.stringify({ nombre: 'Mi primer video' }) });
    lista = await api('/api/proyectos');
  }
  const pedido = new URLSearchParams(location.search).get('p') || localStorage.getItem('ditaen.proyecto');
  await abrir(lista.includes(pedido) ? pedido : lista[0]);
  await pintarProyectos();
  const tInicial = Number(new URLSearchParams(location.search).get('t'));
  if (tInicial > 0) irA(tInicial);
  requestAnimationFrame(bucle);
  const req =await api('/api/requisitos').catch(() => null);
  if (req && !req.ffmpeg) modal('Falta instalar ffmpeg', [
    'Ditaen Studio necesita el programa gratuito ffmpeg para leer y exportar videos.',
    'Abre "Terminal" en Windows, pega esto y pulsa Enter:', '',
    'winget install Gyan.FFmpeg', '',
    'Después cierra y vuelve a abrir Ditaen Studio.',
  ].join(String.fromCharCode(10)), null, [['Entendido', cerrarModal, true]]);
  else if (req && !req.navegador) modal('Falta Chrome o Edge', 'Para exportar videos hace falta tener instalado Google Chrome o Microsoft Edge.', null, [['Entendido', cerrarModal, true]]);
}
iniciar().catch((e) => { document.body.textContent = 'No se pudo abrir el editor: ' + e.message; });
