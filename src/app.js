import { store } from './storage/store.js';
import { cargarPlantilla, validarPlantilla } from './templates/loader.js';
import { toISODate, parseISODate, addDays, generarMes, esHabil, hoyISO, esRepasoRecurrente, ocurrenciasEnMes, proximasOcurrencias, generarRecurrencias, generarRecurrenciasEncadenadas, ocurrenciasEnMesEncadenadas, proximasOcurrenciasEncadenadas, repasoKey, parseRepasoKey, getMondayISO, sameWeek } from './domain/calendar.js';
import { progresoTema, progresoGlobal, etiquetaEstado } from './domain/progress.js';
import { descargarJSON } from './storage/file.js';

// BASE_URL para GitHub Pages
const BASE = import.meta.env.BASE_URL || '/';

// Manifest de plantillas disponibles (no se puede listar directorio en GH Pages estático)
const PLANTILLAS_MANIFEST = [
  { id: 'lengua-literatura-secundaria', nombre: 'Lengua y Literatura (72 temas)', url: `${BASE}templates/lengua-literatura.json` },
  { id: 'ejemplo-minima', nombre: 'Ejemplo mínima (2 temas)', url: `${BASE}templates/_ejemplo-minima.json` },
];

// ---- helpers UI ----
const $ = (s, root=document) => root.querySelector(s);
const $$ = (s, root=document) => [...root.querySelectorAll(s)];
function toast(msg, ms=2500) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  setTimeout(()=> el.classList.add('hidden'), ms);
}
function formatFecha(iso) {
  if (!iso) return '—';
  // compatibilidad: si viene con hora (legacy), mostrar solo fecha
  const soloFecha = iso.slice(0,10);
  const [y,m,d] = soloFecha.split('-');
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}
function toDateValue(iso) {
  if (!iso) return '';
  return iso.slice(0,10);
}
// alias legacy para no romper referencias antiguas si quedara alguna
const toDatetimeLocalValue = toDateValue;
function todayISOValue() {
  return toISODate(new Date());
}
const nowDatetimeLocalValue = todayISOValue;
const ESTADO_A_FECHA = {
  'empezado': 'empezado',
  'esquematizado': 'esquematizado',
  'memorizando': 'memorizacionInicio',
  'memorizado': 'memorizado',
  'repaso-pendiente': 'memorizado',
  'completado': 'memorizado'
};
const FECHA_A_LABEL = {
  'empezado': 'Empezado (leer y subrayar)',
  'esquematizado': 'Esquematizado',
  'memorizacionInicio': 'Memorizando desde',
  'memorizado': 'Memorizado'
};

// ---- Dialogo estado fecha (solo día) ----
let estadoFechaPending = { temaId: null, nuevoEstado: null };
function openEstadoFechaDialog(temaId, nuevoEstado, fechaPrefill = null) {
  estadoFechaPending = { temaId, nuevoEstado };
  const dialog = $('#dialogEstadoFecha');
  const input = $('#estadoFechaInput');
  const title = $('#estadoFechaTitle');
  const desc = $('#estadoFechaDesc');
  const quitarWrap = $('#estadoFechaQuitarWrap');
  const prog = store.state.fichero?.temas?.[temaId];
  const clave = ESTADO_A_FECHA[nuevoEstado];
  const fechaExistente = clave ? prog?.fechas?.[clave] : null;

  const etiqueta = etiquetaEstado(nuevoEstado);
  title.textContent = fechaExistente ? `Editar ${etiqueta}` : `Asignar ${etiqueta}`;
  desc.textContent = fechaExistente
    ? `Ya existe fecha ${formatFecha(fechaExistente)}. Elige nuevo día o quita el estado.`
    : `Elige el día para "${etiqueta}". Solo se guarda el día, sin hora.`;

  // valor por defecto: fecha existente o fechaPrefill o hoy
  const valor = fechaPrefill ? fechaPrefill.slice(0,10) : (fechaExistente ? toDateValue(fechaExistente) : todayISOValue());
  input.value = valor;

  // mostrar botón quitar si hay fecha existente
  if (fechaExistente && clave) {
    quitarWrap.classList.remove('hidden');
  } else {
    quitarWrap.classList.add('hidden');
  }
  dialog.showModal();
}
function closeEstadoFechaDialog() {
  $('#dialogEstadoFecha')?.close();
  estadoFechaPending = { temaId: null, nuevoEstado: null };
}

function agrupColor(agrupId) {
  const plantilla = store.state.plantilla;
  if (!plantilla) return '#E2E8F0';
  const a = plantilla.maestros.agrupaciones.find(x=>x.id===agrupId);
  return a?.color || '#E2E8F0';
}
function agrupNombre(agrupId) {
  const plantilla = store.state.plantilla;
  const a = plantilla?.maestros?.agrupaciones.find(x=>x.id===agrupId);
  return a?.nombre || agrupId;
}
function libroNombre(libroId) {
  if (!libroId) return 'Sin libro';
  const plantilla = store.state.plantilla;
  const l = plantilla?.maestros?.libros.find(x=>x.id===libroId);
  return l?.nombre || libroId;
}

// ---- Header & estado global ----
function renderHeader() {
  const plantilla = store.state.plantilla;
  const fichero = store.state.fichero;
  $('#headerPlantilla').innerHTML = plantilla
    ? `<span class="badge" style="background:${agrupColor(plantilla.maestros.agrupaciones[0]?.id)}">${plantilla.meta.nombre}</span> <span class="muted small">v${plantilla.meta.version}</span>`
    : `<span class="muted">Sin plantilla</span>`;

  const global = store.progresoGlobal();
  $('#progressGlobalText').textContent = `${global}%`;
  $('#progressGlobalFill').style.width = `${global}%`;

  const dirty = store.state.dirty;
  $('#dirtyIndicator').classList.toggle('hidden', !dirty);

  // plantilla info en ajustes
  if (plantilla && fichero) {
    $('#plantillaInfo').innerHTML = `<b>${plantilla.meta.nombre}</b> — ${plantilla.temas.length} temas · Fichero: ${fichero.meta.plantillaId} v${fichero.meta.plantillaVersion} · Actualizado: ${formatFecha(fichero.meta.actualizado)}`;
  }
}

// ---- Filtros ----
function renderFiltros() {
  const plantilla = store.state.plantilla;
  if (!plantilla) return;
  // agrupaciones
  const selAgrup = $('#filtroAgrupacion');
  const currentA = store.state.ui.filtroAgrupacion;
  selAgrup.innerHTML = `<option value="todas">Todas las temáticas</option>` + plantilla.maestros.agrupaciones.map(a=> `<option value="${a.id}" ${a.id===currentA?'selected':''}>${a.nombre}</option>`).join('');
  // libros
  const selLibro = $('#filtroLibro');
  const currentL = store.state.ui.filtroLibro;
  selLibro.innerHTML = `<option value="todos">Todos los libros</option><option value="sin-libro" ${currentL==='sin-libro'?'selected':''}>Sin libro (por asignar)</option>` + plantilla.maestros.libros.map(l=> `<option value="${l.id}" ${l.id===currentL?'selected':''}>${l.nombre}</option>`).join('');
  // busqueda
  $('#filtroBusqueda').value = store.state.ui.busqueda || '';
  // selector plantilla
  const selPlant = $('#selectorPlantilla');
  const currentPlant = plantilla.meta.id;
  selPlant.innerHTML = PLANTILLAS_MANIFEST.map(p=> `<option value="${p.id}" ${p.id===currentPlant?'selected':''}>${p.nombre}</option>`).join('');
}

function renderToc() {
  const plantilla = store.state.plantilla;
  const fichero = store.state.fichero;
  const tocEl = $('#notebookToc');
  if (!plantilla || !fichero) {
    tocEl.innerHTML = `
      <div style="text-align:center; padding:40px 20px">
        <h2 style="font-family:var(--font-hand)">Bienvenido a OpoTracker</h2>
        <p class="muted">Carga una plantilla para empezar. Tus datos se guardan en un fichero JSON que tú controlas (local o en tu Drive, como en draw.io).</p>
        <div style="display:flex; gap:8px; justify-content:center; margin-top:16px; flex-wrap:wrap">
          <button class="btn btn--primary" id="btnCargarDefault">Cargar Lengua y Literatura (72 temas)</button>
          <button class="btn" id="btnImportFicheroToc">Abrir fichero existente</button>
        </div>
        <p class="muted small" style="margin-top:16px">Templates viven en <code>templates/</code>. Puedes crear tu oposición como JSON siguiendo <code>_schema.json</code>.</p>
      </div>`;
    $('#btnCargarDefault')?.addEventListener('click', async ()=> {
      const manifest = PLANTILLAS_MANIFEST.find(p=>p.id==='lengua-literatura-secundaria');
      await cargarPlantillaPorUrl(manifest.url);
    });
    $('#btnImportFicheroToc')?.addEventListener('click', ()=> store.abrirFicheroConPicker());
    $('#filtrosStats').textContent = '';
    return;
  }

  const filtrados = store.temasFiltrados();
  const total = plantilla.temas.length;
  $('#filtrosStats').textContent = `${filtrados.length} de ${total} temas · ${store.progresoGlobal()}% global`;

  // Agrupar por agrupación para visual de libreta
  const agrupOrder = plantilla.maestros.agrupaciones.map(a=>a.id);
  // ordenar filtrados por numero
  filtrados.sort((a,b)=> a.numero - b.numero);

  let html = `
    <div style="display:flex; justify-content:space-between; align-items:center">
      <div>
        <h2>Índice — ${plantilla.meta.nombre}</h2>
        <div class="muted small">${filtrados.length} temas · Haz click para abrir la ficha</div>
      </div>
      <button class="btn btn--small btn--ghost" id="btnVolverIndice" style="display:none">← Índice</button>
    </div>
    <ul class="toc-list">`;

  for (const tema of filtrados) {
    const prog = fichero.temas[tema.id];
    const pct = progresoTema(tema, prog);
    const estado = prog?.abandonado ? 'abandonado' : (prog?.repasos?.['r1m']?.hecho ? 'completado' : (prog?.estado || 'no-iniciado'));
    const isAbandoned = estado === 'abandonado';
    const isCompleted = estado === 'completado';
    const color = agrupColor(tema.agrupacionId);
    const estadoLabel = etiquetaEstado(estado);
    html += `
      <li class="toc-item ${isAbandoned?'is-abandoned':''} ${isCompleted?'is-completed':''}" data-tema="${tema.id}">
        <span class="toc-num">${String(tema.numero).padStart(2,'0')}.</span>
        <span class="toc-title ${isCompleted?'toc-title--hl':''} ${isAbandoned?'toc-title--tachado':''}">${tema.titulo}</span>
        <span class="toc-meta">
          <span class="badge badge--agrup" style="background:${color}">${agrupNombre(tema.agrupacionId)}</span>
          <span class="badge">${libroNombre(tema.libroId)}</span>
          <span class="badge" title="${estadoLabel}">${estadoLabel}</span>
          <span class="progress-bar progress-bar--mini"><span class="progress-bar__fill progress-bar__fill--mini" style="width:${pct}%"></span></span>
          <span class="muted small">${pct}%</span>
        </span>
      </li>`;
  }
  html += `</ul>`;
  if (filtrados.length===0) html += `<p class="muted" style="text-align:center; margin-top:24px">Sin resultados con esos filtros.</p>`;

  // Si hay tema seleccionado, mostrar botón volver y ocultar lista? En libreta, portada es índice, detail es página aparte.
  // Ahora mismo renderizamos índice siempre; detail se muestra aparte vía hash.
  tocEl.innerHTML = html;

  // bind clicks
  $$('.toc-item', tocEl).forEach(el=>{
    el.addEventListener('click', ()=> {
      const id = el.dataset.tema;
      location.hash = `#/tema/${id}`;
    });
  });
}

