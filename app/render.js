// Página que usa la exportación: dibuja el proyecto cuadro a cuadro.
import { crearMotor, cargarFuentes } from './motor.js';

try {
  const p = new URLSearchParams(location.search).get('p');
  const proyecto = (await (await fetch('/api/exportar/proyecto')).json())
    || (await (await fetch('/api/proyecto?p=' + encodeURIComponent(p))).json());
  await cargarFuentes();
  const motor = crearMotor(document.getElementById('escenario'), { modo: 'exacto', base: `/m/${encodeURIComponent(p)}/media/` });
  motor.cargar(proyecto);
  await motor.precargar();
  await motor.pintar(0);
  window.irA = (t) => motor.pintar(t);
  window.listo = true;
} catch (e) {
  window.errorCarga = 'No se pudo preparar la exportación: ' + e.message;
}
