# OpoTracker — Documento de Requerimientos Funcionales y Técnicos

> **Estado:** VALIDADO — v1.0 congelada  
> **Versión:** 1.0.0 — 2026-08-31  
> **Origen:** `requerimientos.txt:1-131`  
> **Objetivo del documento:** Especificación congelada tras validación del cliente (2026-08-31). Guía la implementación.

---

## 1. Objetivo y visión

**OpoTracker** es una aplicación **100% frontend, sin backend propio**, desplegada en **GitHub Pages** como SPA estática, para hacer **tracking del estudio de oposiciones por temas** con calendario, repasos espaciados y progreso.

- **General y configurable:** cualquier oposición se define como una **plantilla** en la carpeta `templates/`. Los datos concretos del fichero `requerimientos.txt` (Profesorado de Secundaria — Lengua Castellana y Literatura) son **una plantilla más**, no lógica hardcodeada.
- **Persistencia local-first:** la app lee/escribe un **fichero de datos del usuario** (JSON) que vive en local o en **Google Drive** (vía picker tipo draw.io). Sin ese fichero, la app arranca vacía / con demo. No hay base de datos centralizada.
- **Estética:** libreta de puntos escolar, tipografía manuscrita legible.

---

## 2. Alcance

### 2.1 Dentro del alcance (v1)
- SPA estática publicable en GitHub Pages.
- Sistema de plantillas (`templates/`).
- Maestro configurable (categorías, libros, festivos).
- Calendario + cálculo de días hábiles + planificación de repasos.
- CRUD de temas/subtemas, estados, índices, abandono y progreso.
- Agrupaciones por temática y por libro.
- Notas tipo sticky vinculadas a fechas.
- Import/export del fichero de datos + integración Drive (lectura/escritura).
- Sistema de diseño definido.

### 2.2 Fuera del alcance (v1)
- Backend, autenticación propia, multiusuario realtime, notificaciones push, app nativa.
- Integración automática con Google Calendar (posible v2 si se solicita).
- Edición colaborativa concurrente.

---

## 3. Arquitectura técnica

### 3.1 Stack validado — Vanilla JS (sin framework)
| Capa | Decisión validada | Motivo |
|------|-------------------|--------|
| SPA | **Vite + Vanilla JS (ES Modules) + Web Components / JS modular** | Requisito cliente §12.5: VanillaJS para GH Pages, cero dependencias de framework |
| Routing | Hash routing (`#/temas/:id`, `#/calendario`) + `404.html` fallback | Compatible GH Pages sin servidor; sin bundler de framework |
| Estado | Store vanilla (pub/sub + `localStorage` cache) | Estado 100% cliente, sin backend |
| Fechas | Utilidades nativas `Date` + helpers propios (sin `date-fns` para reducir bundle) | Suficiente para días hábiles; `date-fns` opcional si se justifica |
| Estilos | CSS variables + CSS puro (sin Tailwind) | Paleta `#90D5FF` y theming libreta, bundle mínimo |
| Persistencia | `localStorage` (cache) + File System Access API + `<input type="file">` / descarga JSON. **Drive:** el usuario abre/guarda su fichero desde su Drive personal vía selector de ficheros del navegador (flujo draw.io), sin OAuth propio ni backend | Validado §12.6: sin proyecto GCP, solo fichero externo |
| Deploy | `gh-pages` branch / GitHub Actions | GH Pages repo `OpoTracker` |
| Licencia | **MIT** | Validado §12.8 |

### 3.2 Hosting GitHub Pages
- Build estático a `dist/` → publicado en `gh-pages` (Vite `base: ./` o `/OpoTracker/`).
- Repo validado: **`OpoTracker`** → URL `https://<usuario>.github.io/OpoTracker/` (validado §12.7).
- Todo el código debe funcionar sin servidor (rutas relativas, hash routing).