function renderDetail() {
  const detailEl = $('#notebookDetail');
  const tocEl = $('#notebookToc');
  const temaId = store.state.ui.temaSeleccionado;
  if (!temaId) {
    detailEl.classList.add('hidden');
    tocEl.classList.remove('hidden');
    return;
  }
  const plantilla = store.state.plantilla;
  const tema = plantilla.temas.find(t=>t.id===temaId);
  if (!tema) {
    detailEl.classList.add('hidden');
    tocEl.classList.remove('hidden');
    return;
  }
  tocEl.classList.add('hidden');
  detailEl.classList.remove('hidden');

  const fichero = store.state.fichero;
  const prog = fichero.temas[temaId] || { estado:'no-iniciado', abandonado:false, fechas:{}, subtemas:{}, indice:'', repasos:{} };
  const pct = progresoTema(tema, prog);
  const estado = prog.abandonado ? 'abandonado' : (prog?.repasos?.['r1m']?.hecho ? 'completado' : (prog.estado||'no-iniciado'));

  // subtemas: merge plantilla subtemas (vacío) + usuario
  // Usuario puede añadir subtemas custom; guardamos solo en fichero: array de {id, titulo} + checks?
  // En fichero actual guardamos subtemas como objeto {id: bool}, pero si usuario crea nuevos, necesitamos lista.
  // Adaptamos: si fichero tiene subtemas como objeto, lo tratamos; si hay lista extra, la mostramos.
  const subtemasCatalogo = tema.subtemas || [];
  // También hay subtemas creados por usuario almacenados en prog.subtemasLista?
  const customList = prog.subtemasLista || [];
  const allSubtemas = [...subtemasCatalogo, ...customList];

  // Si no hay subtemas pero usuario tiene checks antiguos, mostrarlos
  const checks = prog.subtemas || {};

  html: {
  }
  let html = `
    <div class="detail-header">
      <div>
        <div class="detail-subtitle">${agrupNombre(tema.agrupacionId)} · ${libroNombre(tema.libroId)} · Nº ${tema.numero}</div>
        <h2 class="detail-title ${estado==='completado'?'toc-title--hl':''} ${estado==='abandonado'?'toc-title--tachado':''}">${tema.titulo}</h2>
        <div class="progress-detail">
          <div class="progress-detail__row"><span>Progreso del tema</span><span>${pct}%</span></div>
          <div class="progress-bar"><div class="progress-bar__fill" style="width:${pct}%"></div></div>
        </div>
      </div>
      <div class="detail-actions">
        <select class="select estado-select" id="selectEstado">
          <option value="no-iniciado" ${prog.estado==='no-iniciado'?'selected':''}>No iniciado</option>
          <option value="empezado" ${prog.estado==='empezado'?'selected':''}>Empezado (leer y subrayar)</option>
          <option value="esquematizado" ${prog.estado==='esquematizado'?'selected':''}>Esquematizado</option>
          <option value="memorizando" ${prog.estado==='memorizando'?'selected':''}>Memorizando</option>
          <option value="memorizado" ${['memorizado','repaso-pendiente','completado'].includes(prog.estado)?'selected':''}>Memorizado</option>
          <option value="completado" ${prog.estado==='completado'?'selected':''}>Completado (forzar)</option>
        </select>
        ${prog.estado!=='no-iniciado' ? `<button class="btn btn--small btn--ghost" id="btnQuitarEstado" title="Desasignar estado actual (quita su fecha)">✕ Quitar estado</button>` : ''}
        <button class="btn btn--small ${prog.abandonado?'btn--primary':''}" id="btnToggleAbandono">${prog.abandonado?'Recuperar':'Abandonar'}</button>
        <button class="btn btn--small" id="btnCerrarDetalle">Cerrar</button>
      </div>
    </div>
  `;

  // timeline fechas — editable con día/hora y opción de desasignar
  const fechas = prog.fechas || {};
  const fasesTimeline = [
    { clave:'empezado', icon:'📖', label:'Empezado' },
    { clave:'esquematizado', icon:'🗂️', label:'Esquematizado' },
    { clave:'memorizacionInicio', icon:'🧠', label:'Memorizando desde' },
    { clave:'memorizado', icon:'✅', label:'Memorizado' },
  ];
  html += `<div class="timeline timeline--editable" style="flex-direction:column; gap:8px">`;
  html += `<div class="muted small" style="margin-bottom:2px">Fechas por fase — elige solo el día (sin hora). Puedes asignar o quitar cada fase de forma independiente.</div>`;
  for (const f of fasesTimeline) {
    const val = fechas[f.clave];
    const has = !!val;
    html += `
      <div class="timeline__row" style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; padding:8px 10px; background:${has?'var(--primary-100)':'white'}; border:1px solid var(--border); border-radius:8px">
        <span style="min-width:170px; font-size:13px">${f.icon} ${f.label}: <b>${has?formatFecha(val):'—'}</b></span>
        <input type="date" class="input input--small timeline__input" style="max-width:190px; flex:1" data-fecha-clave="${f.clave}" value="${toDateValue(val)}">
        ${has
          ? `<button class="btn btn--small btn--ghost" data-clear-fecha="${f.clave}" title="Desasignar este estado (borra su fecha)">✕ Quitar</button>`
          : `<button class="btn btn--small btn--primary" data-asignar-fecha="${f.clave}">Asignar</button>`
        }
      </div>`;
  }
  html += `</div>`;
  if (estado==='abandonado') html += `<p class="muted small" style="background:#FFF1F2; padding:8px; border-radius:8px; border:1px solid #FFE4E6">Tema abandonado — no cuenta para el porcentaje global.</p>`;

  // Subtemas
  html += `
    <div class="subtemas">
      <h3 style="font-family:var(--font-hand); margin:0 0 8px">Subapartados — memorización por partes</h3>
      <p class="muted small">Indica qué subapartado está memorizado. El progreso del tema depende de esto antes de los repasos.</p>
      <ul class="subtemas__list" id="subtemasList">
  `;
  if (allSubtemas.length===0) html += `<li class="muted small">Sin subapartados. Añade los epígrafes de tu índice.</li>`;
  for (const s of allSubtemas) {
    const checked = !!checks[s.id];
    html += `<li class="subtemas__item"><input type="checkbox" data-sub="${s.id}" ${checked?'checked':''}> <span class="${checked?'toc-title--hl':''}">${s.titulo}</span> <button class="btn btn--small btn--ghost" data-remove-sub="${s.id}" style="margin-left:auto">✕</button></li>`;
  }
  html += `</ul>
      <div style="display:flex; gap:8px; margin-top:8px">
        <input id="newSubInput" placeholder="Nuevo subapartado..." class="input" style="flex:1">
        <button class="btn btn--small" id="btnAddSub">Añadir</button>
      </div>
    </div>
  `;

  // Índice editable
  html += `
    <div class="indice-area">
      <h3 style="font-family:var(--font-hand)">Índice del tema</h3>
      <p class="muted small">Índice personal editable (Markdown/texto). Se guarda en tu fichero, no en la plantilla.</p>
      <textarea id="indiceTextarea" rows="6" class="textarea" placeholder="- Intro&#10;- Desarrollo&#10;- Conclusión">${(prog.indice||'').replace(/</g,'&lt;')}</textarea>
      <div style="margin-top:8px; display:flex; gap:8px">
        <button class="btn btn--small btn--primary" id="btnGuardarIndice">Guardar índice</button>
        <span class="muted small">Auto-guardado al cambiar de tema</span>
      </div>
    </div>
  `;

  // Repasos
  const repasosCfg = plantilla.metodoTrabajo.repasos;
  html += `<div class="repasos"><h3 style="font-family:var(--font-hand)">Repasos espaciados</h3><p class="muted small">Se generan al marcar “Memorizado”. R10m no se mueve si cae en festivo; resto sí (siguiente hábil). <b>“3 meses” es recurrente: se repite cada 3 meses</b> y se ve en el calendario todas las veces.</p>`;
  if (!prog.repasos || Object.keys(prog.repasos).length===0) {
    html += `<p class="muted small">Sin repasos. Marca el tema como “Memorizado” para generarlos.</p>`;
    if (['empezado','esquematizado','memorizando','no-iniciado'].includes(prog.estado)) {
      html += `<button class="btn btn--small" id="btnForzarRepasos">Generar repasos ahora (usar hoy como fecha memorizado)</button>`;
    }
  } else {
    // opts para recurrencias
    const festivosSetDetail = new Set([
      ...(fichero.calendario.diasNoHabiles || []),
      ...(fichero.calendario.excepciones || []).filter(e=> !e.habil).map(e=> e.fecha)
    ]);
    const calendarioOptsDetail = { festivosSet: festivosSetDetail, recurrent: plantilla.maestros.diasNoHabilesRecurrentes || { sabado:true, domingo:true } };
    for (const rc of repasosCfg) {
      const es10m = rc.id==='r10m';
      const esRecurrente = esRepasoRecurrente(rc);
      if (esRecurrente && prog.fechas?.memorizado) {
        // --- Repasos encadenados: cada 90 días a partir del hecho anterior ---
        const cadena = store.getCadenaRepasos(temaId, rc.id, 12);
        if (cadena.length === 0) continue;
        html += `<div style="margin:8px 0 6px"><b>${rc.etiqueta} ↺ Recurrente cada 3 meses</b> <span class="badge" style="background:#FFE4A3">Encadenado: 2º y siguientes 90 días tras el hecho anterior</span> ${es10m?'<span class="muted small">(no desplaza)</span>':''}<div class="muted small" style="margin-top:4px">Cada repaso se calcula a partir del <b>día en que hiciste el anterior</b>. Si aún no está hecho, se usa su fecha prevista. Marcas cada uno individualmente.</div></div>`;
        for (const occ of cadena) {
          const key = occ.key;
          const hecho = !!occ.hecho;
          const previsto = occ.previstoHabil;
          const previstoOriginal = occ.previsto;
          const desplazado = occ.desplazado;
          const numLabel = occ.n === 0 ? `1º` : `${occ.n+1}º`;
          const etiqueta = occ.n === 0 ? `${rc.etiqueta}` : `${rc.etiqueta} · ${numLabel}`;
          // Resaltar atrasados
          const hoy = hoyISO();
          const atrasado = !hecho && previsto < hoy;
          html += `
          <div class="repaso-row ${hecho?'is-hecho':''}" style="${atrasado ? 'border-color:#FCA5A5; background:#FEF2F2' : (hecho ? 'background:#F0FDF4; border-color:#BBF7D5' : 'background:#FFFBEB; border-color:#FFE4A3')}">
            <div class="repaso-row__left" style="flex:1">
              <input type="checkbox" ${hecho?'checked':''} data-repaso="${key}">
              <div>
                <div><b>${etiqueta} ↺</b> <span class="muted small">${occ.n===0 ? '90 días tras memorizado' : '90 días tras anterior hecho/previsto'}</span> ${atrasado ? '<span class="badge" style="background:#FCA5A5; color:white">Atrasado</span>' : ''}</div>
                <div class="muted small">Previsto: ${formatFecha(previsto)} ${desplazado?`<span class="muted small">(desplazado a hábil, original ${formatFecha(previstoOriginal)})</span>`:''} ${hecho?`· hecho ${formatFecha(occ.hecho)}`:''}</div>
              </div>
            </div>
            <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap">
              ${hecho ? `<input type="date" class="input input--small" style="max-width:150px" data-repaso-fecha="${key}" value="${toDateValue(occ.hecho)}" title="Día en que hiciste el repaso (editable)">` : ''}
              ${hecho ? `<button class="btn btn--small btn--ghost" data-clear-repaso="${key}" title="Quitar fecha de hecho">✕</button>` : ''}
              <span class="badge">${hecho?'✓ Hecho':'Pendiente'}</span>
            </div>
          </div>`;
        }
        // Nota al pie para recurrente
        html += `<div class="muted small" style="padding:6px 8px; background:white; border-radius:6px; border:1px dashed var(--border); margin-top:4px">Mostrando ${cadena.length} siguientes. A partir del 2º, cada fecha es <b>90 días después del hecho anterior</b> (o su previsto si aún no está hecho), desplazada a día hábil si cae en festivo/fin de semana.</div>`;
      } else {
        const r = prog.repasos[rc.id];
        if (!r) continue;
        const hecho = !!r.hecho;
        const previsto = r.previsto || r.previstoHabil;
        html += `
        <div class="repaso-row ${hecho?'is-hecho':''}">
          <div class="repaso-row__left">
            <input type="checkbox" ${hecho?'checked':''} data-repaso="${rc.id}">
            <div>
              <div><b>${rc.etiqueta}</b> ${es10m?'<span class="muted small">(no desplaza)</span>':''}</div>
              <div class="muted small">Previsto: ${formatFecha(previsto)} ${r.previstoOriginal && r.previstoOriginal!==r.previsto?`· original ${formatFecha(r.previstoOriginal)}`:''} ${hecho?`· hecho ${formatFecha(r.hecho)}`:''}</div>
            </div>
          </div>
          <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap">
            ${hecho ? `<input type="date" class="input input--small" style="max-width:150px" data-repaso-fecha="${rc.id}" value="${toDateValue(r.hecho)}" title="Día en que hiciste el repaso (editable)">` : ''}
            ${hecho ? `<button class="btn btn--small btn--ghost" data-clear-repaso="${rc.id}" title="Quitar fecha de hecho">✕</button>` : ''}
            <span class="badge">${hecho?'✓ Hecho':'Pendiente'}</span>
          </div>
        </div>`;
      }
    }
  }
  html += `</div>`;

  html += `<div style="margin-top:16px"><button class="btn btn--small btn--ghost" id="btnVolverIndice2">← Volver al índice</button></div>`;

  detailEl.innerHTML = html;

  // binds — selector de estado con fecha (solo día)
  const selectEstado = $('#selectEstado');
  let estadoPrevio = prog.estado;
  selectEstado?.addEventListener('change', (e)=>{
    const nuevoEstado = e.target.value;
    // si es el mismo, no hacer nada
    if (nuevoEstado === estadoPrevio) return;
    // no-iniciado: desasignar (limpiar todo) con confirmación
    if (nuevoEstado === 'no-iniciado') {
      if (confirm('¿Quitar el estado y borrar todas las fechas de este tema? Esta acción desasigna todos los estados.')) {
        store.desasignarEstado(temaId, 'no-iniciado');
        toast('Estado quitado — tema sin iniciar');
      } else {
        e.target.value = estadoPrevio;
      }
      return;
    }
    // para el resto, abrir diálogo para elegir día/hora
    estadoPrevio = nuevoEstado; // para que al cancelar podamos restaurar visualmente tras notify
    openEstadoFechaDialog(temaId, nuevoEstado);
    // restaurar visualmente el select al estado real tras cerrar diálogo (renderDetail lo re-renderizará)
    // mantener el valor tentativo hasta confirmación; si cancela, el siguiente notify lo restaura
  });
  $('#btnQuitarEstado')?.addEventListener('click', ()=>{
    const estadoActual = store.state.fichero.temas[temaId]?.estado || 'no-iniciado';
    if (confirm(`¿Desasignar el estado "${etiquetaEstado(estadoActual)}"? Se borrará su fecha.`)) {
      store.desasignarEstado(temaId, estadoActual);
      toast('Estado desasignado');
    }
  });
  // timeline fecha editable (solo día)
  detailEl.querySelectorAll('input[data-fecha-clave]').forEach(inp=>{
    inp.addEventListener('change', ()=>{
      const clave = inp.dataset.fechaClave;
      const val = inp.value;
      const progActual = store.state.fichero.temas[temaId];
      if (!val) {
        // si vacían el input, interpretamos como quitar
        if (confirm('¿Borrar la fecha de esta fase?')) store.clearFecha(temaId, clave);
        else inp.value = toDateValue(progActual?.fechas?.[clave]);
        return;
      }
      if (clave==='memorizado' && progActual?.repasos && Object.keys(progActual.repasos).length>0) {
        const tieneHechos = Object.values(progActual.repasos).some(r=>r.hecho);
        if (tieneHechos) {
          if (!confirm('Cambiar la fecha de memorizado recalculará todos los repasos y borrará el progreso de repasos hechos. ¿Continuar?')) {
            inp.value = toDateValue(progActual?.fechas?.[clave]);
            return;
          }
        } else if (!confirm('Cambiar la fecha de memorizado recalculará todas las fechas de repaso. ¿Continuar?')) {
          inp.value = toDateValue(progActual?.fechas?.[clave]);
          return;
        }
      }
      store.setFecha(temaId, clave, val);
      toast(`${FECHA_A_LABEL[clave] || clave} actualizado a ${formatFecha(val)}`);
    });
  });
  detailEl.querySelectorAll('button[data-clear-fecha]').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      const clave = btn.dataset.clearFecha;
      if (confirm(`¿Desasignar "${FECHA_A_LABEL[clave] || clave}"? Se borrará su fecha${clave==='memorizado'?' y los repasos':''}.`)) {
        store.clearFecha(temaId, clave);
        toast('Fecha quitada');
      }
    });
  });
  detailEl.querySelectorAll('button[data-asignar-fecha]').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      const clave = btn.dataset.asignarFecha;
      const inp = detailEl.querySelector(`input[data-fecha-clave="${clave}"]`);
      let val = inp?.value;
      if (!val) val = todayISOValue();
      const estadoParaClave = { 'empezado':'empezado', 'esquematizado':'esquematizado', 'memorizacionInicio':'memorizando', 'memorizado':'memorizado' }[clave];
      if (!inp?.value) {
        openEstadoFechaDialog(temaId, estadoParaClave, val);
      } else {
        store.setFecha(temaId, clave, val);
        toast('Fecha asignada');
      }
    });
  });

  $('#btnToggleAbandono').addEventListener('click', ()=> store.toggleAbandono(temaId));
  $('#btnCerrarDetalle').addEventListener('click', ()=> { location.hash=''; store.setUI({ temaSeleccionado: null }); });
  $('#btnVolverIndice2').addEventListener('click', ()=> { location.hash=''; store.setUI({ temaSeleccionado: null }); });

  // subtemas
  detailEl.querySelectorAll('input[data-sub]').forEach(cb=>{
    cb.addEventListener('change', ()=>{
      const newChecks = { ...checks };
      newChecks[cb.dataset.sub] = cb.checked;
      store.setSubtemas(temaId, newChecks);
    });
  });
  detailEl.querySelectorAll('button[data-remove-sub]').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      const id = btn.dataset.removeSub;
      const newChecks = { ...checks };
      delete newChecks[id];
      // remover de lista custom si existe
      const progCurrent = store.state.fichero.temas[temaId];
      if (progCurrent.subtemasLista) {
        progCurrent.subtemasLista = progCurrent.subtemasLista.filter(s=>s.id!==id);
      }
      // si era del catálogo, no se borra del catálogo, solo check
      store.setSubtemas(temaId, newChecks);
      // forzar refresco lista custom
      if (progCurrent.subtemasLista) {
        store.state.fichero.temas[temaId].subtemasLista = progCurrent.subtemasLista;
        store._guardarEnLocalStorage();
        store.notify();
      }
    });
  });
  $('#btnAddSub').addEventListener('click', ()=>{
    const input = $('#newSubInput');
    const titulo = input.value.trim();
    if (!titulo) return;
    const progCurrent = store.ensureTema(temaId);
    if (!progCurrent.subtemasLista) progCurrent.subtemasLista = [];
    const newId = `custom-${Date.now()}`;
    progCurrent.subtemasLista.push({ id: newId, titulo });
    progCurrent.subtemas[newId] = false;
    input.value='';
    store.state.fichero.meta.actualizado = new Date().toISOString();
    store._guardarEnLocalStorage();
    store.notify();
  });
  $('#newSubInput').addEventListener('keydown', (e)=>{
    if (e.key==='Enter') $('#btnAddSub').click();
  });

  $('#btnGuardarIndice').addEventListener('click', ()=>{
    const val = $('#indiceTextarea').value;
    store.setIndice(temaId, val);
    toast('Índice guardado');
  });
  // auto-save índice on leave handled by store subscription? we save on input blur
  let indiceTimeout;
  $('#indiceTextarea').addEventListener('input', ()=>{
    clearTimeout(indiceTimeout);
    indiceTimeout = setTimeout(()=>{
      store.setIndice(temaId, $('#indiceTextarea').value);
    }, 800);
  });

  detailEl.querySelectorAll('input[data-repaso]').forEach(cb=>{
    cb.addEventListener('change', ()=> {
      const rid = cb.dataset.repaso;
      if (cb.checked) {
        // si acaba de marcar, usar hoy o el valor del input de fecha si existía
        const fechaInput = detailEl.querySelector(`input[data-repaso-fecha="${rid}"]`);
        const fecha = fechaInput?.value || todayISOValue();
        store.setRepasoHecho(temaId, rid, fecha);
      } else {
        store.setRepasoHecho(temaId, rid, null);
      }
    });
  });
  detailEl.querySelectorAll('input[data-repaso-fecha]').forEach(inp=>{
    inp.addEventListener('change', ()=>{
      const rid = inp.dataset.repasoFecha;
      const val = inp.value;
      if (!val) {
        store.setRepasoHecho(temaId, rid, null);
      } else {
        store.setRepasoHecho(temaId, rid, val);
        toast(`Repaso ${rid} marcado como hecho el ${formatFecha(val)}`);
      }
    });
  });
  detailEl.querySelectorAll('button[data-clear-repaso]').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      const rid = btn.dataset.clearRepaso;
      store.setRepasoHecho(temaId, rid, null);
    });
  });
  $('#btnForzarRepasos')?.addEventListener('click', ()=>{
    store.generarRepasos(temaId, new Date().toISOString());
    store.setTemaEstado(temaId, 'repaso-pendiente');
    toast('Repasos generados');
  });
}

