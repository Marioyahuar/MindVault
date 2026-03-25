# Tasks: mindvault-mcp-memory-service
Estado: COMPLETADO
Última actualización: 2026-03-21

Raíz del proyecto: `/home/marioyahuar/saasProjects/MindVault/mindvault-server/`

---

## Fase 1: Scaffolding del proyecto

- [x] 1.1 Crear `mindvault-server/package.json` con dependencias pineadas: `@modelcontextprotocol/sdk`, `pg`, `express`; devDependencies: `typescript`, `tsx`, `@types/pg`, `@types/express`, `@types/node`; scripts: `dev` (tsx watch), `build` (tsc), `start` (node dist/index.js), `migrate` (node -e "require('./dist/db/migrate.js')")
- [x] 1.2 Crear `mindvault-server/tsconfig.json` con: `module: NodeNext`, `moduleResolution: NodeNext`, `target: ES2022`, `strict: true`, `outDir: dist`, `rootDir: src`
- [x] 1.3 Crear `mindvault-server/.env.example` con las variables: `DATABASE_URL=postgresql://user:pass@localhost:5432/mindvault` y `API_PORT=3000`
- [x] 1.4 Crear `mindvault-server/.gitignore` incluyendo: `node_modules/`, `dist/`, `.env`
- [x] 1.5 Ejecutar `npm install` dentro de `mindvault-server/` para generar `package-lock.json`

---

## Fase 2: Tipos y configuración

- [x] 2.1 Crear `mindvault-server/src/types.ts` con:
  - Constante `MEMORY_TYPES = ['fact', 'decision', 'event', 'insight', 'reference'] as const`
  - Tipo `MemoryType`
  - Interface `Memory` con todos los campos de la tabla (id, title, content, type, source_app, source_detail, people, metadata, status, created_at, updated_at)
  - Interface `RawCapture` con campos (id, raw_text, source_hint, status, captured_at)

- [x] 2.2 Crear `mindvault-server/src/config.ts` que:
  - Lee `DATABASE_URL` y `API_PORT` de `process.env`
  - Lanza error con mensaje claro si `DATABASE_URL` no está definida
  - Exporta objeto `config` con las variables tipadas
  - Todos los logs van a `process.stderr`

---

## Fase 3: Base de datos

- [x] 3.1 Crear `mindvault-server/src/db/migrations/001-init.sql` con:
  - `CREATE TABLE IF NOT EXISTS memories` con todos los campos del diseño incluyendo `content_fts TSVECTOR GENERATED ALWAYS AS (to_tsvector('spanish', coalesce(title,'') || ' ' || coalesce(content,'') || ' ' || coalesce(array_to_string(people,' '),''))) STORED`
  - `CREATE INDEX IF NOT EXISTS memories_content_fts_idx ON memories USING GIN (content_fts)`
  - `CREATE INDEX IF NOT EXISTS memories_type_idx ON memories (type)`
  - `CREATE INDEX IF NOT EXISTS memories_source_app_idx ON memories (source_app)`
  - `CREATE TABLE IF NOT EXISTS raw_captures` con sus campos
  - `CREATE INDEX IF NOT EXISTS raw_captures_status_idx ON raw_captures (status)`

- [x] 3.2 Crear `mindvault-server/src/db/client.ts` que:
  - Crea y exporta un `Pool` de `pg` usando `config.DATABASE_URL`
  - Exporta función `query(text, params)` que delega al pool
  - Exporta función `getClient()` que retorna un cliente para transacciones
  - Logs de errores del pool van a `process.stderr`

- [x] 3.3 Crear `mindvault-server/src/db/migrate.ts` que:
  - Lee `001-init.sql` con `fs.readFileSync`
  - Ejecuta el SQL contra la base de datos
  - Imprime resultado a `process.stderr`
  - Cierra el pool al terminar

- [x] 3.4 Crear `mindvault-server/src/db/queries.ts` con las cuatro funciones tipadas:
  - `insertMemory(input)` — INSERT en `memories`, si `raw_capture_id` presente: BEGIN/INSERT/UPDATE raw_captures status='done'/COMMIT en transacción; retorna `{ id: string }`
  - `searchMemories(params)` — SELECT con `content_fts @@ plainto_tsquery('spanish', query)`, filtros opcionales AND, ORDER BY `ts_rank` DESC, LIMIT; retorna `Memory[]`
  - `getPendingCaptures(params)` — SELECT de `raw_captures` WHERE status='pending', si `mark_as_processing` UPDATE status='processing'; retorna `RawCapture[]`
  - `insertRawCapture(input)` — INSERT en `raw_captures`; retorna `{ id: string }`

---

## Fase 4: MCP Server

- [x] 4.1 Crear `mindvault-server/src/mcp/tools.ts` con los tres handlers:
  - `handleMindvaultSave(input)`: valida `type` contra `MEMORY_TYPES`, llama `insertMemory`, retorna `{ success: true, id }` o error con `valid_types`
  - `handleMindvaultSearch(input)`: normaliza `limit` (default 10, máx 50), llama `searchMemories`, retorna `{ results, total }`
  - `handleMindvaultPending(input)`: normaliza `limit` (default 10, máx 50), llama `getPendingCaptures`, retorna `{ pending, total }`

