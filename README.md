# OpoTracker

**Tracking de estudio para oposiciones — 100% frontend, GitHub Pages.**

App Vanilla JS (Vite) que lee/escribe un fichero JSON que **tú controlas** (local o en tu Drive personal, flujo tipo draw.io). Sin backend. Plantillas configurables en `templates/`.

> Plantilla de referencia: **Profesorado de Secundaria — Lengua Castellana y Literatura (72 temas)** en `templates/lengua-literatura.json`.

## Características (requerimientos `docs/requerimientos.md` v1.0)

- **General y configurable**: cualquier oposición = un JSON en `templates/` validado contra `_schema.json`. Agrupaciones, libros, colores y repasos configurables.
- **Método de trabajo**: registro de `empezado` (leer/subrayar) → `esquematizado` → `memorizando` → `memorizado` → 5 repasos espaciados (10 min, 1 día, 1 semana, 1 mes, 3 meses). El 100% se alcanza al completar el repaso de **1 mes** (validado). R10m **no desplaza** a día hábil; resto sí (siguiente hábil).
- **Días hábiles**: sábados/domingos no hábiles por defecto + maestro editable de festivos y excepciones (médico, etc.). Si un repaso cae en no hábil, pasa al siguiente hábil.
- **Temas**: 72 temas con estado, índice editable por tema, subapartados con checklist (creados por el usuario), barra de progreso por tema y global. Tema abandonado → tachado y **no cuenta** en global. Tema completado → subrayado rotulador con animación.
- **Agrupaciones**: por temática (Lengua rosa #FFB6D9, Teoría lavanda #D8B4FE, Literatura verde #BBF7D5) y por libro (configurables en Ajustes).
- **Calendario**: vista mensual con días hábiles/no hábiles, repasos y notas; agenda del día y próximos repasos; tracking de días trabajados.
- **Notas sticky**: vinculadas a día o semana, colores pastel + selector hex custom.
- **Libreta**: estética puntos escolar, tipografía **Architects Daughter**, portada índice con enlaces a fichas.
- **Persistencia**: `localStorage` (cache) + File System Access API (sobrescribe fichero elegido) + descarga/upload JSON. **Drive**: el usuario abre/guarda su JSON desde su Drive personal vía selector del navegador (sin proyecto GCP), idéntico a draw.io.
- **GH Pages**: SPA estática, hash routing, sin servidor.

## Uso

### Local
```bash
npm install
npm run dev     # http://localhost:5173
npm run build   # genera dist/
npm run preview
```

### GitHub Pages
- Repo: `OpoTracker` → URL `https://<usuario>.github.io/OpoTracker/`
- `vite.config.js` ya tiene `base: '/OpoTracker/'`.
- Workflow en `.github/workflows/deploy.yml` hace build y publica `dist/` en `gh-pages` en cada push a `main`.

### Plantillas
- `templates/_schema.json` — contrato.
- `templates/lengua-literatura.json` — 72 temas (validado: bloques sin `[Libro X]` tienen `libroId: null`, `subtemas: []` siempre, el usuario los crea).
- `templates/_ejemplo-minima.json` — 2 temas para pruebas.
- Para crear otra oposición, copia `_ejemplo-minima.json`, cambia `meta` y `temas`, valida contra `_schema.json` e impórtala en la app (Ajustes → Importar plantilla) o añádela al manifest en `src/app.js`.

### Fichero de usuario
```json
{
  "meta": { "plantillaId": "lengua-literatura-secundaria", "plantillaVersion": "1.0.0", "...": "..." },
  "calendario": { "fechaInicio": "2026-09-01", "diasNoHabiles": ["2026-10-12"], "excepciones": [], "diasTrabajados": [] },
  "temas": { "t01": { "estado": "repaso-pendiente", "fechas": {...}, "subtemas": {...}, "indice": "...", "repasos": {...} } },
  "notas": [{ "id": "n01", "texto": "...", "color": "#FFF5A0", "vinculo": { "tipo": "dia", "valor": "2026-09-11" } }]
}
```
Flujo: **Nuevo** → elige plantilla → estudia → **Guardar** (si tu navegador soporta File System Access, sobrescribe; si no, descarga). Para Drive, guarda ese JSON en tu Drive y la próxima vez **Abrir** → selecciona el fichero desde Drive (el picker del SO/navegador ya muestra Drive si lo tienes integrado).

## Estructura
```
templates/          # plantillas (general, configurable)
public/templates/   # copiado a dist/ para GH Pages
src/
  app.js            # bootstrap + render
  domain/calendar.js # días hábiles, calcularRepasos (R10m sin desplazamiento)
  domain/progress.js # fórmula 100% en R1m
  storage/store.js   # store vanilla + localStorage + File API
  templates/loader.js
  styles/main.css   # libreta puntos, #90D5FF, Architects Daughter
```

## Licencia
MIT — ver `LICENSE`.