// ---- Calendario ----
function renderCalendario() {
  const plantilla = store.state.plantilla;
  const fichero = store.state.fichero;
  if (!plantilla || !fichero) {
    $('#calTitle').textContent = '—';
    $('#calendarGrid').innerHTML = `<p class="muted">Carga una plantilla y un fichero para ver el calendario.</p>`;
    return;
  }
  const { year, month } = store.state.ui.calendario;
  const festivosSet = new Set([
    ...(fichero.calendario.diasNoHabiles || []),
    ...(fichero.calendario.excepciones || []).filter(e=> !e.habil).map(e=> e.fecha)
  ]);
  const recurrent = plantilla.maestros.diasNoHabilesRecurrentes || { sabado:true, domingo:true };
  const mes = generarMes(year, month, { festivosSet, recurrent });

  const monthName = mes.primerDia.toLocaleDateString('es-ES', { month:'long', year:'numeric' });
  $('#calTitle').textContent = monthName;

  // grid header
  const dowNames = ['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'];
  let gridHtml = dowNames.map(d=> `<div class="cal-head">${d}</div>`).join('');
  // offset vacíos
  for(let i=0;i<mes.offset;i++) gridHtml += `<div class="cal-day" style="visibility:hidden"></div>`;

  // para cada día, buscar repasos y notas
  // construir mapa repasos por fecha (solo fecha, sin hora)
  const repasosPorDia = new Map();
  const repasoCfgMap = new Map(plantilla.metodoTrabajo.repasos.map(rc=>[rc.id, rc]));
  const calendarioOpts = { festivosSet, recurrent };
  // 1) Repasos NO recurrentes (r10m, r1d, r1s, r1m) — se muestran una sola vez en su fecha prevista
  for (const tema of plantilla.temas) {
    const prog = fichero.temas[tema.id];
    if (!prog?.repasos) continue;
    for (const [rid, r] of Object.entries(prog.repasos)) {
      const { base } = parseRepasoKey(rid);
      const cfg = repasoCfgMap.get(base) || repasoCfgMap.get(rid);
      if (cfg && esRepasoRecurrente(cfg)) continue; // r3m y cadena r3m_2, etc. se expanden luego
      if (r.hecho) continue; // solo pendientes
      const iso = (r.previsto || r.previstoHabil || '').slice(0,10);
      if (!iso) continue;
      if (!repasosPorDia.has(iso)) repasosPorDia.set(iso, []);
      repasosPorDia.get(iso).push({ tema, rid, recurrente: false });
    }
  }
  // 2) Repasos recurrentes — "3m" encadenado: cada 90 días a partir del hecho anterior
  for (const tema of plantilla.temas) {
    const prog = fichero.temas[tema.id];
    if (!prog?.fechas?.memorizado) continue;
    if (prog.abandonado) continue;
    for (const cfg of plantilla.metodoTrabajo.repasos) {
      if (!esRepasoRecurrente(cfg)) continue;
      const getHecho = (n) => {
        const key = repasoKey(cfg.id, n);
        return prog.repasos?.[key]?.hecho || null;
      };
      const occs = ocurrenciasEnMesEncadenadas(prog.fechas.memorizado, cfg, getHecho, calendarioOpts, year, month);
      for (const o of occs) {
        if (o.hecho) continue; // solo pendientes en calendario
        const iso = o.previstoHabil.slice(0,10);
        if (!repasosPorDia.has(iso)) repasosPorDia.set(iso, []);
        repasosPorDia.get(iso).push({ tema, rid: o.key, recurrente: true, n: o.n, ocurrencia: o });
      }
    }
  }
  const notasPorDia = new Map();
  for (const n of fichero.notas || []) {
    if (!n.vinculo?.valor) continue;
    if (n.vinculo?.tipo==='dia') {
      const iso = n.vinculo.valor.slice(0,10);
      if (!notasPorDia.has(iso)) notasPorDia.set(iso, []);
      notasPorDia.get(iso).push(n);
    } else if (n.vinculo?.tipo==='semana') {
      const monday = getMondayISO(n.vinculo.valor.slice(0,10));
      if (!monday) continue;
      // Expandir nota de semana a sus 7 días (lunes-domingo) para que aparezca en cada día del calendario
      for (let i = 0; i < 7; i++) {
        const iso = toISODate(addDays(parseISODate(monday), i));
        if (!notasPorDia.has(iso)) notasPorDia.set(iso, []);
        notasPorDia.get(iso).push(n);
      }
    }
  }

  const hoy = hoyISO();
  for (const dia of mes.dias) {
    const isHoy = dia.iso===hoy;
    const repasos = repasosPorDia.get(dia.iso) || [];
    const notas = notasPorDia.get(dia.iso) || [];
    const habilClass = dia.habil ? '' : 'is-nohabil';
    const hoyClass = isHoy ? 'is-hoy' : '';
    gridHtml += `
      <div class="cal-day ${habilClass} ${hoyClass}" data-iso="${dia.iso}">
        <div class="cal-day__num">${dia.dia}</div>
        <div class="cal-day__badges">
          ${!dia.habil ? `<span class="badge badge--mini" style="background:#E2E8F0">No hábil</span>` : ''}
          ${repasos.slice(0,3).map(r=> `<span class="badge badge--mini" style="background:${r.recurrente ? '#FFE4A3' : '#BBF7D5'}" title="${r.recurrente ? 'Recurrente cada 3 meses · ocurrencia ' + (r.n+1) : ''}">${r.tema.numero}. ${r.rid}${r.recurrente ? ' ↺' : ''}</span>`).join('')}
          ${repasos.length>3 ? `<span class="muted small">+${repasos.length-3} más</span>` : ''}
          ${notas.slice(0,2).map(n=> `<span class="badge badge--mini" style="background:${n.color}; border-color:${n.color}">${n.texto.slice(0,14)}</span>`).join('')}
        </div>
      </div>`;
  }
  $('#calendarGrid').innerHTML = gridHtml;

  // clicks días -> agenda
  $$('.cal-day', $('#calendarGrid')).forEach(el=>{
    el.addEventListener('click', ()=>{
      const iso = el.dataset.iso;
      if (!iso) return;
      renderAgenda(iso);
    });
  });

  // agenda hoy por defecto
  renderAgenda(hoy);
  renderProximosRepasos();
  renderDiasTrabajados();
}