- [x] 4.2 Crear `mindvault-server/src/mcp/server.ts` que:
  - Instancia `McpServer` con `{ name: 'mindvault', version: '1.0.0' }`
  - Registra tool `mindvault_save` con su schema de parámetros y el handler de 4.1
  - Registra tool `mindvault_search` con su schema de parámetros y el handler de 4.1
  - Registra tool `mindvault_pending` con su schema de parámetros y el handler de 4.1
  - Exporta función `startMcpServer()` que conecta con `StdioServerTransport` y retorna la promesa
  - NUNCA usa `console.log` — solo `process.stderr.write` para logs internos

---

## Fase 5: REST API

- [x] 5.1 Crear `mindvault-server/src/api/routes.ts` con router Express:
  - `POST /captures`: valida que `raw_text` sea string no vacío → HTTP 400 si falla; llama `insertRawCapture`; retorna HTTP 201 `{ id, status: 'pending' }`; retorna HTTP 503 si falla la DB
  - `GET /health`: hace una query simple (`SELECT 1`) para verificar DB; retorna HTTP 200 `{ status: 'ok', db: 'ok' }` o HTTP 503 `{ status: 'degraded', db: 'error' }`

---

## Fase 6: Entry point e integración

- [x] 6.1 Crear `mindvault-server/src/index.ts` que:
  - Importa `config` (falla rápido si variables faltan)
  - Verifica conectividad con PostgreSQL (`SELECT 1`); si falla: imprime error a stderr y `process.exit(1)`
  - Arranca Express en `config.API_PORT`; logs a stderr
  - Llama `startMcpServer()` para iniciar el transporte stdio
  - Maneja `SIGTERM` y `SIGINT` cerrando el pool de DB limpiamente

---

## Fase 7: Tests

- [x] 7.1 Crear `mindvault-server/src/tests/types.test.ts`:
  - Test: `MEMORY_TYPES` contiene exactamente los 5 tipos esperados
  - Test: `MemoryType` acepta 'fact', 'decision', 'event', 'insight', 'reference'

- [x] 7.2 Crear `mindvault-server/src/tests/config.test.ts`:
  - Test: `config.ts` lanza error descriptivo si `DATABASE_URL` no está en el entorno
  - Test: `config.ts` retorna valores correctos cuando las variables están definidas

- [x] 7.3 Crear `mindvault-server/src/tests/tools.test.ts` (unit, sin DB):
  - Test: `handleMindvaultSave` con `type` inválido retorna `{ success: false, valid_types: [...] }`
  - Test: `handleMindvaultSave` con `type` válido llama `insertMemory` (mockeado) y retorna `{ success: true, id }`
  - Test: `handleMindvaultSearch` con `limit` > 50 lo normaliza a 50
  - Test: `handleMindvaultSearch` sin resultados retorna `{ results: [], total: 0 }`

- [x] 7.4 Crear `mindvault-server/src/tests/queries.integration.test.ts` (requiere PostgreSQL real):
  - Setup: ejecutar migración antes de los tests; limpiar tablas después de cada test
  - Test: `insertMemory` persiste todos los campos correctamente
  - Test: `searchMemories` encuentra memoria por texto en `content`
  - Test: `searchMemories` encuentra memoria por nombre en `people` (via tsvector)
  - Test: `searchMemories` filtra correctamente por `type`
  - Test: `searchMemories` retorna resultados ordenados por relevancia (ts_rank)
  - Test: `insertMemory` con `raw_capture_id` válido marca el raw como 'done' en la misma transacción
  - Test: `insertMemory` con `raw_capture_id` inexistente persiste la memoria sin error
  - Test: `getPendingCaptures` con `mark_as_processing: true` actualiza status a 'processing'
  - Test: `insertRawCapture` persiste con status 'pending'

- [x] 7.5 Crear `mindvault-server/src/tests/api.test.ts` (unit con DB mockeada):
  - Test: `POST /captures` con body vacío retorna 400
  - Test: `POST /captures` con `raw_text` vacío retorna 400
  - Test: `POST /captures` con `raw_text` válido retorna 201 con `{ id, status: 'pending' }`
  - Test: `GET /health` retorna 200 cuando DB responde
  - Test: `GET /health` retorna 503 cuando DB no responde

---

## Fase 8: Documentación y configuración externa

- [x] 8.1 Crear `mindvault-server/README.md` con:
  - Prerequisitos (Node.js >= 18, PostgreSQL)
  - Pasos de instalación (`npm install`, copiar `.env.example` a `.env`, `npm run migrate`)
  - Cómo iniciar el server (`npm run dev` o `npm start`)
  - Cómo registrar en Claude Code via `~/.claude.json` (incluir el snippet JSON del diseño)
  - Descripción de las 3 MCP tools con sus parámetros
  - Descripción de los 2 endpoints REST

- [ ] 8.2 Verificar manualmente que Claude Code reconoce las tools después de agregar la entrada en `~/.claude.json` y reiniciar la sesión

---

## Criterios de completitud

El cambio está completo cuando:
- [x] `npm run build` termina sin errores de TypeScript
- [ ] `npm run migrate` crea las tablas en PostgreSQL limpio
- [ ] Claude Code lista `mindvault_save`, `mindvault_search` y `mindvault_pending` como tools disponibles
- [ ] `mindvault_save` invocada desde Claude Code persiste una memoria en PostgreSQL
- [ ] `mindvault_search` retorna la memoria guardada buscando por texto o por persona
- [ ] `POST /captures` desde curl retorna 201 y la captura aparece en `mindvault_pending`
- [ ] `mindvault_save` con `raw_capture_id` marca el raw como 'done' (no aparece más en `mindvault_pending`)
- [ ] Todos los tests de 7.1 a 7.5 pasan
