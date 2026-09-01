/**
 * Store vanilla (pub/sub) — estado central de OpoTracker
 * Persiste en localStorage y sincroniza con fichero externo (descarga / File System Access)
 */
import { progresoTema, progresoGlobal } from '../domain/progress.js';
import { toISODate, esHabil, siguienteHabil, calcularRepasos, esRepasoRecurrente, generarRecurrenciasEncadenadas, repasoKey, parseRepasoKey } from '../domain/calendar.js';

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

  /**
    * Asigna un nuevo estado con fecha personalizable (solo día).
    * @param {string} temaId
    * @param {string} nuevoEstado
    * @param {string | null} fechaISO - opcional, valor YYYY-MM-DD (solo día) o ISO string. Si null usa hoy.
    * Si nuevoEstado es 'no-iniciado' se limpian todas las fechas y repasos (desasignar).
    */
  setTemaEstado(temaId, nuevoEstado, fechaISO = null) {
    const prog = this.ensureTema(temaId);
    // Caso especial: desasignar totalmente -> no-iniciado limpia todo
    if (nuevoEstado === 'no-iniciado') {
      prog.estado = 'no-iniciado';
      prog.abandonado = false;
      // limpiar fechas si se desea desasignar; mantiene compat: no borra automáticamente pero ofrece limpieza coherente si se llama con fecha null y el usuario quiere quitar todo
      // No borramos para permitir vuelta atrás; el borrado explícito se hace vía clearFecha/desasignarEstado
      // Si fechaISO === '__CLEAR__' borramos todo
      if (fechaISO === '__CLEAR__') {
        prog.fechas = {};
        prog.repasos = {};
      }
      this.state.fichero.meta.actualizado = new Date().toISOString();
      this.state.dirty = true;
      this._guardarEnLocalStorage();
      this.notify();
      return;
    }

    prog.estado = nuevoEstado;
    if (nuevoEstado === 'abandonado') prog.abandonado = true;
    else if (prog.abandonado && nuevoEstado !== 'abandonado') prog.abandonado = false;

    // auto-fechar fases con fecha personalizada (solo día YYYY-MM-DD)
    const usarFecha = (clave) => {
      if (fechaISO && fechaISO !== '__CLEAR__') return fechaISO.slice(0,10);
      return toISODate(new Date());
    };
    if (nuevoEstado === 'empezado') {
      if (!prog.fechas.empezado || fechaISO) prog.fechas.empezado = usarFecha('empezado');
    }
    if (nuevoEstado === 'esquematizado') {
      if (!prog.fechas.esquematizado || fechaISO) prog.fechas.esquematizado = usarFecha('esquematizado');
    }
    if (nuevoEstado === 'memorizando') {
      if (!prog.fechas.memorizacionInicio || fechaISO) prog.fechas.memorizacionInicio = usarFecha('memorizacionInicio');
    }
    if (nuevoEstado === 'memorizado') {
      const fechaMem = (fechaISO && fechaISO !== '__CLEAR__') ? fechaISO : (prog.fechas.memorizado || toISODate(new Date()));
      const teniaRepasos = prog.repasos && Object.keys(prog.repasos).length > 0;
      const fechaCambiada = fechaISO && fechaISO !== prog.fechas.memorizado;
      // si ya tenía fecha y no se pasó nueva, mantenerla; si se pasó nueva, sobrescribir
      if (fechaISO || !prog.fechas.memorizado) prog.fechas.memorizado = fechaMem;
      // solo regenerar repasos si no existían o si cambió la fecha
      if (!teniaRepasos || fechaCambiada || fechaISO) {
        this.generarRepasos(temaId, prog.fechas.memorizado);
      }
      prog.estado = 'repaso-pendiente';
    }
    if (nuevoEstado === 'completado') {
      // forzar completado: si no hay memorizado, usar fecha proporcionada o hoy
      if (!prog.fechas.memorizado) {
        prog.fechas.memorizado = usarFecha('memorizado');
        this.generarRepasos(temaId, prog.fechas.memorizado);
      }
      prog.estado = 'completado';
    }
    this.state.fichero.meta.actualizado = new Date().toISOString();
    this.state.dirty = true;
    this._guardarEnLocalStorage();
    this.notify();
  }

  /**
    * Establece una fecha concreta para una fase (para edición directa con día).
    * @param {string} temaId
    * @param {string} clave - 'empezado' | 'esquematizado' | 'memorizacionInicio' | 'memorizado'
    * @param {string} isoString - valor YYYY-MM-DD (solo día) o ISO
    */
  setFecha(temaId, clave, isoString) {
    const prog = this.ensureTema(temaId);
    if (!['empezado','esquematizado','memorizacionInicio','memorizado'].includes(clave)) return;
    prog.fechas[clave] = isoString.slice(0,10);
    // si es memorizado, regenerar repasos con nueva fecha
    if (clave === 'memorizado') {
      this.generarRepasos(temaId, isoString);
      // si estado era anterior a memorizado, promover a repaso-pendiente
      if (['no-iniciado','empezado','esquematizado','memorizando'].includes(prog.estado)) {
        prog.estado = 'repaso-pendiente';
      }
    } else {
      // promover estado si hace falta: ejemplo, asignar esquematizado cuando está en empezado -> pasar a esquematizado
      const orden = { 'empezado': 1, 'esquematizado': 2, 'memorizacionInicio': 3, 'memorizado': 4 };
      const estadoOrden = { 'no-iniciado':0, 'empezado':1, 'esquematizado':2, 'memorizando':3, 'memorizado':3, 'repaso-pendiente':4, 'completado':5 };
      const claveOrden = orden[clave];
      const estadoActualOrden = estadoOrden[prog.estado] ?? 0;
      // mapear clave a estado mínimo
      const claveAEstado = { 'empezado':'empezado', 'esquematizado':'esquematizado', 'memorizacionInicio':'memorizando', 'memorizado':'repaso-pendiente' };
      const estadoMin = claveAEstado[clave];
      const minOrden = estadoOrden[estadoMin];
      if (estadoActualOrden < minOrden) {
        prog.estado = estadoMin;
      }
    }
    this.state.fichero.meta.actualizado = new Date().toISOString();
    this.state.dirty = true;
    this._guardarEnLocalStorage();
    this.notify();
  }

  /**
   * Limpia/desasigna una fecha de fase y ajusta estado y repasos en cascada.
   * @param {string} temaId
   * @param {string} clave - 'empezado' | 'esquematizado' | 'memorizacionInicio' | 'memorizado'
   */
  clearFecha(temaId, clave) {
    const prog = this.ensureTema(temaId);
    if (!prog.fechas[clave]) return;
    delete prog.fechas[clave];
    if (clave === 'memorizado') {
      // borrar repasos asociados
      prog.repasos = {};
    }
    // recalcular estado al más avanzado con fecha restante
    // jerarquía: memorizado > memorizacionInicio > esquematizado > empezado > no-iniciado
    const tiene = (k) => !!prog.fechas[k];
    // si aún tiene repasos hechos, no downgrade a completado? pero al borrar memorizado repasos se borran, así que no
    if (tiene('memorizado')) {
      prog.estado = prog.repasos && Object.keys(prog.repasos).length ? 'repaso-pendiente' : 'repaso-pendiente';
    } else if (tiene('memorizacionInicio')) {
      // si estaba en repaso-pendiente/completado, bajar a memorizando
      if (['repaso-pendiente','completado','memorizado'].includes(prog.estado)) prog.estado = 'memorizando';
    } else if (tiene('esquematizado')) {
      if (['memorizando','repaso-pendiente','completado','memorizado'].includes(prog.estado)) prog.estado = 'esquematizado';
    } else if (tiene('empezado')) {
      if (['esquematizado','memorizando','repaso-pendiente','completado','memorizado'].includes(prog.estado)) prog.estado = 'empezado';
    } else {
      // sin fechas
      if (['empezado','esquematizado','memorizando','memorizado','repaso-pendiente','completado'].includes(prog.estado)) prog.estado = 'no-iniciado';
    }
    // si no tiene ninguna fecha y repasos vacíos, asegurar no-iniciado
    if (!tiene('empezado') && !tiene('esquematizado') && !tiene('memorizacionInicio') && !tiene('memorizado')) {
      // si se borró todo, dejar no-iniciado (salvo abandonado)
      if (!prog.abandonado) prog.estado = 'no-iniciado';
      prog.repasos = {};
    }
    this.state.fichero.meta.actualizado = new Date().toISOString();
    this.state.dirty = true;
    this._guardarEnLocalStorage();
    this.notify();
  }

  /**
   * Desasigna por completo un estado (útil para botón Quitar en selector)
   * Si estado es 'empezado' borra empezado, etc. Para 'no-iniciado' borra todo.
   */
  desasignarEstado(temaId, estadoKey) {
    const map = {
      'empezado': 'empezado',
      'esquematizado': 'esquematizado',
      'memorizando': 'memorizacionInicio',
      'memorizado': 'memorizado',
      'repaso-pendiente': 'memorizado',
      'completado': 'memorizado'
    };
    if (estadoKey === 'no-iniciado') {
      const prog = this.ensureTema(temaId);
      prog.fechas = {};
      prog.repasos = {};
      prog.estado = 'no-iniciado';
      prog.abandonado = false;
      this.state.fichero.meta.actualizado = new Date().toISOString();
      this.state.dirty = true;
      this._guardarEnLocalStorage();
      this.notify();
      return;
    }
    const clave = map[estadoKey];
    if (clave) this.clearFecha(temaId, clave);
    else {
      // fallback: set to no-iniciado sin borrar fechas? but we want desasignar
      this.setTemaEstado(temaId, 'no-iniciado', '__CLEAR__');
    }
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

  // --- Helpers repasos encadenados (r3m) ---
  _getCalendarioOpts() {
    const festivosSet = new Set([
      ...(this.state.fichero?.calendario?.diasNoHabiles || []),
      ...(this.state.fichero?.calendario?.excepciones || []).filter(e => !e.habil).map(e => e.fecha)
    ]);
    const recurrent = this.state.plantilla?.maestros?.diasNoHabilesRecurrentes || { sabado: true, domingo: true };
    return { festivosSet, recurrent };
  }

  _repasoKey(repasoId, n) {
    return repasoKey(repasoId, n);
  }

  _getHechoFn(temaId, repasoId) {
    const prog = this.state.fichero?.temas?.[temaId];
    if (!prog) return () => null;
    return (n) => {
      const key = this._repasoKey(repasoId, n);
      return prog.repasos?.[key]?.hecho || null;
    };
  }

  /**
   * Devuelve la cadena encadenada de un repaso recurrente para un tema.
   * Cada ocurrencia a partir de la segunda se calcula a partir del hecho real.
   * @param {string} temaId
   * @param {string} repasoId - id base (ej. 'r3m')
   * @param {number} max - cuántas ocurrencias generar
   * @returns {Array} cadena de ocurrencias { n, key, previsto, previstoHabil, desplazado, hecho }
   */
  getCadenaRepasos(temaId, repasoId, max = 24) {
    const prog = this.state.fichero?.temas?.[temaId];
    const plantilla = this.state.plantilla;
    if (!prog?.fechas?.memorizado || !plantilla) return [];
    const repasoCfg = plantilla.metodoTrabajo.repasos.find(r => r.id === repasoId);
    if (!repasoCfg || !esRepasoRecurrente(repasoCfg)) return [];
    const calendarioOpts = this._getCalendarioOpts();
    const getHecho = this._getHechoFn(temaId, repasoId);
    const cadena = generarRecurrenciasEncadenadas(prog.fechas.memorizado, repasoCfg, getHecho, calendarioOpts, { maxOcurrencias: max });
    // Para ocurrencias ya hechas, preservar previsión histórica almacenada (no recalcular)
    for (const occ of cadena) {
      const stored = prog.repasos?.[occ.key];
      if (stored?.hecho && stored.previstoHabil) {
        occ.previsto = stored.previstoOriginal || stored.previsto;
        occ.previstoHabil = stored.previstoHabil;
        occ.desplazado = occ.previsto !== occ.previstoHabil;
        occ.hecho = stored.hecho;
      }
    }
    return cadena;
  }

  /**
   * Sincroniza las previsiones almacenadas de la cadena con el cálculo encadenado.
   * Actualiza previsto/previstoHabil de las ocurrencias ya materializadas (con hecho o placeholder).
   */
   _syncCadenaPrevisiones(temaId, repasoId) {
    const prog = this.state.fichero?.temas?.[temaId];
    if (!prog?.fechas?.memorizado) return;
    const plantilla = this.state.plantilla;
    const repasoCfg = plantilla?.metodoTrabajo?.repasos?.find(r => r.id === repasoId);
    if (!repasoCfg || !esRepasoRecurrente(repasoCfg)) return;
    const cadena = this.getCadenaRepasos(temaId, repasoId, 48);
    for (const occ of cadena) {
      const key = occ.key;
      if (prog.repasos[key]) {
        // si ya está hecho, preservar su previsión histórica (no sobrescribir)
        if (prog.repasos[key].hecho) continue;
        prog.repasos[key].previsto = occ.previstoHabil;
        prog.repasos[key].previstoHabil = occ.previstoHabil;
        prog.repasos[key].previstoOriginal = occ.previsto;
      }
    }
  }

  _resyncAllCadenas() {
    if (!this.state.plantilla || !this.state.fichero) return;
    for (const tid of Object.keys(this.state.fichero.temas)) {
      for (const rc of this.state.plantilla.metodoTrabajo.repasos) {
        if (esRepasoRecurrente(rc)) {
          this._syncCadenaPrevisiones(tid, rc.id);
        }
      }
    }
  }

  /**
   * Asegura que existe entrada para una ocurrencia de la cadena (crea placeholder si hace falta).
   */
  _ensureCadenaEntry(temaId, repasoId, n) {
    const prog = this.ensureTema(temaId);
    const key = this._repasoKey(repasoId, n);
    if (prog.repasos[key]) return prog.repasos[key];
    const cadena = this.getCadenaRepasos(temaId, repasoId, n + 1);
    const occ = cadena.find(o => o.n === n);
    if (!occ) return null;
    prog.repasos[key] = {
      previsto: occ.previstoHabil,
      previstoHabil: occ.previstoHabil,
      previstoOriginal: occ.previsto,
      hecho: occ.hecho || null
    };
    return prog.repasos[key];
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
      // Solo fecha YYYY-MM-DD para todos (sin hora)
      const previstoDate = (v.previsto || '').slice(0,10);
      const previstoHabilDate = (v.previstoHabil || '').slice(0,10);
      prog.repasos[k] = {
        previsto: previstoHabilDate,
        previstoHabil: previstoHabilDate,
        previstoOriginal: previstoDate,
        hecho: null
      };
    }
  }

  toggleRepaso(temaId, repasoId) {
    const prog = this.ensureTema(temaId);
    // si es cadena y aún no existe entry, crearla
    if (!prog.repasos?.[repasoId]) {
      const { base, n } = parseRepasoKey(repasoId);
      const plantilla = this.state.plantilla;
      const cfg = plantilla?.metodoTrabajo?.repasos?.find(r => r.id === base);
      if (cfg && esRepasoRecurrente(cfg)) {
        this._ensureCadenaEntry(temaId, base, n);
      } else {
        return;
      }
    }
    if (!prog.repasos?.[repasoId]) return;
    const nuevo = prog.repasos[repasoId].hecho ? null : toISODate(new Date());
    this.setRepasoHecho(temaId, repasoId, nuevo);
  }

  /**
   * Establece (o limpia) la fecha de hecho de un repaso. Solo día YYYY-MM-DD.
   * Soporta claves encadenadas r3m, r3m_2, r3m_3...
   * @param {string} temaId
   * @param {string} repasoId
   * @param {string|null} fechaISO - YYYY-MM-DD o null para desmarcar
   */
  setRepasoHecho(temaId, repasoId, fechaISO) {
    const prog = this.ensureTema(temaId);
    const { base, n } = parseRepasoKey(repasoId);
    const plantilla = this.state.plantilla;
    const repasoCfgBase = plantilla?.metodoTrabajo?.repasos?.find(r => r.id === base) || plantilla?.metodoTrabajo?.repasos?.find(r => r.id === repasoId);
    const esCadena = repasoCfgBase && esRepasoRecurrente(repasoCfgBase);
    // Si es cadena y no existe entry, crear placeholder para ese n
    if (esCadena && !prog.repasos?.[repasoId]) {
      this._ensureCadenaEntry(temaId, base, n);
    }
    if (!prog.repasos?.[repasoId]) return;
    prog.repasos[repasoId].hecho = fechaISO ? fechaISO.slice(0,10) : null;
    // si es cadena, sincronizar previsiones siguientes
    if (esCadena) {
      this._syncCadenaPrevisiones(temaId, base);
    }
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
    this._resyncAllCadenas();
    this.state.fichero.meta.actualizado = new Date().toISOString();
    this.state.dirty = true;
    this._guardarEnLocalStorage();
    this.notify();
  }
  addExcepcion(exc) {
    this.state.fichero.calendario.excepciones.push(exc);
    this._resyncAllCadenas();
    this.state.fichero.meta.actualizado = new Date().toISOString();
    this.state.dirty = true;
    this._guardarEnLocalStorage();
    this.notify();
  }
  removeExcepcion(fecha) {
    this.state.fichero.calendario.excepciones = this.state.fichero.calendario.excepciones.filter(e => e.fecha !== fecha);
    this._resyncAllCadenas();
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