function renderAgenda(iso) {
  const plantilla = store.state.plantilla;
  const fichero = store.state.fichero;
  if (!plantilla || !fichero) return;
  $('#agendaDate').textContent = formatFecha(iso);
  let html = '';

  // repasos ese día — incluye recurrentes cada 3 meses
  const repasosHoy = [];
  const repasoCfgMapAgenda = new Map(plantilla.metodoTrabajo.repasos.map(rc=>[rc.id, rc]));
  const festivosSetAgenda = new Set([
    ...(fichero.calendario.diasNoHabiles || []),
    ...(fichero.calendario.excepciones || []).filter(e=> !e.habil).map(e=> e.fecha)
  ]);
  const calendarioOptsAgenda = { festivosSet: festivosSetAgenda, recurrent: plantilla.maestros.diasNoHabilesRecurrentes || { sabado:true, domingo:true } };
  for (const tema of plantilla.temas) {
    const prog = fichero.temas[tema.id];
    if (!prog) continue;
    // repasos no recurrentes
    if (prog.repasos) {
      for (const [rid, r] of Object.entries(prog.repasos)) {
        const { base } = parseRepasoKey(rid);
        const cfg = repasoCfgMapAgenda.get(base) || repasoCfgMapAgenda.get(rid);
        if (cfg && esRepasoRecurrente(cfg)) continue; // se maneja como cadena encadenada
        const previsto = (r.previsto || r.previstoHabil || '').slice(0,10);
        if (previsto===iso) repasosHoy.push({ tema, rid, r, prog, recurrente:false });
      }
    }
    // repasos recurrentes encadenados (r3m cada 90 días a partir del hecho anterior)
    if (prog.fechas?.memorizado && !prog.abandonado) {
      for (const cfg of plantilla.metodoTrabajo.repasos) {
        if (!esRepasoRecurrente(cfg)) continue;
        const getHecho = (n) => {
          const key = repasoKey(cfg.id, n);
          return prog.repasos?.[key]?.hecho || null;
        };
        const occs = generarRecurrenciasEncadenadas(prog.fechas.memorizado, cfg, getHecho, calendarioOptsAgenda, { maxOcurrencias: 36 });
        for (const o of occs) {
          if (o.previstoHabil.slice(0,10) === iso) {
            const r = prog.repasos?.[o.key] || { previsto: o.previsto, previstoHabil: o.previstoHabil, hecho: o.hecho };
            // sincroniza hecho de la ocurrencia
            r.hecho = o.hecho;
            repasosHoy.push({ tema, rid: o.key, r, prog, recurrente:true, n: o.n, ocurrencia: o });
            break; // una ocurrencia por tema/cfg por día
          }
        }
      }
    }
  }
  if (repasosHoy.length) {
    html += `<div class="muted small" style="margin-bottom:6px">Repasos previstos (${repasosHoy.length})</div>`;
    for (const {tema, rid, r, recurrente, n} of repasosHoy) {
      const label = recurrente ? `${rid} ↺ cada 3m${n>0 ? ' · x'+(n+1) : ''}` : rid;
      const extra = recurrente ? '<span class="muted small" title="Repaso de mantenimiento, se repite cada 3 meses"> (mantenimiento cada 3 meses)</span>' : '';
      if (r.hecho) {
        html += `<div class="repaso-row is-hecho"><div style="flex:1"><b>T${tema.numero}</b> ${tema.titulo.slice(0,48)} — ${label} ✓${extra} <span class="muted small">hecho ${formatFecha(r.hecho)}</span></div><div style="display:flex; gap:6px; align-items:center"><input type="date" data-agenda-repaso-fecha="${tema.id}:${rid}" value="${toDateValue(r.hecho)}" class="input input--small" style="max-width:140px" title="Día en que hiciste el repaso"><button class="btn btn--small" data-toggle-repaso="${tema.id}:${rid}">Deshacer</button></div></div>`;
      } else {
        html += `<div class="repaso-row"><div><b>T${tema.numero}</b> ${tema.titulo.slice(0,48)} — ${label}${extra}</div><button class="btn btn--small" data-toggle-repaso="${tema.id}:${rid}">Hecho</button></div>`;
      }
    }
  } else {
    html += `<p class="muted small">Sin repasos este día.</p>`;
  }

  // notas — filtrado correcto por día o semana
  const notas = (fichero.notas||[]).filter(n=>{
    if (!n.vinculo?.valor) return false;
    if (n.vinculo.tipo==='dia') return n.vinculo.valor.slice(0,10)===iso;
    if (n.vinculo.tipo==='semana') return sameWeek(n.vinculo.valor, iso);
    return false;
  });
  if (notas.length) {
    html += `<div class="muted small" style="margin:10px 0 6px">Notas vinculadas</div>`;
    for (const n of notas) html += `<div class="note-sticky" style="background:${n.color}; min-height:auto; padding:10px; margin-bottom:6px"><div class="note-sticky__text" style="font-size:13px">${n.texto}</div></div>`;
  }

  // festivo info
  const festivosSet = new Set(fichero.calendario.diasNoHabiles || []);
  if (festivosSet.has(iso)) html += `<p class="muted small" style="margin-top:8px">📅 Día marcado como no hábil (festivo).</p>`;
  const exc = (fichero.calendario.excepciones||[]).find(e=> e.fecha===iso);
  if (exc) html += `<p class="muted small">🩺 Excepción: ${exc.motivo} — ${exc.habil?'Hábil':'No hábil'}</p>`;

  // es habil?
  const fecha = new Date(iso);
  const habil = esHabil(fecha, {
    festivosSet,
    recurrent: plantilla.maestros.diasNoHabilesRecurrentes
  });
  html += `<p class="muted small" style="margin-top:8px">Estado: ${habil?'Hábil ✅':'No hábil 🚫'}</p>`;

  $('#agendaContent').innerHTML = html;
  // bind toggle repasos
  $$('[data-toggle-repaso]', $('#agendaContent')).forEach(btn=>{
    btn.addEventListener('click', ()=>{
      const [temaId, rid] = btn.dataset.toggleRepaso.split(':');
      store.toggleRepaso(temaId, rid);
      renderCalendario();
    });
  });
  $$('[data-agenda-repaso-fecha]', $('#agendaContent')).forEach(inp=>{
    inp.addEventListener('change', ()=>{
      const [temaId, rid] = inp.dataset.agendaRepasoFecha.split(':');
      const val = inp.value;
      if (!val) store.setRepasoHecho(temaId, rid, null);
      else store.setRepasoHecho(temaId, rid, val);
      renderCalendario();
    });
  });
}

