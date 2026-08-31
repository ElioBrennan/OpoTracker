/**
 * Helpers de fichero para OpoTracker
 * Flujo draw.io: el usuario abre/guarda un JSON que puede vivir en su Drive personal
 * (si abre desde Drive, el navegador lo expone como fichero local vía picker)
 */

export function descargarJSON(obj, filename) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function leerJSONFile(file) {
  const text = await file.text();
  return JSON.parse(text);
}

export function validarFicheroUsuario(obj) {
  const errores = [];
  if (!obj.meta?.plantillaId) errores.push('meta.plantillaId requerido');
  if (!obj.calendario) errores.push('calendario requerido');
  if (!obj.temas || typeof obj.temas !== 'object') errores.push('temas requerido (objeto)');
  if (!Array.isArray(obj.notas)) errores.push('notas debe ser array');
  return errores;
}
