/**
 * Loader y validador de plantillas
 */

export async function cargarPlantilla(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`No se pudo cargar plantilla: ${url} (${res.status})`);
  const data = await res.json();
  const errores = validarPlantilla(data);
  if (errores.length) throw new Error(`Plantilla inválida:\n- ${errores.join('\n- ')}`);
  return data;
}

export function validarPlantilla(p) {
  const errores = [];
  if (!p.meta?.id) errores.push('meta.id requerido');
  if (!p.meta?.nombre) errores.push('meta.nombre requerido');
  if (!p.meta?.version) errores.push('meta.version requerido (semver)');
  if (!p.maestros?.agrupaciones || !Array.isArray(p.maestros.agrupaciones)) errores.push('maestros.agrupaciones requerido');
  if (!p.maestros?.libros || !Array.isArray(p.maestros.libros)) errores.push('maestros.libros requerido');
  if (!Array.isArray(p.temas)) errores.push('temas debe ser array');
  if (!p.metodoTrabajo?.repasos) errores.push('metodoTrabajo.repasos requerido');

  // unicidad ids
  const ids = new Set();
  for (const t of p.temas || []) {
    if (!t.id) errores.push(`tema sin id: ${JSON.stringify(t).slice(0,80)}`);
    if (ids.has(t.id)) errores.push(`id duplicado: ${t.id}`);
    ids.add(t.id);
    if (!t.titulo) errores.push(`tema ${t.id} sin titulo`);
    if (!t.agrupacionId) errores.push(`tema ${t.id} sin agrupacionId`);
    const agrupExists = p.maestros.agrupaciones.some(a => a.id === t.agrupacionId);
    if (!agrupExists) errores.push(`tema ${t.id} agrupacionId inexistente: ${t.agrupacionId}`);
    if (t.libroId) {
      const libroExists = p.maestros.libros.some(l => l.id === t.libroId);
      if (!libroExists) errores.push(`tema ${t.id} libroId inexistente: ${t.libroId}`);
    }
    // subtemas unicidad
    const subIds = new Set();
    for (const s of t.subtemas || []) {
      if (subIds.has(s.id)) errores.push(`subtema duplicado ${s.id} en ${t.id}`);
      subIds.add(s.id);
    }
  }

  // agrupaciones unicidad
  const agrupIds = new Set();
  for (const a of p.maestros.agrupaciones || []) {
    if (agrupIds.has(a.id)) errores.push(`agrupacion duplicada ${a.id}`);
    agrupIds.add(a.id);
  }
  const libroIds = new Set();
  for (const l of p.maestros.libros || []) {
    if (libroIds.has(l.id)) errores.push(`libro duplicado ${l.id}`);
    libroIds.add(l.id);
  }

  return errores;
}

export function crearFicheroUsuarioVacio(plantilla) {
  const now = new Date().toISOString();
  return {
    meta: {
      plantillaId: plantilla.meta.id,
      plantillaVersion: plantilla.meta.version,
      creado: now,
      actualizado: now
    },
    calendario: {
      fechaInicio: new Date().toISOString().slice(0,10),
      diasNoHabiles: [...(plantilla.maestros.festivosPorDefecto || [])],
      excepciones: []
    },
    temas: {},
    notas: []
  };
}
