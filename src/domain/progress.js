/**
 * Fórmula de progreso validada §12.1
 * 100% al completar R1m. R3m es mantenimiento, no suma.
 */

export const FASES = ['no-iniciado', 'empezado', 'esquematizado', 'memorizando', 'memorizado', 'repaso-pendiente', 'completado', 'abandonado'];

/**
 * Calcula progreso de un tema (0-100)
 * @param {Object} tema - del catálogo (para libro/agrupación no afecta)
 * @param {Object} progreso - del fichero usuario { estado, abandonado, subtemas, repasos, fechas }
 * @param {Object} opts
 */
export function progresoTema(tema, progreso, opts = {}) {
  if (!progreso) return 0;
  if (progreso.abandonado) return 0; // no cuenta, pero por si se pide individual -> 0
  const estado = progreso.estado || 'no-iniciado';

  if (estado === 'no-iniciado') return 0;
  if (estado === 'abandonado') return 0;

  let base = 0;
  if (estado === 'empezado') base = 15;
  else if (estado === 'esquematizado') base = 35;
  else if (['memorizando', 'memorizado', 'repaso-pendiente', 'completado'].includes(estado)) {
    // 35% + hasta 30% por subtemas
    const totalSub = tema?.subtemas?.length ?? Object.keys(progreso.subtemas || {}).length;
    // Si plantilla tiene 0 subtemas pero usuario creó subtemas, usar los del progreso
    const total = totalSub === 0 ? 0 : totalSub;
    let pctSubtemas = 0;
    if (total === 0) {
      // sin subtemas: si está memorizado en adelante, 30%
      pctSubtemas = (estado === 'memorizando' ? 0 : 30);
      // diferencia: memorizando sin subtemas marcados => 35%, memorizado => 65% base antes de repasos
      // para memorizando, dejamos 35%
      if (estado === 'memorizando') pctSubtemas = 0;
    } else {
      const hechos = Object.values(progreso.subtemas || {}).filter(Boolean).length;
      pctSubtemas = (hechos / total) * 30;
    }
    base = 35 + pctSubtemas;

    // Repasos suman a partir de memorizado
    const repasos = progreso.repasos || {};
    // Validado: R10m, R1d, R1s, R1m suman. R3m no.
    if (repasos['r10m']?.hecho) base += 10;
    if (repasos['r1d']?.hecho) base += 10;
    if (repasos['r1s']?.hecho) base += 10;
    if (repasos['r1m']?.hecho) base += 15;
    // cap 100
    if (base > 100) base = 100;
    // Si estado es completado, forzar 100
    if (estado === 'completado') base = 100;
  }

  // Si tiene R1m hecho, mínimo 100 aunque falten subtemas? Validado 100% en R1m, así que si R1m hecho => 100
  if (progreso.repasos?.['r1m']?.hecho) base = 100;

  return Math.round(base);
}

export function progresoGlobal(temasCatalogo, progresos) {
  const activos = temasCatalogo.filter(t => {
    const p = progresos[t.id];
    return !(p?.abandonado);
  });
  if (activos.length === 0) return 0;
  const sum = activos.reduce((acc, t) => acc + progresoTema(t, progresos[t.id]), 0);
  return Math.round(sum / activos.length);
}

export function estadoDerivado(tema, progreso) {
  if (!progreso || progreso.abandonado) return progreso?.abandonado ? 'abandonado' : 'no-iniciado';
  if (progreso.estado === 'abandonado' || progreso.abandonado) return 'abandonado';
  if (progreso.repasos?.['r1m']?.hecho) return 'completado';
  if (progreso.estado === 'completado') return 'completado';
  if (progreso.repasos && Object.values(progreso.repasos).some(r => r.previsto)) {
    // si tiene repasos pendientes y ya está memorizado — r3m y su cadena r3m_2, r3m_3... son mantenimiento, no cuentan como pendiente
    const pendientes = Object.entries(progreso.repasos).filter(([k, v]) => !v.hecho && !k.startsWith('r3m'));
    if (pendientes.length > 0 && ['memorizado', 'repaso-pendiente'].includes(progreso.estado)) return 'repaso-pendiente';
  }
  return progreso.estado || 'no-iniciado';
}

export function etiquetaEstado(estado) {
  const map = {
    'no-iniciado': 'No iniciado',
    'empezado': 'Empezado',
    'esquematizado': 'Esquematizado',
    'memorizando': 'Memorizando',
    'memorizado': 'Memorizado',
    'repaso-pendiente': 'Repaso pendiente',
    'completado': 'Completado',
    'abandonado': 'Abandonado'
  };
  return map[estado] || estado;
}