function renderProximosRepasos() {
  const plantilla = store.state.plantilla;
  const fichero = store.state.fichero;
  if (!plantilla || !fichero) { $('#proximosRepasos').innerHTML=''; return; }
  const festivosSet = new Set([
    ...(fichero.calendario.diasNoHabiles || []),
    ...(fichero.calendario.excepciones || []).filter(e=> !e.habil).map(e=> e.fecha)
  ]);
  const calendarioOpts = { festivosSet, recurrent: plantilla.maestros.diasNoHabilesRecurrentes || { sabado:true, domingo:true } };
  const hoy = hoyISO();
  const repasoCfgMap = new Map(plantilla.metodoTrabajo.repasos.map(rc=>[rc.id, rc]));
  const todos = [];
  for (const tema of plantilla.temas) {
    const prog = fichero.temas[tema.id];
    if (!prog) continue;
    if (prog.abandonado) continue;
    // repasos no recurrentes
    if (prog.repasos) {
      for (const [rid, r] of Object.entries(prog.repasos)) {
        const { base } = parseRepasoKey(rid);
        const cfg = repasoCfgMap.get(base) || repasoCfgMap.get(rid);
        if (cfg && esRepasoRecurrente(cfg)) continue;
        if (r.hecho) continue;
        const fecha = r.previsto || r.previstoHabil;
        if (!fecha) continue;
        const iso = fecha.slice(0,10);
        if (iso < hoy) {
          // aún mostrar atrasados, pero los incluimos igual (orden por fecha)
        }
        todos.push({ tema, rid, fecha: iso, raw: r, recurrente:false });
      }
    }
    // repasos recurrentes encadenados — próximas ocurrencias cada 90 días a partir del hecho anterior
    if (prog.fechas?.memorizado) {
      for (const cfg of plantilla.metodoTrabajo.repasos) {
        if (!esRepasoRecurrente(cfg)) continue;
        const getHecho = (n) => {
          const key = repasoKey(cfg.id, n);
          return prog.repasos?.[key]?.hecho || null;
        };
        const prox = proximasOcurrenciasEncadenadas(prog.fechas.memorizado, cfg, getHecho, calendarioOpts, hoy, 1);
        for (const o of prox) {
          if (o.hecho) continue; // ya hecho, no listar
          todos.push({ tema, rid: o.key, fecha: o.previstoHabil.slice(0,10), raw: prog.repasos?.[o.key] || { hecho:null }, recurrente:true, n: o.n, ocurrencia: o });
        }
      }
    }
  }
  todos.sort((a,b)=> a.fecha.localeCompare(b.fecha));
  const proximos = todos.slice(0,8);
  if (!proximos.length) { $('#proximosRepasos').innerHTML='<p class="muted small">Sin repasos pendientes. ¡Vas al día!</p>'; return; }
  $('#proximosRepasos').innerHTML = proximos.map(p=> `
    <div class="repaso-row"><div><b>${formatFecha(p.fecha)}</b> — T${p.tema.numero} ${p.rid}${p.recurrente ? ' ↺' : ''}${p.recurrente && p.n>0 ? ' · x'+(p.n+1) : ''}<br><span class="muted small">${p.tema.titulo.slice(0,52)}${p.recurrente ? ' — mantenimiento cada 3 meses' : ''}</span></div><button class="btn btn--small" data-prox="${p.tema.id}:${p.rid}">✓</button></div>
  `).join('');
  $$('[data-prox]').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      const [tid, rid] = btn.dataset.prox.split(':');
      store.toggleRepaso(tid, rid);
    });
  });
}

function renderDiasTrabajados() {
  // Simple: contar días con algún repaso hecho o tema avanzado
  // Para tracking real, guardamos en fichero.calendario.diasTrabajados (Set)
  const fichero = store.state.fichero;
  const dias = fichero?.calendario?.diasTrabajados || [];
  const count = dias.length;
  $('#diasTrabajados').innerHTML = `<div class="muted small">${count} días marcados como trabajados</div><div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:6px">${dias.slice(-14).map(d=> `<span class="badge">${formatFecha(d)}</span>`).join('')}</div>`;
}