### 3.3 Estructura de carpetas propuesta
```
/
├── docs/
│   └── requerimientos.md        # este documento (v1.0 VALIDADO)
├── templates/
│   ├── lengua-literatura.json   # plantilla Profesorado Lengua y Literatura (datos de requerimientos.txt:32-115)
│   ├── _schema.json             # JSON Schema de plantilla
│   └── _ejemplo-minima.json     # plantilla mínima de ejemplo (2 temas)
├── public/
│   └── 404.html
├── src/
│   ├── app.js                   # bootstrap hash-router
│   ├── domain/                  # modelos: tema, repaso, calendario, nota (vanilla JS)
│   ├── templates/               # loader y validador de plantillas
│   ├── storage/                 # adapters: localStorage, file (File System Access / download)
│   ├── calendar/                # lógica días hábiles + planificación repasos
│   ├── components/              # web components / funciones render libreta, calendario, notas
│   └── styles/                  # CSS variables, libreta puntos, tipografía
└── data/                        # (gitignored) ficheros de usuario de ejemplo
```

---

## 4. Modelo de plantillas (generalización)

### 4.1 Principio
Nada de `requerimientos.txt:32-126` va hardcodeado. Todo vive en un JSON de plantilla. Cambiar de oposición = cambiar de JSON.

### 4.2 `templates/_schema.json` (contrato)
```json
{
  "meta": {
    "id": "lengua-literatura-secundaria",
    "nombre": "Profesorado Secundaria - Lengua Castellana y Literatura",
    "version": "1.0.0",
    "descripcion": "...",
    "autor": "..."
  },
  "config": {
    "paleta": {
      "primary": "#90D5FF",
      "agrupaciones": {
        "lengua": "#FFB6D9",
        "teoria-literaria": "#D8B4FE",
        "literatura": "#BBF7D5"
      }
    },
    "tipografia": { "principal": "Architects Daughter", "fallback": "cursive, sans-serif" },
    "estetica": "libreta-puntos"
  },
  "maestros": {
    "agrupaciones": [
      { "id": "lengua", "nombre": "Lengua", "color": "#FFB6D9" },
      { "id": "teoria-literaria", "nombre": "Teoría literaria", "color": "#D8B4FE" },
      { "id": "literatura", "nombre": "Literatura", "color": "#BBF7D5" }
    ],
    "libros": [
      { "id": "libro-1", "nombre": "Libro 1", "agrupacionId": "lengua" },
      { "id": "libro-2", "nombre": "Libro 2", "agrupacionId": null },
      { "id": "libro-3", "nombre": "Libro 3", "agrupacionId": null },
      { "id": "libro-4", "nombre": "Libro 4", "agrupacionId": null }
    ],
    "diasNoHabilesRecurrentes": { "sabado": true, "domingo": true },
    "festivosPorDefecto": ["2026-01-01", "2026-01-06"]
  },
  "temas": [
    {
      "id": "t01",
      "numero": 1,
      "titulo": "Lenguaje y comunicación. Competencia lingüística y competencia comunicativa.",
      "agrupacionId": "lengua",
      "libroId": "libro-1",
      "subtemas": [],
      "indiceMarkdown": ""
    }
  ],
  "metodoTrabajo": {
    "fases": ["no-iniciado", "empezado", "esquematizado", "memorizando", "memorizado", "repaso-pendiente", "completado", "abandonado"],
    "repasos": [
      { "id": "r10m", "etiqueta": "10 min", "offset": "10m" },
      { "id": "r1d", "etiqueta": "1 día", "offset": "1d" },
      { "id": "r1s", "etiqueta": "1 semana", "offset": "7d" },
      { "id": "r1m", "etiqueta": "1 mes", "offset": "30d" },
      { "id": "r3m", "etiqueta": "3 meses", "offset": "90d" }
    ]
  }
}
```

### 4.3 Reglas de generalización
- **RF-G01:** La app debe funcionar con cualquier JSON que valide contra `_schema.json`. Sin `temas`, muestra estado vacío con CTA "Cargar plantilla".
- **RF-G02:** `agrupaciones` y `libros` son totalmente configurables por plantilla (nombres, colores, cardinalidad). Los colores de `requerimientos.txt:122-125` son valores por defecto de la plantilla de Lengua, no constantes globales.
- **RF-G03:** `metodoTrabajo.repasos` es configurable por plantilla (número, etiqueta y offset). Los 5 repasos del fichero son el default.
- **RF-G04:** Validación al cargar plantilla: esquema + unicidad de IDs + referencias `agrupacionId`/`libroId` existentes.

---

## 5. Modelo de datos de usuario (fichero Drive/local)

