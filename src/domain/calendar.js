/**
 * Calendario - lógica de días hábiles y planificación de repasos
 * Vanilla JS, sin dependencias.
 * Validado: R10m no desplaza a hábil. Resto sí.
 */

/**
 * Normaliza fecha a YYYY-MM-DD (local, sin hora)
 */
export function toISODate(date) {
  const d = new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseISODate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

export function isWeekend(date, recurrent = { sabado: true, domingo: true }) {
  const day = date.getDay(); // 0 domingo, 6 sábado
  if (day === 6 && recurrent.sabado) return true;
  if (day === 0 && recurrent.domingo) return true;
  return false;
}

/**
 * Determina si una fecha es hábil
 * @param {Date|string} date
 * @param {Object} opts
 * @param {Set<string>} opts.festivosSet - Set de YYYY-MM-DD
 * @param {Object} opts.recurrent - { sabado, domingo }
 */
export function esHabil(date, { festivosSet = new Set(), recurrent = { sabado: true, domingo: true } } = {}) {
  const d = date instanceof Date ? date : parseISODate(date);
  if (isWeekend(d, recurrent)) return false;
  const iso = toISODate(d);
  if (festivosSet.has(iso)) return false;
  return true;
}

export function siguienteHabil(date, opts) {
  let d = date instanceof Date ? new Date(date) : parseISODate(date);
  // safety: prevent infinite loop, max 365 iterations
  for (let i = 0; i < 365; i++) {
    if (esHabil(d, opts)) return d;
    d = addDays(d, 1);
  }
  return d;
}

/**
 * Determina si un repaso es recurrente.
 * - Si tiene campo `recurrente: true` o `recurrenteInterval` → sí.
 * - Compatibilidad: r3m (3 meses) siempre es recurrente cada 3 meses.
 * - También admite `recurrente: "90d"` como string intervalo.
 */
export function esRepasoRecurrente(repaso) {
  if (!repaso) return false;
  if (repaso.recurrente === true) return true;
  if (typeof repaso.recurrente === 'string') return true;
  if (repaso.recurrenteInterval) return true;
  // Compatibilidad: r3m es mantenimiento recurrente cada 3 meses
  if (repaso.id === 'r3m') return true;
  return false;
}

/**
 * Extrae días de un offset tipo "90d" o "30d". Devuelve null si no es en días.
 */
export function parseOffsetDias(offset) {
  if (!offset || typeof offset !== 'string') return null;
  if (offset.endsWith('d')) {
    const n = parseInt(offset, 10);
    return Number.isNaN(n) ? null : n;
  }
  return null;
}

/**
 * Días del intervalo de recurrencia. Si el repaso define `recurrenteInterval` o
 * `recurrente` como string "90d", lo usa; si no, usa su propio offset en días.
 */
export function intervaloRecurrenciaDias(repaso) {
  if (!repaso) return null;
  let raw = null;
  if (typeof repaso.recurrente === 'string') raw = repaso.recurrente;
  else if (typeof repaso.recurrenteInterval === 'string') raw = repaso.recurrenteInterval;
  else if (typeof repaso.recurrenteInterval === 'number') return repaso.recurrenteInterval;
  if (raw) {
    // admite "90d" o número
    if (raw.endsWith('d')) {
      const n = parseInt(raw, 10);
      if (!Number.isNaN(n)) return n;
    }
    const n = parseInt(raw, 10);
    if (!Number.isNaN(n)) return n;
  }
  return parseOffsetDias(repaso.offset);
}

/**
 * Genera N ocurrencias de un repaso recurrente a partir de fechaMemorizado.
 * La ocurrencia 0 es fechaMemorizado + offset, la 1 es + offset + intervalo, etc.
 * Cada ocurrencia se desplaza al siguiente hábil (excepto r10m).
 * @param {string} fechaMemorizadoISO
 * @param {Object} repaso - config { id, offset, ... }
 * @param {Object} calendarioOpts - { festivosSet, recurrent }
 * @param {Object} opts - { maxOcurrencias }
 * @returns {Array} [{ n, previsto: "YYYY-MM-DD", previstoHabil: "YYYY-MM-DD", desplazado }]
 */
export function generarRecurrencias(fechaMemorizadoISO, repaso, calendarioOpts = {}, { maxOcurrencias = 48 } = {}) {
  const base = parseISODate(fechaMemorizadoISO.slice(0,10));
  if (Number.isNaN(base.getTime())) return [];
  const offsetDias = parseOffsetDias(repaso.offset);
  if (offsetDias == null) return [];
  const intervalo = intervaloRecurrenciaDias(repaso);
  if (intervalo == null || intervalo <= 0) return [];

  const es10m = repaso.id === 'r10m' || repaso.offset === '10m';
  const result = [];
  for (let n = 0; n < maxOcurrencias; n++) {
    const totalDias = offsetDias + n * intervalo;
    let previsto = addDays(base, totalDias);
    let previstoHabil = previsto;
    if (!es10m) {
      const soloFecha = new Date(previsto.getFullYear(), previsto.getMonth(), previsto.getDate());
      if (!esHabil(soloFecha, calendarioOpts)) {
        const hab = siguienteHabil(soloFecha, calendarioOpts);
        previstoHabil = hab;
      }
    }
    // Solo fecha (sin hora) para todos los repasos — usuario pidió solo día
    const previstoStr = toISODate(previsto);
    const habilStr = toISODate(previstoHabil);
    result.push({
      n,
      previsto: previstoStr,
      previstoHabil: habilStr,
      previstoHabilISO: habilStr,
      previstoISO: previstoStr,
      desplazado: previstoStr !== habilStr
    });
  }
  return result;
}

/**
 * Ocurrencias de un repaso recurrente que caen en un mes concreto.
 * @param {string} fechaMemorizadoISO
 * @param {Object} repaso
 * @param {Object} calendarioOpts
 * @param {number} year
 * @param {number} month - 0-11
 * @returns {Array} filtrado por mes
 */
export function ocurrenciasEnMes(fechaMemorizadoISO, repaso, calendarioOpts, year, month) {
  // Generamos suficientes para cubrir cualquier mes dentro de ~12 años (48 * 90d ≈ 12 años)
  const todas = generarRecurrencias(fechaMemorizadoISO, repaso, calendarioOpts, { maxOcurrencias: 48 });
  return todas.filter(o => {
    const iso = o.previstoHabil.slice(0,10);
    const [y, m] = iso.split('-').map(Number);
    return y === year && (m - 1) === month;
  });
}

/**
 * Próximas ocurrencias desde una fecha (inclusive) en adelante.
 * @param {string} fechaMemorizadoISO
 * @param {Object} repaso
 * @param {Object} calendarioOpts
 * @param {string} desdeISO - YYYY-MM-DD
 * @param {number} count - cuántas devolver
 */
export function proximasOcurrencias(fechaMemorizadoISO, repaso, calendarioOpts, desdeISO, count = 6) {
  const desde = desdeISO ? parseISODate(desdeISO.slice(0,10)) : new Date();
  const todas = generarRecurrencias(fechaMemorizadoISO, repaso, calendarioOpts, { maxOcurrencias: 48 });
  const filtradas = todas.filter(o => {
    const iso = o.previstoHabil.slice(0,10);
    return iso >= toISODate(desde);
  });
  return filtradas.slice(0, count);
}

// --- Repasos encadenados (3 meses) ---
// Cada ocurrencia a partir de la segunda se calcula a partir del hecho real de la anterior.
// Si la anterior aún no tiene hecho, se usa su previstoHabil como ancla.
// Esto permite checks individuales por ocurrencia: r3m, r3m_2, r3m_3, ...

/**
 * Clave almacenada para la ocurrencia n de un repaso recurrente.
 * n=0 -> "r3m", n=1 -> "r3m_2", n=2 -> "r3m_3", ...
 */
export function repasoKey(repasoId, n) {
  if (n === 0) return repasoId;
  return `${repasoId}_${n + 1}`;
}

/**
 * Parsea una clave de repaso encadenado.
 * @returns {{base:string, n:number}} n es 0-indexado
 */
export function parseRepasoKey(key) {
  const m = key.match(/^(.+)_(\d+)$/);
  if (!m) return { base: key, n: 0 };
  const base = m[1];
  const num = parseInt(m[2], 10);
  if (Number.isNaN(num) || num < 2) return { base: key, n: 0 };
  return { base, n: num - 1 };
}

/**
 * Genera N ocurrencias encadenadas de un repaso recurrente.
 * La ocurrencia 0 es fechaMemorizado + offset.
 * La ocurrencia n>0 es (hecho de n-1 o previstoHabil de n-1) + intervalo.
 * Cada prevista se desplaza a siguiente hábil (excepto r10m).
 * @param {string} fechaMemorizadoISO
 * @param {Object} repaso - config { id, offset, recurrenteInterval }
 * @param {(n:number)=>string|null} getHecho - devuelve YYYY-MM-DD o null para n
 * @param {Object} calendarioOpts - { festivosSet, recurrent }
 * @param {Object} opts - { maxOcurrencias }
 * @returns {Array} [{ n, key, previsto, previstoHabil, desplazado, hecho }]
 */
export function generarRecurrenciasEncadenadas(fechaMemorizadoISO, repaso, getHecho, calendarioOpts = {}, { maxOcurrencias = 48 } = {}) {
  const base = parseISODate(fechaMemorizadoISO.slice(0, 10));
  if (Number.isNaN(base.getTime())) return [];
  const offsetDias = parseOffsetDias(repaso.offset);
  if (offsetDias == null) return [];
  const intervalo = intervaloRecurrenciaDias(repaso);
  if (intervalo == null || intervalo <= 0) return [];

  const es10m = repaso.id === 'r10m' || repaso.offset === '10m';
  const result = [];
  for (let n = 0; n < maxOcurrencias; n++) {
    let previsto;
    if (n === 0) {
      previsto = addDays(base, offsetDias);
    } else {
      const prevHechoRaw = getHecho ? getHecho(n - 1) : null;
      const prevHecho = prevHechoRaw ? prevHechoRaw.slice(0, 10) : null;
      const anchorISO = prevHecho || result[n - 1].previstoHabil;
      const anchor = parseISODate(anchorISO);
      if (Number.isNaN(anchor.getTime())) return result;
      previsto = addDays(anchor, intervalo);
    }
    let previstoHabil = previsto;
    if (!es10m) {
      const soloFecha = new Date(previsto.getFullYear(), previsto.getMonth(), previsto.getDate());
      if (!esHabil(soloFecha, calendarioOpts)) {
        previstoHabil = siguienteHabil(soloFecha, calendarioOpts);
      }
    }
    const previstoStr = toISODate(previsto);
    const habilStr = toISODate(previstoHabil);
    const hechoRaw = getHecho ? getHecho(n) : null;
    const hecho = hechoRaw ? hechoRaw.slice(0, 10) : null;
    result.push({
      n,
      key: repasoKey(repaso.id, n),
      previsto: previstoStr,
      previstoHabil: habilStr,
      previstoHabilISO: habilStr,
      previstoISO: previstoStr,
      desplazado: previstoStr !== habilStr,
      hecho
    });
  }
  return result;
}

/**
 * Ocurrencias encadenadas que caen en un mes concreto.
 */
export function ocurrenciasEnMesEncadenadas(fechaMemorizadoISO, repaso, getHecho, calendarioOpts, year, month) {
  const todas = generarRecurrenciasEncadenadas(fechaMemorizadoISO, repaso, getHecho, calendarioOpts, { maxOcurrencias: 48 });
  return todas.filter(o => {
    const iso = o.previstoHabil.slice(0, 10);
    const [y, m] = iso.split('-').map(Number);
    return y === year && (m - 1) === month;
  });
}

/**
 * Próximas ocurrencias encadenadas desde una fecha (inclusive).
 */
export function proximasOcurrenciasEncadenadas(fechaMemorizadoISO, repaso, getHecho, calendarioOpts, desdeISO, count = 6) {
  const desde = desdeISO ? parseISODate(desdeISO.slice(0, 10)) : new Date();
  const desdeStr = toISODate(desde);
  const todas = generarRecurrenciasEncadenadas(fechaMemorizadoISO, repaso, getHecho, calendarioOpts, { maxOcurrencias: 48 });
  const filtradas = todas.filter(o => o.previstoHabil.slice(0, 10) >= desdeStr);
  return filtradas.slice(0, count);
}

/**
 * Calcula fechas de repasos tras memorizar un tema
 * @param {string} fechaMemorizadoISO - YYYY-MM-DD (solo día)
 * @param {Array} repasosConfig - [{id, etiqueta, offset}]
 * @param {Object} calendarioOpts - para siguienteHabil
 * @returns {Object} { rId: { previsto: string, previstoHabil: string } }
 */
export function calcularRepasos(fechaMemorizadoISO, repasosConfig, calendarioOpts) {
  const base = parseISODate(fechaMemorizadoISO.slice(0,10));
  if (Number.isNaN(base.getTime())) return {};
  const result = {};

  for (const r of repasosConfig) {
    const offset = r.offset;
    let previsto;

    if (offset.endsWith('m')) {
      // minutos
      const mins = parseInt(offset, 10);
      previsto = new Date(base.getTime() + mins * 60 * 1000);
    } else if (offset.endsWith('h')) {
      const hours = parseInt(offset, 10);
      previsto = new Date(base.getTime() + hours * 60 * 60 * 1000);
    } else if (offset.endsWith('d')) {
      const days = parseInt(offset, 10);
      previsto = addDays(base, days);
    } else {
      previsto = new Date(base);
    }

    let previstoHabil = previsto;
    // Validado §12.2: R10m (10m) nunca desplaza
    const es10m = r.id === 'r10m' || offset === '10m';
    if (!es10m) {
      const soloFecha = new Date(previsto.getFullYear(), previsto.getMonth(), previsto.getDate());
      if (!esHabil(soloFecha, calendarioOpts)) {
        const hab = siguienteHabil(soloFecha, calendarioOpts);
        previstoHabil = hab;
      }
    }

    // Solo fecha (YYYY-MM-DD) para todos — sin hora, pedido usuario
    result[r.id] = {
      previsto: toISODate(previsto),
      previstoHabil: toISODate(previstoHabil)
    };
  }
  return result;
}

/**
 * Genera calendario mensual
 * @param {number} year
 * @param {number} month - 0-11
 * @param {Object} opts
 */
export function generarMes(year, month, opts = {}) {
  const festivosSet = opts.festivosSet || new Set();
  const recurrent = opts.recurrent || { sabado: true, domingo: true };
  const primerDia = new Date(year, month, 1);
  const ultimoDia = new Date(year, month + 1, 0);
  const dias = [];
  for (let d = 1; d <= ultimoDia.getDate(); d++) {
    const fecha = new Date(year, month, d);
    const iso = toISODate(fecha);
    const habil = esHabil(fecha, { festivosSet, recurrent });
    dias.push({ fecha, iso, habil, dia: d, dow: fecha.getDay() });
  }
  // para render: offset del primer día (lunes=0)
  const offset = (primerDia.getDay() + 6) % 7;
  return { year, month, dias, offset, primerDia, ultimoDia };
}

export function hoyISO() {
  return toISODate(new Date());
}

export function getMondayISO(iso) {
  if (!iso) return null;
  const d = parseISODate(iso.slice(0,10));
  if (Number.isNaN(d.getTime())) return null;
  const day = d.getDay(); // 0 dom .. 6 sáb
  const diff = (day + 6) % 7; // días desde lunes
  const monday = addDays(d, -diff);
  return toISODate(monday);
}

export function sameWeek(isoA, isoB) {
  if (!isoA || !isoB) return false;
  const mA = getMondayISO(isoA);
  const mB = getMondayISO(isoB);
  return !!mA && mA === mB;
}

export function getWeekRangeISO(iso) {
  const monday = getMondayISO(iso);
  if (!monday) return null;
  const sunday = toISODate(addDays(parseISODate(monday), 6));
  return { monday, sunday };
}