// ---- Notas ----
function renderNotas() {
  const fichero = store.state.fichero;
  if (!fichero) { $('#notasGrid').innerHTML='<p class="muted">Sin fichero</p>'; return; }
  const filtroFecha = $('#filtroNotaFecha').value;
  let notas = [...(fichero.notas||[])];
  if (filtroFecha) notas = notas.filter(n=>{
    if (!n.vinculo?.valor) return false;
    if (n.vinculo.tipo==='dia') return n.vinculo.valor.slice(0,10)===filtroFecha;
    if (n.vinculo.tipo==='semana') return sameWeek(n.vinculo.valor, filtroFecha);
    return false;
  });

  if (!notas.length) {
    $('#notasGrid').innerHTML = `<p class="muted" style="grid-column:1/-1; text-align:center; padding:40px">Sin notas. Crea una con “+ Nueva nota”. Puedes vincularla a un día o semana y elegir color pastel o custom.</p>`;
    return;
  }
  $('#notasGrid').innerHTML = notas.map(n=> {
    let vinculoLabel = 'Sin vínculo';
    if (n.vinculo?.tipo && n.vinculo.tipo!=='ninguno' && n.vinculo.valor) {
      if (n.vinculo.tipo==='semana') {
        const monday = getMondayISO(n.vinculo.valor);
        vinculoLabel = `📅 semana del ${formatFecha(monday || n.vinculo.valor)}`;
      } else {
        vinculoLabel = `📅 ${n.vinculo.tipo}: ${formatFecha(n.vinculo.valor)}`;
      }
    }
    return `
    <div class="note-sticky" style="background:${n.color}">
      <div class="note-sticky__text">${n.texto.replace(/</g,'&lt;')}</div>
      <div class="note-sticky__meta">
        ${vinculoLabel}
      </div>
      <div class="note-sticky__actions">
        <button class="btn btn--small" data-edit-nota="${n.id}">Editar</button>
        <button class="btn btn--small btn--ghost" data-del-nota="${n.id}">Borrar</button>
      </div>
    </div>
  `;
  }).join('');

  $$('[data-del-nota]').forEach(btn=>{
    btn.addEventListener('click', ()=> {
      if (confirm('¿Borrar nota?')) store.removeNota(btn.dataset.delNota);
    });
  });
  $$('[data-edit-nota]').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      const nota = fichero.notas.find(x=>x.id===btn.dataset.editNota);
      if (!nota) return;
      openNotaDialog(nota);
    });
  });
}

let editingNotaId = null;
function openNotaDialog(nota=null) {
  const dialog = $('#dialogNota');
  editingNotaId = nota?.id || null;
  $('#notaTexto').value = nota?.texto || '';
  $('#notaColor').value = nota?.color || '#FFF5A0';
  $$('.color-swatch').forEach(s=> s.classList.toggle('is-selected', s.dataset.color=== (nota?.color || '#FFF5A0')));
  $('#notaVinculoTipo').value = nota?.vinculo?.tipo || 'dia';
  $('#notaVinculoValor').value = nota?.vinculo?.valor ? nota.vinculo.valor.slice(0,10) : '';
  // show/hide date when tipo ninguno
  $('#notaVinculoValor').style.display = $('#notaVinculoTipo').value==='ninguno' ? 'none' : 'block';
  dialog.showModal();
}
function closeNotaDialog() { $('#dialogNota').close(); editingNotaId=null; }

// ---- Ajustes: gestión de temas (full width) ----
let ajustesTemasBusqueda = '';
let ajustesTemasFiltroAgrup = 'todas';
let ajustesTemasFiltroLibro = 'todos';

function renderMaestroTemas() {
  const plantilla = store.state.plantilla;
  const wrap = $('#maestroTemas');
  const info = $('#ajustesTemasInfo');
  if (!plantilla || !wrap) return;

  // Poblar filtros del toolbar
  const selAgrup = $('#ajustesFiltroAgrup');
  const selLibro = $('#ajustesFiltroLibro');
  if (selAgrup && selAgrup.options.length <= 1) {
    // se puebla dinámicamente en cada render si cambia plantilla
  }
  if (selAgrup) {
    const current = ajustesTemasFiltroAgrup;
    selAgrup.innerHTML = `<option value="todas">Todas las temáticas</option>` + plantilla.maestros.agrupaciones.map(a=> `<option value="${a.id}" ${a.id===current?'selected':''}>${a.nombre}</option>`).join('');
  }
  if (selLibro) {
    const currentL = ajustesTemasFiltroLibro;
    selLibro.innerHTML = `<option value="todos">Todos los libros</option><option value="sin-libro" ${currentL==='sin-libro'?'selected':''}>Sin libro</option>` + plantilla.maestros.libros.map(l=> `<option value="${l.id}" ${l.id===currentL?'selected':''}>${l.nombre}</option>`).join('');
  }

  let temas = [...plantilla.temas].sort((a,b)=> a.numero - b.numero);
  const total = temas.length;

  if (ajustesTemasBusqueda) {
    const q = ajustesTemasBusqueda.toLowerCase();
    temas = temas.filter(t=> String(t.numero).includes(q) || t.titulo.toLowerCase().includes(q) || t.id.toLowerCase().includes(q));
  }
  if (ajustesTemasFiltroAgrup !== 'todas') temas = temas.filter(t=> t.agrupacionId === ajustesTemasFiltroAgrup);
  if (ajustesTemasFiltroLibro !== 'todos') {
    if (ajustesTemasFiltroLibro === 'sin-libro') temas = temas.filter(t=> !t.libroId);
    else temas = temas.filter(t=> t.libroId === ajustesTemasFiltroLibro);
  }

  if (info) info.textContent = `${temas.length} de ${total} temas${temas.length!==total?' (filtrados)':''} — editar título, temática y libro se guarda al instante.`;

  if (temas.length===0) {
    wrap.innerHTML = `<p class="muted small" style="padding:16px; text-align:center">Sin temas con esos filtros.</p>`;
    return;
  }

  let html = `<table class="temas-table"><thead><tr><th style="width:48px">Nº</th><th>Título</th><th>Temática</th><th>Libro</th><th style="width:72px">Acciones</th></tr></thead><tbody>`;
  for (const tema of temas) {
    html += `<tr data-tema-row="${tema.id}">
      <td class="tema-num">${tema.numero}</td>
      <td><input class="input input--tabla tema-titulo-input" data-tema-titulo="${tema.id}" value="${tema.titulo.replace(/"/g,'&quot;')}" /></td>
      <td><select class="select select--tabla" data-tema-agrup="${tema.id}">${plantilla.maestros.agrupaciones.map(a=> `<option value="${a.id}" ${a.id===tema.agrupacionId?'selected':''}>${a.nombre}</option>`).join('')}</select></td>
      <td><select class="select select--tabla" data-tema-libro="${tema.id}"><option value="">Sin libro</option>${plantilla.maestros.libros.map(l=> `<option value="${l.id}" ${l.id===tema.libroId?'selected':''}>${l.nombre}</option>`).join('')}</select></td>
      <td><button class="btn btn--small btn--ghost" data-del-tema="${tema.id}" title="Borrar tema">✕</button></td>
    </tr>`;
  }
  html += `</tbody></table>`;
  wrap.innerHTML = html;

  // binds
  wrap.querySelectorAll('input[data-tema-titulo]').forEach(inp=>{
    let tOut;
    inp.addEventListener('input', ()=>{
      clearTimeout(tOut);
      tOut = setTimeout(()=>{
        const tema = plantilla.temas.find(t=>t.id===inp.dataset.temaTitulo);
        if (tema) { tema.titulo = inp.value.trim(); store._guardarEnLocalStorage(); store.notify(); }
      }, 400);
    });
    inp.addEventListener('change', ()=>{
      const tema = plantilla.temas.find(t=>t.id===inp.dataset.temaTitulo);
      if (tema) { tema.titulo = inp.value.trim(); store._guardarEnLocalStorage(); toast('Título actualizado'); }
    });
  });
  wrap.querySelectorAll('select[data-tema-agrup]').forEach(sel=>{
    sel.addEventListener('change', ()=>{
      const tema = plantilla.temas.find(t=>t.id===sel.dataset.temaAgrup);
      if (tema) { tema.agrupacionId = sel.value; store._guardarEnLocalStorage(); store.notify(); toast('Temática asignada'); }
    });
  });
  wrap.querySelectorAll('select[data-tema-libro]').forEach(sel=>{
    sel.addEventListener('change', ()=>{
      const tema = plantilla.temas.find(t=>t.id===sel.dataset.temaLibro);
      if (tema) { tema.libroId = sel.value || null; store._guardarEnLocalStorage(); store.notify(); toast('Libro asignado'); }
    });
  });
  wrap.querySelectorAll('button[data-del-tema]').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      const id = btn.dataset.delTema;
      const tema = plantilla.temas.find(t=>t.id===id);
      if (!tema) return;
      if (!confirm(`¿Borrar tema ${tema.numero}. ${tema.titulo.slice(0,60)}? También se borrará su progreso.`)) return;
      plantilla.temas = plantilla.temas.filter(t=>t.id!==id);
      // borrar progreso asociado
      if (store.state.fichero?.temas?.[id]) { delete store.state.fichero.temas[id]; }
      store._guardarEnLocalStorage();
      store.notify();
      toast('Tema borrado');
    });
  });
}

function addTemaDesdeAjustes() {
  const plantilla = store.state.plantilla;
  if (!plantilla) { toast('Carga una plantilla primero'); return; }
  const maxNum = Math.max(0, ...plantilla.temas.map(t=>t.numero));
  const nextNum = maxNum + 1;
  const agrupDefault = plantilla.maestros.agrupaciones[0]?.id || 'lengua';
  const id = `t${String(nextNum).padStart(2,'0')}${Date.now().toString(36).slice(-2)}`;
  plantilla.temas.push({
    id,
    numero: nextNum,
    titulo: `Nuevo tema ${nextNum}`,
    agrupacionId: agrupDefault,
    libroId: null,
    subtemas: [],
    indiceMarkdown: ''
  });
  // ordenar por numero
  plantilla.temas.sort((a,b)=> a.numero - b.numero);
  store._guardarEnLocalStorage();
  store.notify();
  // enfocar filtro para verlo
  ajustesTemasBusqueda = '';
  const el = $('#ajustesBuscarTema'); if (el) el.value='';
  toast(`Tema ${nextNum} añadido`);
}