Fichero JSON del usuario (ej. `opotracker-lengua-2026.json`), **separado de la plantilla**. La plantilla aporta catálogo; el fichero de usuario aporta progreso.

```json
{
  "meta": { "plantillaId": "lengua-literatura-secundaria", "plantillaVersion": "1.0.0", "creado": "2026-08-31", "actualizado": "2026-08-31" },
  "calendario": {
    "fechaInicio": "2026-09-01",
    "diasNoHabiles": ["2026-10-12", "2026-12-25", "2026-12-08"],
    "excepciones": [{ "fecha": "2026-09-15", "motivo": "Médico", "habil": false }]
  },
  "temas": {
    "t01": {
      "estado": "memorizado",
      "abandonado": false,
      "fechas": { "empezado": "2026-09-01", "esquematizado": "2026-09-03", "memorizacionInicio": "2026-09-04", "memorizado": "2026-09-10" },
      "subtemas": { "t01-s01": true, "t01-s02": false },
      "indice": "- Mi índice personalizado...",
      "repasos": {
        "r10m": { "previsto": "2026-09-10T10:10:00", "hecho": "2026-09-10T10:12:00" },
        "r1d": { "previsto": "2026-09-11", "hecho": null },
        "r1s": { "previsto": "2026-09-18", "hecho": null },
        "r1m": { "previsto": "2026-10-10", "hecho": null },
        "r3m": { "previsto": "2026-12-10", "hecho": null }
      }
    }
  },
  "notas": [
    { "id": "n01", "texto": "Repasar Góngora", "color": "#FFF5A0", "vinculo": { "tipo": "dia", "valor": "2026-09-11" }, "pos": { "x": 20, "y": 40 } }
  ]
}
```

**RF-D01:** Si `plantillaVersion` del fichero != plantilla cargada, mostrar aviso de migración y no perder datos.
**RF-D02:** Tema abandonado (`abandonado: true`) no computa en porcentajes globales (cfr. `requerimientos.txt:18`).

---

## 6. Requerimientos funcionales detallados

### 6.1 RF-CAL — Calendario y días hábiles
| ID | Descripción | Origen |
|----|-------------|--------|
| RF-CAL-01 | Vista calendario mensual/semanal con días hábiles/no hábiles diferenciados, navegable | `requerimientos.txt:1` |
| RF-CAL-02 | Cálculo de día hábil: sábados y domingos no hábiles por defecto; + lista editable de festivos y excepciones (ej. médico) | `requerimientos.txt:14-15` |
| RF-CAL-03 | Maestro de días no hábiles: CRUD (fecha, motivo, recurrente anual sí/no) | `requerimientos.txt:15` |
| RF-CAL-04 | Tracking de días de trabajo: marcar día como trabajado / no trabajado, con contador | `requerimientos.txt:2` |
| RF-CAL-05 | Si una fecha calculada cae en no hábil, desplaza **al siguiente día hábil** (recursivo). Aplica a repasos **excepto R10m** | `requerimientos.txt:14` + validación §12.2 |
| RF-CAL-06 | Vista "hoy" con agenda del día: repasos previstos + temas en curso |

**Regla de negocio RN-CAL-01:** `siguienteHabil(fecha) = fecha si es hábil; sino siguienteHabil(fecha+1d)`.

### 6.2 RF-MET — Método de trabajo y repasos espaciados
| ID | Descripción | Origen |
|----|-------------|--------|
| RF-MET-01 | Registrar por tema: `fechaEmpezado` (leer y subrayar) | `requerimientos.txt:4` |
| RF-MET-02 | Registrar `fechaEsquematizado` | `requerimientos.txt:5` |
| RF-MET-03 | Registrar `rangoMemorizacion` (inicio + días empleados + tarjetas) y `fechaMemorizado` | `requerimientos.txt:6` |
| RF-MET-04 | Al marcar `memorizado`, generar automáticamente 5 repasos: 10 min, 1 día, 1 semana, 1 mes, 3 meses tras `fechaMemorizado`. Ajuste a día hábil para todos **excepto R10m** (validado: R10m cae siempre el mismo día aunque sea festivo/fin de semana) | `requerimientos.txt:7-12` + §12.2 |
| RF-MET-05 | Cada repaso es marcable como hecho/pendiente. Reprogramable manualmente. | Implícito |
| RF-MET-06 | Intervalos de repaso configurables por plantilla (`metodoTrabajo.repasos`) | Generalización |

