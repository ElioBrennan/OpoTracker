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
 * Calcula fechas de repasos tras memorizar un tema
 * @param {string} fechaMemorizadoISO - YYYY-MM-DD o ISO datetime para 10m
 * @param {Array} repasosConfig - [{id, etiqueta, offset}]
 * @param {Object} calendarioOpts - para siguienteHabil
 * @returns {Object} { rId: { previsto: string, previstoHabil: string } }
 */
export function calcularRepasos(fechaMemorizadoISO, repasosConfig, calendarioOpts) {
  const base = new Date(fechaMemorizadoISO);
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
      // solo desplaza si es fecha (no datetime intradía? desplazamos igualmente al día siguiente hábil)
      // Si previsto es mismo día pero cae en no hábil, mover al siguiente hábil manteniendo hora
      const soloFecha = new Date(previsto.getFullYear(), previsto.getMonth(), previsto.getDate());
      if (!esHabil(soloFecha, calendarioOpts)) {
        const hab = siguienteHabil(soloFecha, calendarioOpts);
        // mantener hora original
        hab.setHours(previsto.getHours(), previsto.getMinutes(), previsto.getSeconds(), 0);
        previstoHabil = hab;
      }
    }

    // Guardar como ISO: para 10m con hora, sino solo fecha
    if (r.id === 'r10m') {
      result[r.id] = {
        previsto: previsto.toISOString(),
        previstoHabil: previstoHabil.toISOString()
      };
    } else {
      result[r.id] = {
        previsto: toISODate(previsto),
        previstoHabil: toISODate(previstoHabil)
      };
    }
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