// ---- Ajustes Maestros ----
function renderMaestros() {
  const plantilla = store.state.plantilla;
  const fichero = store.state.fichero;
  if (!plantilla) return;

  // Agrupaciones
  $('#maestroAgrupaciones').innerHTML = plantilla.maestros.agrupaciones.map(a=> `
    <div class="maestro-row">
      <div style="display:flex; gap:8px; align-items:center">
        <input type="color" value="${a.color}" data-agrup-color="${a.id}" />
        <input class="input input--small" style="width:160px" value="${a.nombre}" data-agrup-nombre="${a.id}" />
        <span class="muted small">${a.id}</span>
      </div>
      <button class="btn btn--small btn--ghost" data-del-agrup="${a.id}">✕</button>
    </div>
  `).join('');
  // bind
  $$('[data-agrup-color]').forEach(inp=>{
    inp.addEventListener('change', ()=>{
      const agrup = plantilla.maestros.agrupaciones.find(x=>x.id===inp.dataset.agrupColor);
      if (agrup) { agrup.color = inp.value; store._guardarEnLocalStorage(); store.notify(); }
    });
  });
  $$('[data-agrup-nombre]').forEach(inp=>{
    inp.addEventListener('change', ()=>{
      const agrup = plantilla.maestros.agrupaciones.find(x=>x.id===inp.dataset.agrupNombre);
      if (agrup) { agrup.nombre = inp.value; store._guardarEnLocalStorage(); store.notify(); }
    });
  });
  $$('[data-del-agrup]').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      if (!confirm(`¿Borrar agrupación ${btn.dataset.delAgrup}? Los temas quedarán sin agrupación.`)) return;
      plantilla.maestros.agrupaciones = plantilla.maestros.agrupaciones.filter(a=>a.id!==btn.dataset.delAgrup);
      store._guardarEnLocalStorage(); store.notify();
    });
  });

  // Libros
  $('#maestroLibros').innerHTML = plantilla.maestros.libros.map(l=> `
    <div class="maestro-row">
      <div style="display:flex; gap:8px; align-items:center">
        <input class="input input--small" style="width:140px" value="${l.nombre}" data-libro-nombre="${l.id}" />
        <select class="select select--small" data-libro-agrup="${l.id}">
          <option value="">(sin agrupación)</option>
          ${plantilla.maestros.agrupaciones.map(a=> `<option value="${a.id}" ${a.id===l.agrupacionId?'selected':''}>${a.nombre}</option>`).join('')}
        </select>
        <span class="muted small">${l.id}</span>
      </div>
      <button class="btn btn--small btn--ghost" data-del-libro="${l.id}">✕</button>
    </div>
  `).join('');
  // libro agrup selector for new libro
  $('#newLibroAgrup').innerHTML = `<option value="">(sin agrupación)</option>` + plantilla.maestros.agrupaciones.map(a=> `<option value="${a.id}">${a.nombre}</option>`).join('');
  $$('[data-libro-nombre]').forEach(inp=>{
    inp.addEventListener('change', ()=>{
      const libro = plantilla.maestros.libros.find(x=>x.id===inp.dataset.libroNombre);
      if (libro) { libro.nombre = inp.value; store._guardarEnLocalStorage(); store.notify(); }
    });
  });
  $$('[data-libro-agrup]').forEach(sel=>{
    sel.addEventListener('change', ()=>{
      const libro = plantilla.maestros.libros.find(x=>x.id===sel.dataset.libroAgrup);
      if (libro) { libro.agrupacionId = sel.value || null; store._guardarEnLocalStorage(); store.notify(); }
    });
  });
  $$('[data-del-libro]').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      if (!confirm(`¿Borrar libro ${btn.dataset.delLibro}?`)) return;
      plantilla.maestros.libros = plantilla.maestros.libros.filter(l=>l.id!==btn.dataset.delLibro);
      // poner temas de ese libro a null
      for (const t of plantilla.temas) if (t.libroId===btn.dataset.delLibro) t.libroId = null;
      store._guardarEnLocalStorage(); store.notify();
    });
  });

  // Festivos
  const diasNoHabiles = fichero?.calendario?.diasNoHabiles || [];
  const excepciones = fichero?.calendario?.excepciones || [];
  $('#maestroFestivos').innerHTML = `
    <div class="muted small" style="margin-bottom:6px">Festivos (días no hábiles fijos): ${diasNoHabiles.length}</div>
    <div style="display:flex; flex-wrap:wrap; gap:6px">
      ${diasNoHabiles.map(d=> `<span class="badge">${formatFecha(d)} <button data-del-festivo="${d}" style="border:none; background:none; cursor:pointer">✕</button></span>`).join('') || '<span class="muted small">Ninguno</span>'}
    </div>
    <div class="muted small" style="margin:10px 0 6px">Excepciones (ej. médico): ${excepciones.length}</div>
    <div style="display:flex; flex-wrap:wrap; gap:6px">
      ${excepciones.map(e=> `<span class="badge">${formatFecha(e.fecha)} — ${e.motivo} <button data-del-exc="${e.fecha}" style="border:none; background:none; cursor:pointer">✕</button></span>`).join('') || '<span class="muted small">Ninguna</span>'}
    </div>
  `;
  $$('[data-del-festivo]').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      const lista = fichero.calendario.diasNoHabiles.filter(d=> d!==btn.dataset.delFestivo);
      store.setDiasNoHabiles(lista);
    });
  });
  $$('[data-del-exc]').forEach(btn=>{
    btn.addEventListener('click', ()=> store.removeExcepcion(btn.dataset.delExc));
  });
}

// ---- Tabs & routing ----
function setupTabs() {
  $$('.tab').forEach(tab=>{
    tab.addEventListener('click', ()=>{
      const target = tab.dataset.tab;
      $$('.tab').forEach(t=> t.classList.toggle('is-active', t===tab));
      $$('.view').forEach(v=> v.classList.toggle('is-active', v.id===`view-${target}`));
      history.replaceState(null,'',`#${target}`);
    });
  });
  // hash init
  const hash = location.hash.replace('#','');
  if (hash && ['libreta','calendario','notas','ajustes'].includes(hash)) {
    $(`.tab[data-tab="${hash}"]`)?.click();
  }
  if (hash.startsWith('/tema/')) {
    const id = hash.split('/')[2];
    store.setUI({ temaSeleccionado: id });
    $(`.tab[data-tab="libreta"]`)?.click();
  }
  window.addEventListener('hashchange', ()=>{
    const h = location.hash.replace('#','');
    if (h.startsWith('/tema/')) {
      const id = h.split('/')[2];
      store.setUI({ temaSeleccionado: id });
      $(`.tab[data-tab="libreta"]`)?.click();
      // ensure view
      $$('.tab').forEach(t=> t.classList.toggle('is-active', t.dataset.tab==='libreta'));
      $$('.view').forEach(v=> v.classList.toggle('is-active', v.id==='view-libreta'));
    } else if (['libreta','calendario','notas','ajustes'].includes(h)) {
      $(`.tab[data-tab="${h}"]`)?.click();
      store.setUI({ temaSeleccionado: null });
    } else if (h==='') {
      store.setUI({ temaSeleccionado: null });
    }
  });
}

// ---- Plantilla loading ----
async function cargarPlantillaPorUrl(url) {
  try {
    const plantilla = await cargarPlantilla(url);
    store.setPlantilla(plantilla);
    toast(`Plantilla cargada: ${plantilla.meta.nombre}`);
  } catch (e) {
    toast(`Error: ${e.message}`, 4000);
    console.error(e);
  }
}
async function cargarPlantillaPorId(id) {
  const entry = PLANTILLAS_MANIFEST.find(p=>p.id===id);
  if (!entry) { toast('Plantilla no encontrada'); return; }
  await cargarPlantillaPorUrl(entry.url);
}