**RN-MET-01 (validada §12.2):** `previsto = fechaMemorizado + offset`; `previstoHabil = previsto` si `offset==10m`; en otro caso `previstoHabil = siguienteHabil(previsto)`.

### 6.3 RF-TEM — Temas, subtemas, estados y progreso
| ID | Descripción | Origen |
|----|-------------|--------|
| RF-TEM-01 | Listado de temas con estado: `no-iniciado | empezado | esquematizado | memorizando | memorizado | repaso-pendiente | completado | abandonado` + fase de repaso actual | `requerimientos.txt:18` |
| RF-TEM-02 | Acción "Abandonar / Recuperar tema". Abandonado no cuenta en % global | `requerimientos.txt:18` |
| RF-TEM-03 | Cada tema tiene índice editable (Markdown/rich text) independiente de la plantilla | `requerimientos.txt:19` |
| RF-TEM-04 | Barra de progreso **por tema** y **global**. 100% del tema = completado repaso de 1 mes (R1m). El repaso de 3 meses es extra / mantenimiento. Barra global = media de temas no abandonados | `requerimientos.txt:20` |
| RF-TEM-05 | Desglose de progreso de memorización por **subapartados** (check por subtema). `% memorizado tema = subtemas marcados / total subtemas` | `requerimientos.txt:21` |
| RF-TEM-06 | Ficha de tema: título, agrupación, libro, índice, timeline de fechas, checklist subtemas, lista repasos | — |
| RF-TEM-07 | Búsqueda y filtros: por estado, agrupación, libro, texto | — |

**Fórmula de progreso (VALIDADA §12.1 — 100% al completar R1m):**
```
progresoTema = 0% si no-iniciado
             = 15% si empezado
             = 35% si esquematizado
             = 35% + 30% * (subtemasHechos/total) si memorizando/m memorizado sin repasos
             = 65% + 10% si R10m hecho
             + 10% si R1d hecho
             + 10% si R1s hecho
             + 15% si R1m hecho  → 100%
             (R3m no suma, marca "mantenimiento")
progresoGlobal = avg(progresoTema) sobre temas no abandonados
```
> Validado: el 100% se alcanza al completar el repaso del mes (`requerimientos.txt:20`). R3m es mantenimiento, no suma.

### 6.4 RF-AGR — Agrupaciones
| ID | Descripción | Origen |
|----|-------------|--------|
| RF-AGR-01 | Agrupar y filtrar por **temática** (ej. Lengua / Teoría literaria / Literatura) | `requerimientos.txt:23-24` |
| RF-AGR-02 | Agrupar y filtrar por **libro** | `requerimientos.txt:25` |
| RF-AGR-03 | Configuración de maestros: CRUD de agrupaciones y libros (nombre, color, asignación) accesible desde Ajustes | `requerimientos.txt:131` |
| RF-AGR-04 | Colores por agrupación visibles en listado, calendario y libreta | `requerimientos.txt:126` |

### 6.5 RF-NOT — Notas sticky
| ID | Descripción | Origen |
|----|-------------|--------|
| RF-NOT-01 | Crear/editar/borrar/mover notas tipo post-it | `requerimientos.txt:28` |
| RF-NOT-02 | Vincular nota a un **día** o a una **semana** del calendario | `requerimientos.txt:28` |
| RF-NOT-03 | Color por nota: paleta pastel predefinida (amarillo, azul, rojo, verde) + selector hex custom | `requerimientos.txt:28` |
| RF-NOT-04 | Notas visibles en calendario (badge) y en panel lateral filtrado por fecha | — |
| RF-NOT-05 | Drag & drop dentro del calendario (opcional v1.1 si añade complejidad) | — |

