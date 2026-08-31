/**
 * Store vanilla (pub/sub) — estado central de OpoTracker
 * Persiste en localStorage y sincroniza con fichero externo (descarga / File System Access)
 */
import { progresoTema, progresoGlobal } from '../domain/progress.js';
import { toISODate, esHabil, siguienteHabil, calcularRepasos } from '../domain/calendar.js';

const STORAGE_KEY = 'opotracker_state_v1';
const LS_PLANTILLA = 'opotracker_plantilla';
const LS_FICHERO = 'opotracker_fichero';

function clone(o) { return JSON.parse(JSON.stringify(o)); }

const defaultState = {
  plantilla: null, // objeto plantilla cargada
  fichero: null,   // objeto fichero usuario
  ui: {
    filtroAgrupacion: 'todas',
    filtroLibro: 'todos',
    filtroEstado: 'todos',
    busqueda: '',
    calendario: { year: new Date().getFullYear(), month: new Date().getMonth() },
    temaSeleccionado: null
  },
  dirty: false,
  fileHandle: null // FileSystemFileHandle si se usa
};

class Store {
  constructor() {
    this.state = clone(defaultState);
    this.listeners = new Set();
    this._cargarDeLocalStorage();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  notify() { for (const fn of this.listeners) fn(this.state); }

  _cargarDeLocalStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        // Merge conservador: si hay plantilla/fichero guardados, hidratar
        if (saved.fichero) this.state.fichero = saved.fichero;
        if (saved.plantilla) this.state.plantilla = saved.plantilla;
        if (saved.ui) this.state.ui = { ...this.state.ui, ...saved.ui };
      }
    } catch (e) { console.warn('No se pudo cargar localStorage', e); }
  }

  _guardarEnLocalStorage() {
    try {
      const toSave = {
        plantilla: this.state.plantilla,
        fichero: this.state.fichero,
        ui: this.state.ui
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
    } catch (e) { console.warn('No se pudo guardar localStorage', e); }
  }

  setPlantilla(plantilla) {
    this.state.plantilla = clone(plantilla);
    // si no hay fichero, crear vacío
    if (!this.state.fichero || this.state.fichero.meta.plantillaId !== plantilla.meta.id) {
      // No sobreescribir si ya hay fichero de otra plantilla: crear nuevo vacío pero avisar
      // Aquí creamos vacío si no existe
      if (!this.state.fichero) {
        const now = new Date().toISOString();
        this.state.fichero = {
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
      } else {
        // migración: actualizar meta pero conservar progresos
        this.state.fichero.meta.plantillaId = plantilla.meta.id;
        this.state.fichero.meta.plantillaVersion = plantilla.meta.version;
        this.state.fichero.meta.actualizado = new Date().toISOString();
      }
    }
    this.state.dirty = true;
    this._guardarEnLocalStorage();
    this.notify();
  }

  setFichero(fichero) {
    this.state.fichero = clone(fichero);
    // Si fichero trae plantillaId distinto, intentar cargar esa plantilla automáticamente si existe
    this.state.dirty = false;
    this._guardarEnLocalStorage();
    this.notify();
  }

  updateFichero(patch) {
    this.state.fichero = { ...this.state.fichero, ...patch, meta: { ...this.state.fichero.meta, actualizado: new Date().toISOString() } };
    this.state.dirty = true;
    this._guardarEnLocalStorage();
    this.notify();
  }

  // --- Temas ---
  getTemaProgreso(temaId) {
    return this.state.fichero?.temas?.[temaId] || null;
  }

  ensureTema(temaId) {
    if (!this.state.fichero.temas[temaId]) {
      this.state.fichero.temas[temaId] = {
        estado: 'no-iniciado',
        abandonado: false,
        fechas: {},
        subtemas: {},
        indice: '',
        repasos: {}
      };
    }
    return this.state.fichero.temas[temaId];
  }

  setTemaEstado(temaId, nuevoEstado) {
    const prog = this.ensureTema(temaId);
    prog.estado = nuevoEstado;
    if (nuevoEstado === 'abandonado') prog.abandonado = true;
    else if (prog.abandonado && nuevoEstado !== 'abandonado') prog.abandonado = false;

    // auto-fechar fases
    const hoy = toISODate(new Date());
    if (nuevoEstado === 'empezado' && !prog.fechas.empezado) prog.fechas.empezado = hoy;
    if (nuevoEstado === 'esquematizado' && !prog.fechas.esquematizado) prog.fechas.esquematizado = hoy;
    if (nuevoEstado === 'memorizando' && !prog.fechas.memorizacionInicio) prog.fechas.memorizacionInicio = hoy;
    if (nuevoEstado === 'memorizado' && !prog.fechas.memorizado) {
      prog.fechas.memorizado = hoy;
      // generar repasos si no existen
      this.generarRepasos(temaId, hoy);
      prog.estado = 'repaso-pendiente';
    }
    this.state.fichero.meta.actualizado = new Date().toISOString();
    this.state.dirty = true;
    this._guardarEnLocalStorage();
    this.notify();
  }

  toggleAbandono(temaId) {
    const prog = this.ensureTema(temaId);
    prog.abandonado = !prog.abandonado;
    prog.estado = prog.abandonado ? 'abandonado' : 'no-iniciado';
    this.state.fichero.meta.actualizado = new Date().toISOString();
    this.state.dirty = true;
    this._guardarEnLocalStorage();
    this.notify();
  }

  generarRepasos(temaId, fechaMemorizadoISO) {
    const prog = this.ensureTema(temaId);
    const plantilla = this.state.plantilla;
    if (!plantilla) return;
    const festivosSet = new Set([
      ...(this.state.fichero.calendario.diasNoHabiles || []),
      ...(this.state.fichero.calendario.excepciones || []).filter(e => !e.habil).map(e => e.fecha)
    ]);
    const recurrent = plantilla.maestros.diasNoHabilesRecurrentes || { sabado: true, domingo: true };
    const calculados = calcularRepasos(fechaMemorizadoISO, plantilla.metodoTrabajo.repasos, { festivosSet, recurrent });
    prog.repasos = {};
    for (const [k, v] of Object.entries(calculados)) {
      // Usar previstoHabil como fecha visible, pero guardar ambos
      const es10m = k === 'r10m';
      prog.repasos[k] = {
        previsto: es10m ? v.previsto : v.previstoHabil,
        previstoHabil: v.previstoHabil,
        previstoOriginal: v.previsto,
        hecho: null
      };
      // Para los que desplazan, previsto = previstoHabil
      if (!es10m) prog.repasos[k].previsto = v.previstoHabil;
    }
    // Si la fecha memorizado es hoy con hora, para 10m usar datetime; para resto solo fecha
  }

  toggleRepaso(temaId, repasoId) {
    const prog = this.ensureTema(temaId);
    if (!prog.repasos?.[repasoId]) return;
    prog.repasos[repasoId].hecho = prog.repasos[repasoId].hecho ? null : toISODate(new Date());
    // si todos hasta r1m hechos, marcar completado
    const necesarios = ['r10m','r1d','r1s','r1m'];
    const todosHechos = necesarios.every(id => prog.repasos[id]?.hecho);
    if (todosHechos) prog.estado = 'completado';
    else if (prog.estado === 'completado') prog.estado = 'repaso-pendiente';

    this.state.fichero.meta.actualizado = new Date().toISOString();
    this.state.dirty = true;
    this._guardarEnLocalStorage();
    this.notify();
  }

  setSubtemas(temaId, subtemasObj) {
    const prog = this.ensureTema(temaId);
    prog.subtemas = { ...subtemasObj };
    this.state.fichero.meta.actualizado = new Date().toISOString();
    this.state.dirty = true;
    this._guardarEnLocalStorage();
    this.notify();
  }

  setIndice(temaId, indice) {
    const prog = this.ensureTema(temaId);
    prog.indice = indice;
    this.state.fichero.meta.actualizado = new Date().toISOString();
    this.state.dirty = true;
    this._guardarEnLocalStorage();
    this.notify();
  }

  // --- Notas ---
  addNota(nota) {
    if (!this.state.fichero.notas) this.state.fichero.notas = [];
    this.state.fichero.notas.push({ id: 'n' + Date.now(), ...nota });
    this.state.fichero.meta.actualizado = new Date().toISOString();
    this.state.dirty = true;
    this._guardarEnLocalStorage();
    this.notify();
  }
  updateNota(id, patch) {
    const idx = this.state.fichero.notas.findIndex(n => n.id === id);
    if (idx >= 0) {
      this.state.fichero.notas[idx] = { ...this.state.fichero.notas[idx], ...patch };
      this.state.fichero.meta.actualizado = new Date().toISOString();
      this.state.dirty = true;
      this._guardarEnLocalStorage();
      this.notify();
    }
  }
  removeNota(id) {
    this.state.fichero.notas = this.state.fichero.notas.filter(n => n.id !== id);
    this.state.fichero.meta.actualizado = new Date().toISOString();
    this.state.dirty = true;
    this._guardarEnLocalStorage();
    this.notify();
  }

  // --- Calendario maestros ---
  setDiasNoHabiles(lista) {
    this.state.fichero.calendario.diasNoHabiles = [...lista];
    this.state.fichero.meta.actualizado = new Date().toISOString();
    this.state.dirty = true;
    this._guardarEnLocalStorage();
    this.notify();
  }
  addExcepcion(exc) {
    this.state.fichero.calendario.excepciones.push(exc);
    this.state.fichero.meta.actualizado = new Date().toISOString();
    this.state.dirty = true;
    this._guardarEnLocalStorage();
    this.notify();
  }
  removeExcepcion(fecha) {
    this.state.fichero.calendario.excepciones = this.state.fichero.calendario.excepciones.filter(e => e.fecha !== fecha);
    this.state.fichero.meta.actualizado = new Date().toISOString();
    this.state.dirty = true;
    this._guardarEnLocalStorage();
    this.notify();
  }

  // --- Maestros (agrupaciones/libros) ---
  updateMaestros(maestrosPatch) {
    if (!this.state.plantilla) return;
    this.state.plantilla.maestros = { ...this.state.plantilla.maestros, ...maestrosPatch };
    this.state.dirty = true;
    this._guardarEnLocalStorage();
    this.notify();
  }

  // --- UI ---
  setUI(patch) {
    this.state.ui = { ...this.state.ui, ...patch };
    this._guardarEnLocalStorage();
    this.notify();
  }

  // --- Filtros computados ---
  temasFiltrados() {
    if (!this.state.plantilla) return [];
    let temas = [...this.state.plantilla.temas];
    const { filtroAgrupacion, filtroLibro, filtroEstado, busqueda } = this.state.ui;
    if (filtroAgrupacion !== 'todas') temas = temas.filter(t => t.agrupacionId === filtroAgrupacion);
    if (filtroLibro !== 'todos') {
      if (filtroLibro === 'sin-libro') temas = temas.filter(t => !t.libroId);
      else temas = temas.filter(t => t.libroId === filtroLibro);
    }
    if (filtroEstado !== 'todos') {
      temas = temas.filter(t => {
        const p = this.state.fichero?.temas?.[t.id];
        const est = p?.abandonado ? 'abandonado' : (p?.estado || 'no-iniciado');
        // completado incluye repasos
        const derivado = p?.repasos?.['r1m']?.hecho ? 'completado' : est;
        return derivado === filtroEstado;
      });
    }
    if (busqueda) {
      const q = busqueda.toLowerCase();
      temas = temas.filter(t => t.titulo.toLowerCase().includes(q) || String(t.numero).includes(q));
    }
    return temas;
  }

  progresoGlobal() {
    if (!this.state.plantilla || !this.state.fichero) return 0;
    return progresoGlobal(this.state.plantilla.temas, this.state.fichero.temas);
  }

  // --- File handling ---
  async guardarFichero() {
    const data = JSON.stringify(this.state.fichero, null, 2);
    const blob = new Blob([data], { type: 'application/json' });

    // Intentar File System Access API si hay handle
    if (this.state.fileHandle && this.state.fileHandle.createWritable) {
      try {
        const writable = await this.state.fileHandle.createWritable();
        await writable.write(blob);
        await writable.close();
        this.state.dirty = false;
        this.notify();
        return { ok: true, method: 'fileHandle' };
      } catch (e) {
        console.warn('File handle write failed', e);
      }
    }

    // Fallback: descarga
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `opotracker-${this.state.fichero.meta.plantillaId}-${new Date().toISOString().slice(0,10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    this.state.dirty = false;
    this.notify();
    return { ok: true, method: 'download' };
  }

  async abrirFicheroConPicker() {
    // Modern File System Access API
    if (window.showOpenFilePicker) {
      try {
        const [handle] = await window.showOpenFilePicker({
          types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }]
        });
        const file = await handle.getFile();
        const text = await file.text();
        const json = JSON.parse(text);
        this.state.fileHandle = handle;
        this.setFichero(json);
        // Si la plantilla no coincide, el usuario deberá cargarla manualmente; intentar autoload
        return { ok: true, handle };
      } catch (e) {
        if (e.name === 'AbortError') return { ok: false, abort: true };
        throw e;
      }
    } else {
      // Fallback input file
      return new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json,application/json';
        input.onchange = async () => {
          const file = input.files[0];
          if (!file) return resolve({ ok: false });
          const text = await file.text();
          const json = JSON.parse(text);
          this.setFichero(json);
          resolve({ ok: true });
        };
        input.click();
      });
    }
  }

  exportFicheroJSON() {
    return JSON.stringify(this.state.fichero, null, 2);
  }
}

export const store = new Store();