// ---- Init ----
async function init() {
  setupTabs();

  // Filtros bindings
  $('#filtroAgrupacion').addEventListener('change', e=> store.setUI({ filtroAgrupacion: e.target.value }));
  $('#filtroLibro').addEventListener('change', e=> store.setUI({ filtroLibro: e.target.value }));
  $('#filtroEstado').addEventListener('change', e=> store.setUI({ filtroEstado: e.target.value }));
  let busquedaTO;
  $('#filtroBusqueda').addEventListener('input', e=>{
    clearTimeout(busquedaTO);
    busquedaTO = setTimeout(()=> store.setUI({ busqueda: e.target.value }), 250);
  });
  $('#selectorPlantilla').addEventListener('change', ()=> {}); // handled by button
  $('#btnCargarPlantilla').addEventListener('click', ()=>{
    const id = $('#selectorPlantilla').value;
    cargarPlantillaPorId(id);
  });
  $('#inputPlantillaFile').addEventListener('change', async (e)=>{
    const file = e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      const errores = validarPlantilla(json);
      if (errores.length) { toast('Plantilla inválida: '+errores[0], 4000); return; }
      store.setPlantilla(json);
      toast('Plantilla importada');
    } catch (err) { toast('Error al importar plantilla'); console.error(err); }
  });

  // File actions
  $('#btnNuevo').addEventListener('click', ()=>{
    if (store.state.fichero && store.state.dirty && !confirm('Tienes cambios sin guardar. ¿Crear fichero vacío igualmente?')) return;
    const plantilla = store.state.plantilla;
    if (!plantilla) { toast('Carga primero una plantilla'); return; }
    const now = new Date().toISOString();
    store.setFichero({
      meta: { plantillaId: plantilla.meta.id, plantillaVersion: plantilla.meta.version, creado: now, actualizado: now },
      calendario: { fechaInicio: now.slice(0,10), diasNoHabiles: [...(plantilla.maestros.festivosPorDefecto||[])], excepciones: [], diasTrabajados: [] },
      temas: {},
      notas: []
    });
    store.state.fileHandle = null;
    store.state.dirty = true;
    store.notify();
    toast('Fichero vacío creado — recuerda Guardar');
  });
  $('#btnAbrir').addEventListener('click', async ()=>{
    try {
      const res = await store.abrirFicheroConPicker();
      if (res?.abort) return;
      // si fichero trae plantillaId distinto, intentar autoload plantilla
      const fid = store.state.fichero?.meta?.plantillaId;
      if (fid && fid !== store.state.plantilla?.meta?.id) {
        const manifest = PLANTILLAS_MANIFEST.find(p=>p.id===fid);
        if (manifest) {
          await cargarPlantillaPorUrl(manifest.url);
        } else {
          toast(`Fichero de plantilla "${fid}" — carga manualmente la plantilla correspondiente`, 4000);
        }
      }
      toast('Fichero cargado');
    } catch (e) {
      toast('Error al abrir fichero: '+e.message, 4000);
      console.error(e);
    }
  });
  $('#btnGuardar').addEventListener('click', async ()=>{
    if (!store.state.fichero) { toast('Nada que guardar'); return; }
    try {
      const res = await store.guardarFichero();
      toast(res.method==='fileHandle' ? 'Guardado en fichero' : 'Descargado JSON (guárdalo en tu Drive si quieres)');
    } catch (e) { toast('Error al guardar'); console.error(e); }
  });

  // calendario nav
  $('#calPrev').addEventListener('click', ()=>{
    let { year, month } = store.state.ui.calendario;
    month--; if (month<0){ month=11; year--; }
    store.setUI({ calendario: { year, month } });
  });
  $('#calNext').addEventListener('click', ()=>{
    let { year, month } = store.state.ui.calendario;
    month++; if (month>11){ month=0; year++; }
    store.setUI({ calendario: { year, month } });
  });
  $('#calHoy').addEventListener('click', ()=>{
    store.setUI({ calendario: { year: new Date().getFullYear(), month: new Date().getMonth() } });
    renderAgenda(hoyISO());
  });
  $('#btnMarcarHoyTrabajado').addEventListener('click', ()=>{
    const hoy = hoyISO();
    const fich = store.state.fichero;
    if (!fich.calendario.diasTrabajados) fich.calendario.diasTrabajados=[];
    if (!fich.calendario.diasTrabajados.includes(hoy)) {
      fich.calendario.diasTrabajados.push(hoy);
      store.updateFichero({ calendario: fich.calendario });
      toast('Hoy marcado como trabajado');
    } else toast('Ya estaba marcado');
  });

  // notas
  $('#btnNuevaNota').addEventListener('click', ()=> openNotaDialog());
  $('#btnCancelarNota').addEventListener('click', ()=> closeNotaDialog());
  $('#formNota').addEventListener('submit', (e)=>{
    e.preventDefault();
    const texto = $('#notaTexto').value.trim();
    if (!texto) return;
    const color = $('#notaColor').value;
    const tipo = $('#notaVinculoTipo').value;
    const valor = $('#notaVinculoValor').value || null;
    const vinculo = tipo==='ninguno' ? { tipo:'ninguno', valor:null } : { tipo, valor };
    if (editingNotaId) {
      store.updateNota(editingNotaId, { texto, color, vinculo });
      toast('Nota actualizada');
    } else {
      store.addNota({ texto, color, vinculo });
      toast('Nota creada');
    }
    closeNotaDialog();
  });
  $$('.color-swatch').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      $('#notaColor').value = btn.dataset.color;
      $$('.color-swatch').forEach(s=> s.classList.remove('is-selected'));
      btn.classList.add('is-selected');
    });
  });
  $('#notaColor').addEventListener('input', (e)=>{
    $$('.color-swatch').forEach(s=> s.classList.toggle('is-selected', s.dataset.color===e.target.value));
  });
  $('#notaVinculoTipo').addEventListener('change', ()=>{
    $('#notaVinculoValor').style.display = $('#notaVinculoTipo').value==='ninguno' ? 'none' : 'block';
  });
  $('#filtroNotaFecha').addEventListener('change', ()=> renderNotas());
  $('#btnLimpiarFiltroNota').addEventListener('click', ()=> { $('#filtroNotaFecha').value=''; renderNotas(); });

  // dialogo estado fecha (solo día)
  $('#btnCancelarEstadoFecha')?.addEventListener('click', ()=> {
    closeEstadoFechaDialog();
    store.notify(); // restaura select si se canceló
  });
  $('#dialogEstadoFecha')?.addEventListener('cancel', ()=>{
    // Esc
    setTimeout(()=> store.notify(), 0);
  });
  $('#dialogEstadoFecha')?.addEventListener('close', ()=> {
    // si se cerró sin confirmar, restaurar
    if (estadoFechaPending.temaId) {
      store.notify();
    }
    estadoFechaPending = { temaId:null, nuevoEstado:null };
  });
  $('#btnQuitarEstadoFecha')?.addEventListener('click', ()=>{
    const { temaId, nuevoEstado } = estadoFechaPending;
    if (!temaId || !nuevoEstado) return;
    const clave = ESTADO_A_FECHA[nuevoEstado];
    if (clave) {
      if (confirm(`¿Desasignar "${FECHA_A_LABEL[clave] || clave}"? Se borrará su fecha${clave==='memorizado'?' y los repasos':''}.`)) {
        store.clearFecha(temaId, clave);
        toast('Estado desasignado');
        closeEstadoFechaDialog();
      }
    } else if (nuevoEstado==='no-iniciado') {
      store.desasignarEstado(temaId, 'no-iniciado');
      closeEstadoFechaDialog();
    }
  });
  $('#formEstadoFecha')?.addEventListener('submit', (e)=>{
    e.preventDefault();
    const { temaId, nuevoEstado } = estadoFechaPending;
    const val = $('#estadoFechaInput').value;
    if (!temaId || !nuevoEstado) return;
    if (!val) { toast('Selecciona fecha'); return; }
    store.setTemaEstado(temaId, nuevoEstado, val);
    toast(`${etiquetaEstado(nuevoEstado)} asignado a ${formatFecha(val)}`);
    closeEstadoFechaDialog();
  });

  // maestros adds
  $('#btnAddAgrup').addEventListener('click', ()=>{
    const nombre = $('#newAgrupNombre').value.trim();
    if (!nombre) return;
    const color = $('#newAgrupColor').value;
    const id = nombre.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'') || `agrup-${Date.now()}`;
    store.state.plantilla.maestros.agrupaciones.push({ id, nombre, color });
    $('#newAgrupNombre').value='';
    store._guardarEnLocalStorage(); store.notify(); toast('Temática añadida');
  });
  $('#btnAddLibro').addEventListener('click', ()=>{
    const nombre = $('#newLibroNombre').value.trim();
    if (!nombre) return;
    const agrup = $('#newLibroAgrup').value || null;
    const id = nombre.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'') || `libro-${Date.now()}`;
    store.state.plantilla.maestros.libros.push({ id, nombre, agrupacionId: agrup });
    $('#newLibroNombre').value='';
    store._guardarEnLocalStorage(); store.notify(); toast('Libro añadido');
  });
  $('#btnAddFestivo').addEventListener('click', ()=>{
    const fecha = $('#newFestivoFecha').value;
    if (!fecha) return;
    const lista = store.state.fichero.calendario.diasNoHabiles || [];
    if (!lista.includes(fecha)) lista.push(fecha);
    store.setDiasNoHabiles(lista);
    $('#newFestivoFecha').value='';
    toast('Festivo añadido');
  });
  $('#btnAddExcepcion').addEventListener('click', ()=>{
    const fecha = $('#newExcepcionFecha').value;
    const motivo = $('#newExcepcionMotivo').value.trim() || 'Excepción';
    if (!fecha) return;
    store.addExcepcion({ fecha, motivo, habil:false });
    $('#newExcepcionFecha').value=''; $('#newExcepcionMotivo').value='';
    toast('Excepción añadida');
  });

  // Ajustes — temas toolbar
  $('#ajustesBuscarTema')?.addEventListener('input', (e)=>{
    ajustesTemasBusqueda = e.target.value;
    renderMaestroTemas();
  });
  $('#ajustesFiltroAgrup')?.addEventListener('change', (e)=>{
    ajustesTemasFiltroAgrup = e.target.value;
    renderMaestroTemas();
  });
  $('#ajustesFiltroLibro')?.addEventListener('change', (e)=>{
    ajustesTemasFiltroLibro = e.target.value;
    renderMaestroTemas();
  });
  $('#btnAddTema')?.addEventListener('click', ()=> addTemaDesdeAjustes());

  $('#btnExportPlantilla').addEventListener('click', ()=>{
    if (!store.state.plantilla) return;
    descargarJSON(store.state.plantilla, `plantilla-${store.state.plantilla.meta.id}.json`);
  });
  $('#btnExportFichero').addEventListener('click', ()=>{
    if (!store.state.fichero) return;
    descargarJSON(store.state.fichero, `opotracker-${store.state.fichero.meta.plantillaId}-${new Date().toISOString().slice(0,10)}.json`);
  });
  $('#inputFicheroImport').addEventListener('change', async (e)=>{
    const file = e.target.files[0];
    if (!file) return;
    const text = await file.text();
    const json = JSON.parse(text);
    store.setFichero(json);
    toast('Fichero importado');
  });

  // store subscribe -> re-render
  store.subscribe(()=> {
    renderHeader();
    renderFiltros();
    renderToc();
    renderDetail();
    renderCalendario();
    renderNotas();
    renderMaestros();
    renderMaestroTemas();
  });

  // carga inicial: si hay plantilla en LS, usarla; si no, intentar cargar lengua por defecto sin sobrescribir fichero si ya hay uno
  if (!store.state.plantilla) {
    // intentar cargar lengua si no hay nada
    try {
      const manifest = PLANTILLAS_MANIFEST.find(p=>p.id==='lengua-literatura-secundaria');
      const res = await fetch(manifest.url);
      if (res.ok) {
        const plantilla = await res.json();
        // solo autoload si no hay fichero previo con otra plantilla
        if (!store.state.fichero) {
          store.setPlantilla(plantilla);
        } else if (store.state.fichero.meta.plantillaId===plantilla.meta.id) {
          store.state.plantilla = plantilla;
          store._guardarEnLocalStorage();
          store.notify();
        } else {
          // hay fichero de otra plantilla, no autoload; dejar selector
          renderHeader(); renderFiltros(); renderToc();
        }
      }
    } catch (e) { console.warn('No se pudo autoload plantilla', e); }
  }

  // primer render
  renderHeader();
  renderFiltros();
  renderToc();
  renderDetail();
  renderCalendario();
  renderNotas();
  renderMaestros();
  renderMaestroTemas();

  // redirect de 404.html
  const redirect = sessionStorage.redirect;
  delete sessionStorage.redirect;
  if (redirect && redirect !== location.href) {
    history.replaceState(null,'', redirect);
  }
}

init();