### 6.6 RF-STO — Persistencia (local + Drive) — validado §12.6
| ID | Descripción | Origen |
|----|-------------|--------|
| RF-STO-01 | Al abrir la app sin fichero cargado, estado vacío + CTA "Cargar plantilla" / "Abrir fichero" / "Importar JSON" | `requerimientos.txt:129` |
| RF-STO-02 | **Guardar local:** descarga JSON y `localStorage` como cache. Botón "Guardar" / autoguardado con debounce. Si el navegador soporta File System Access API, "Guardar" sobrescribe el fichero elegido; si no, descarga | `requerimientos.txt:129` |
| RF-STO-03 | **Google Drive (sin backend/OAuth propio):** el usuario gestiona su fichero en su Drive personal. La app solo abre/guarda **ficheros que el usuario selecciona** vía selector del sistema (`<input type="file">` + File System Access). El navegador muestra Drive si el usuario lo tiene disponible (como draw.io: el picker es el del navegador/SO, no un Picker de Google Cloud del proyecto). No se crea proyecto GCP ni se pide scope `drive.file` | `requerimientos.txt:129` + §12.6 |
| RF-STO-04 | Indicador de estado: guardado / cambios sin guardar / error | — |
| RF-STO-05 | Importar plantilla distinta sin perder progreso: merge por `id` de tema | — |
| RF-STO-06 | Sin backend: nunca se envían datos a servidor propio | `requerimientos.txt:129` |

> Nota validada: Drive es **fichero externo del usuario** (flujo draw.io). La app no autentica contra Google; solo lee/escribe el JSON que el usuario abre. Si en el futuro se quiere Picker nativo de Google Drive, se añadirá como mejora opcional con credenciales propias.

### 6.7 RF-DIS — Sistema de diseño
| ID | Descripción | Origen |
|----|-------------|--------|
| RF-DIS-01 | Paleta base `#90D5FF` como primario, derivados para fondos/bordes | `requerimientos.txt:118` |
| RF-DIS-02 | Tema completado → **subrayado rotulador** con animación (CSS `background-size` transition) | `requerimientos.txt:119` |
| RF-DIS-03 | Tema abandonado → **tachado** | `requerimientos.txt:120` |
| RF-DIS-04 | Estética **libreta de puntos** (dot grid) como fondo | `requerimientos.txt:121` |
| RF-DIS-05 | Colores por agrupación: Lengua rosa chansey, Teoría lavanda, Literatura verde césped (configurables) | `requerimientos.txt:122-125` |
| RF-DIS-06 | Tipografía manuscrita **Architects Daughter** (Google Fonts, licencia SIL OFL gratuita) + fallback `cursive` | `requerimientos.txt:126` |
| RF-DIS-07 | Visualización temas como **libreta**: portada = índice con enlaces a páginas de tema (anclas / paginación) | `requerimientos.txt:127` |
| RF-DIS-08 | Responsive: móvil (1 col), tablet, desktop. Libreta adapta a scroll vertical en móvil | — |
| RF-DIS-09 | Modo impresión / export PDF de índice (nice-to-have) | — |

---

## 7. Requerimientos no funcionales

| ID | Descripción | Criterio de aceptación |
|----|-------------|------------------------|
| RNF-01 | SPA estática sin backend, publicable en GH Pages | `npm run build` genera `dist/` servible sin server |
| RNF-02 | Tiempo de carga inicial < 2s en 4G, bundle < 300kB gz | Lighthouse Performance >= 90 |
| RNF-03 | Accesibilidad AA | Lighthouse A11y >= 90, navegación teclado completa |
| RNF-04 | Datos 100% en cliente; Drive solo con consentimiento | No hay llamadas a dominio propio salvo GH Pages |
| RNF-05 | Compatibilidad: Chrome, Firefox, Safari, Edge (últimas 2 versiones) | Test manual |
| RNF-06 | Internacionalización preparada (i18n key-based), v1 solo `es-ES` | Textos no hardcodeados en componentes |
| RNF-07 | Validación de plantillas y ficheros corruptos con mensajes claros | Tests unitarios |

---

## 8. Plantilla de referencia: Lengua y Literatura — validado §12.3 y §12.4

Se materializará en `templates/lengua-literatura.json` con **72 temas** extraídos de `requerimientos.txt:31-115`:

- **Lengua (Libro 1: 16 temas + Libro 2: 8 temas) = 24 temas**
- **Teoría literaria (8 + 8) = 16 temas** (incluye bloque sin libro explícito + Libro 3)
- **Literatura (14 + 19) = 33 temas** (incluye Libro 4)

Decisiones validadas:
- **§12.3 — Libros:** los temas de bloques sin etiqueta `[Libro X]` explícita se crean con `libroId: null`; el usuario los asignará manualmente en Ajustes → Maestros (no se infiere).
- **§12.4 — Subtemas:** `subtemas: []` siempre vacío de inicio; los crea el usuario por tema. La plantilla no trae subtemas predefinidos. `indiceMarkdown: ""` vacío.

---

## 9. Flujos de usuario principales

### F1 — Primera visita
1. Usuario abre GH Pages → ve landing "Bienvenido a OpoTracker" + 3 CTAs: *Cargar plantilla de ejemplo*, *Importar JSON local*, *Abrir desde Drive*.
2. Elige plantilla Lengua y Literatura → ve libreta con índice de 72 temas (0% progreso).
3. Configura festivos si quiere → guarda fichero (descarga o Drive).

### F2 — Estudiar un tema
1. Click en tema del índice → ficha tema.
2. Marca "Empezado" (auto-fecha hoy) → barra 15%.
3. Marca "Esquematizado" → 35%.
4. Marca subtemas memorizados → % memorización sube.
5. Marca "Memorizado" → se generan 5 repasos con fechas ajustadas a días hábiles → estado "Repaso pendiente".

### F3 — Repaso
1. En calendario ve repasos del día (badge).
2. Marca repaso como hecho → progreso del tema sube; al completar R1m → tema 100%.

### F4 — Notas
1. En calendario, botón "+ Nota" → elige color → vincula a día/semana → aparece en calendario y panel.

---

## 10. Validaciones y casos borde

- Tema con 0 subtemas: % memorización = 100% si está memorizado, 0% si no.
- Todos los temas abandonados: progreso global = 0% + mensaje "No hay temas activos".
- Festivo recurrente (ej. 01-01 anual) debe expandirse por año.
- Fichero Drive revocado / sin permisos → mensaje y fallback a descarga local.
- Plantilla con IDs duplicados → error de validación bloqueante.

---

## 11. Plan de entrega (tras validación — Vanilla JS + GH Pages)

| Fase | Entregable | Estado |
|------|------------|--------|
| 1 | Scaffold **Vite Vanilla JS** + GH Pages + `templates/_schema.json` + `lengua-literatura.json` + validador | pendiente |
| 2 | Dominio calendario + días hábiles (R10m sin desplazamiento) + tests | pendiente |
| 3 | UI libreta + listado temas + progreso (100% en R1m) + estados | pendiente |
| 4 | Notas sticky + maestro configurable (asignación manual libros) | pendiente |
| 5 | Storage local (`localStorage` + File System Access / descarga) + flujo fichero Drive del usuario (sin OAuth) | pendiente |
| 6 | Pulido diseño (rotulador, libreta puntos, Architects Daughter) + responsive + a11y | pendiente |
| 7 | Deploy GH Pages `OpoTracker` + README + guía de creación de plantillas + LICENSE MIT | pendiente |

---

## 12. Respuestas de validación (2026-08-31)

1. **Progreso:** 100% al completar repaso de **1 mes** (R1m). Validado.
2. **Repaso 10 min:** **Siempre el mismo día**, aunque sea festivo/fin de semana (sin desplazamiento a hábil).
3. **Libros:** `libroId: null` para bloques sin etiqueta; asignación manual por el usuario.
4. **Subtemas:** Los crea siempre el usuario; plantilla con `subtemas: []`.
5. **Stack:** **VanillaJS** (Vite vanilla) para GH Pages.
6. **Drive:** Sin proyecto GCP. Fichero en Drive personal del usuario, abierto/guardado vía selector de ficheros del navegador (flujo draw.io).
7. **Repo:** **`OpoTracker`** → `https://<usuario>.github.io/OpoTracker/`.
8. **Licencia:** **MIT**.

---

## 13. Criterios de aceptación del documento

**VALIDADO el 2026-08-31.** Todas las preguntas de §12 respondidas y reflejadas en el documento (§3, §5, §6, §8). Esquema de plantilla §4.2 aprobado con ajustes (subtemas vacíos, `libroId: null` donde no hay etiqueta). Documento congelado como v1.0; autoriza inicio de implementación.

---

*Fin del documento.*
