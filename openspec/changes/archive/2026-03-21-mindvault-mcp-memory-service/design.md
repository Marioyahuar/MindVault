# Diseño Técnico: mindvault-mcp-memory-service

**Fecha:** 2026-03-21
**Estado:** Pendiente de aprobación

---

## Visión general

MindVault Server es un proceso Node.js único que expone dos interfaces simultáneamente: un MCP Server via stdio (para Claude Code) y una REST API via HTTP (para el Flotante u otros clientes). Ambas interfaces comparten el mismo pool de conexiones a PostgreSQL.

La restricción más importante del diseño es que **stdout está reservado para el protocolo MCP**. Cualquier log escrito en stdout corrompe la comunicación MCP. Por tanto, todos los logs del proceso van exclusivamente a stderr. Esta restricción condiciona toda la estructura del proceso.

El procesamiento de datos sigue un flujo de una sola dirección: las capturas entran crudas via REST (`raw_captures`), el agente las procesa y las mueve a `memories` via MCP. La búsqueda opera solo sobre `memories`. Las dos tablas tienen responsabilidades que no se solapan.

---

## Decisiones de arquitectura

| Decisión | Alternativas consideradas | Justificación |
|----------|--------------------------|---------------|
| Proceso único (MCP + REST) | Dos procesos separados | Un solo proceso simplifica el deployment y comparte el pool de DB sin coordinación extra |
| Logs a stderr solamente | winston a archivo, console.log | stdout está reservado para el protocolo MCP stdio; cualquier escritura ahí lo rompe |
| `crypto.randomUUID()` para IDs | librería `uuid`, `nanoid` | Disponible en Node.js >= 18 sin dependencia adicional |
| Validación manual de tipos | Zod, Joi | El set de reglas es mínimo (4 campos validados); una librería de validación es sobreingeniería para este caso |
| Sin ORM | Prisma, TypeORM, Drizzle | Las queries son simples y pocas; un ORM añade complejidad de setup y abstrae el `tsvector` que necesitamos controlar directamente |
| `title` incluido en `content_fts` | Solo `content` + `people` | Buscar por título es el caso más común; incluirlo en el índice no tiene costo adicional |
| Express para REST | Hono, Fastify, http nativo | Express es el más conocido del stack Node.js; la REST API es mínima (2 endpoints), no justifica cambiar |
| Migración SQL directa | Herramienta de migraciones (node-pg-migrate) | Un solo archivo SQL idempotente es suficiente para el MVP; las herramientas de migración son overhead para 2 tablas |

---

## Flujo de datos

### Flujo de captura via REST (Flotante → raw_captures)

```
Flotante
  → POST /captures { raw_text, source_hint }
    → routes.ts valida body
    → queries.insertRawCapture()
      → INSERT INTO raw_captures (id, raw_text, source_hint, status, captured_at)
    ← HTTP 201 { id, status: "pending" }
← Flotante muestra confirmación
```

### Flujo de guardado via MCP (agente → memories)

```
Claude Code
  → llama mindvault_save { title, content, type, source_app, source_detail, people, raw_capture_id? }
    → tools.ts valida type contra MEMORY_TYPES
    → queries.insertMemory()
      → BEGIN TRANSACTION
      → INSERT INTO memories (id, title, content, type, source_app, source_detail, people, created_at)
      → content_fts se genera automáticamente (GENERATED ALWAYS AS)
      → [si raw_capture_id] UPDATE raw_captures SET status = 'done' WHERE id = raw_capture_id
      → COMMIT
    ← { success: true, id: "<uuid>" }
← Claude Code recibe confirmación
```

### Flujo de búsqueda via MCP (agente → memories)

```
Claude Code
  → llama mindvault_search { query, type?, source_app?, people?, limit? }
    → tools.ts construye query SQL con filtros opcionales
    → queries.searchMemories()
      → SELECT ... WHERE content_fts @@ to_tsquery('spanish', query)
        [AND type = $n] [AND source_app = $n] [AND people @> $n]
        ORDER BY ts_rank(content_fts, query) DESC
        LIMIT limit
    ← { results: [...], total: n }
← Claude Code recibe memorias relevantes
```

### Flujo de procesamiento de pendientes (agente → raw_captures → memories)

```
Claude Code
  → llama mindvault_pending { limit?, mark_as_processing? }
    → queries.getPendingCaptures()
      → SELECT id, raw_text, source_hint, captured_at FROM raw_captures WHERE status = 'pending'
      → [si mark_as_processing] UPDATE raw_captures SET status = 'processing' WHERE id IN (...)
    ← { pending: [...], total: n }
← Claude Code lee el raw_text de cada entrada
← Claude Code llama mindvault_save con el contenido estructurado + raw_capture_id = id de la entrada
  → INSERT INTO memories + UPDATE raw_captures SET status = 'done' (transacción)
← Loop hasta que mindvault_pending retorne total: 0
```

---

## Inventario de archivos

| Archivo | Tipo | Descripción |
|---------|------|-------------|
| `package.json` | Crear | Dependencias pineadas, scripts `dev`, `build`, `start`, `migrate` |
| `tsconfig.json` | Crear | ESM, target ES2022, strict mode, outDir `dist/` |
| `.env.example` | Crear | Documenta `DATABASE_URL` y `API_PORT` |
| `src/index.ts` | Crear | Entry point: verifica DB, arranca REST server y MCP server |
| `src/config.ts` | Crear | Lee y valida variables de entorno; falla explícitamente si faltan |
| `src/db/client.ts` | Crear | Pool `pg` singleton; exporta función `query()` y `getClient()` |
| `src/db/migrations/001-init.sql` | Crear | Crea tablas `memories` y `raw_captures`, índice GIN, columna `content_fts` |
| `src/db/queries.ts` | Crear | Wrappers tipados: `insertMemory`, `searchMemories`, `getPendingCaptures`, `insertRawCapture` |
| `src/mcp/server.ts` | Crear | Instancia `McpServer`, registra las 3 tools, conecta con `StdioServerTransport` |
| `src/mcp/tools.ts` | Crear | Handlers de `mindvault_save`, `mindvault_search`, `mindvault_pending` con sus schemas Zod MCP |
| `src/api/routes.ts` | Crear | Router Express: `POST /captures`, `GET /health` |
| `src/types.ts` | Crear | Tipos TypeScript compartidos + constante `MEMORY_TYPES` |

---

## Contratos de interfaz

### Constante MEMORY_TYPES

```typescript
// src/types.ts
export const MEMORY_TYPES = ['fact', 'decision', 'event', 'insight', 'reference'] as const;
export type MemoryType = typeof MEMORY_TYPES[number];
```

### Schema SQL — tabla memories

```sql
CREATE TABLE IF NOT EXISTS memories (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title        TEXT NOT NULL,
  content      TEXT NOT NULL,
  type         VARCHAR(50) NOT NULL,
  source_app   VARCHAR(100),
  source_detail TEXT,
  people       TEXT[],
  metadata     JSONB,
  status       VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ,
  content_fts  TSVECTOR GENERATED ALWAYS AS (
    to_tsvector('spanish',
      coalesce(title, '') || ' ' ||
      coalesce(content, '') || ' ' ||
      coalesce(array_to_string(people, ' '), '')
    )
  ) STORED
);

CREATE INDEX IF NOT EXISTS memories_content_fts_idx ON memories USING GIN (content_fts);
CREATE INDEX IF NOT EXISTS memories_type_idx ON memories (type);
CREATE INDEX IF NOT EXISTS memories_source_app_idx ON memories (source_app);
```

### Schema SQL — tabla raw_captures

```sql
CREATE TABLE IF NOT EXISTS raw_captures (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  raw_text     TEXT NOT NULL,
  source_hint  TEXT,
  status       VARCHAR(20) NOT NULL DEFAULT 'pending',
  captured_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS raw_captures_status_idx ON raw_captures (status);
```

### Firma de queries tipadas

```typescript
// src/db/queries.ts

insertMemory(input: {
  title: string;
  content: string;
  type: MemoryType;
  source_app?: string;
  source_detail?: string;
  people?: string[];
  metadata?: Record<string, unknown>;
  raw_capture_id?: string;  // si se provee, marca el raw como 'done' en la misma transacción
}): Promise<{ id: string }>

searchMemories(params: {
  query: string;
  type?: MemoryType;
  source_app?: string;
  people?: string[];
  limit?: number;
}): Promise<Memory[]>

getPendingCaptures(params: {
  limit?: number;
  mark_as_processing?: boolean;
}): Promise<RawCapture[]>

insertRawCapture(input: {
  raw_text: string;
  source_hint?: string;
}): Promise<{ id: string }>
```

### Respuesta de mindvault_save

```typescript
// éxito
{ success: true, id: string }

// error de validación
{ success: false, error: string, valid_types: string[] }

// error de base de datos
{ success: false, error: "Error al guardar la memoria" }
```

### Respuesta de mindvault_search

```typescript
{
  results: Array<{
    id: string;
    title: string;
    content: string;       // completo, sin truncar
    type: string;
    source_app: string | null;
    source_detail: string | null;
    people: string[];
    created_at: string;    // ISO 8601
  }>;
  total: number;
}
```

### Respuesta de mindvault_pending

```typescript
{
  pending: Array<{
    id: string;
    raw_text: string;
    source_hint: string | null;
    captured_at: string;   // ISO 8601
  }>;
  total: number;
}
```

### REST: POST /captures

```
Request:  POST /captures
          Content-Type: application/json
          { "raw_text": string, "source_hint"?: string }

Response 201: { "id": string, "status": "pending" }
Response 400: { "error": string }
Response 503: { "error": "Base de datos no disponible" }
```

### REST: GET /health

```
Response 200: { "status": "ok", "db": "ok" }
Response 503: { "status": "degraded", "db": "error" }
```

---

## Estrategia de testing

### Unit tests (sin base de datos)

- `src/types.ts` — validación de `MEMORY_TYPES`: que acepta tipos válidos y rechaza inválidos
- `src/config.ts` — que falla con mensaje claro si falta `DATABASE_URL`
- `src/api/routes.ts` — que `POST /captures` retorna 400 con body vacío o `raw_text` ausente (con DB mockeada)

### Tests de integración (requieren PostgreSQL real)

- `src/db/queries.ts` — `insertMemory` persiste y `searchMemories` encuentra por texto, por persona, por tipo
- `src/db/queries.ts` — búsqueda por nombre de persona incluida en `people` retorna resultado correcto
- `src/db/queries.ts` — `getPendingCaptures` con `mark_as_processing: true` actualiza el status
- `src/db/migrations/001-init.sql` — corre sin errores en PostgreSQL limpio y es idempotente

### Comportamientos difíciles de testear

- **El transporte MCP stdio completo** — testear el protocolo MCP end-to-end requiere simular stdin/stdout del proceso. Para MVP, se omite: los handlers de tools (`tools.ts`) se testean directamente llamando las funciones, sin el layer de transporte.
- **Regeneración automática de `content_fts`** — se cubre en tests de integración actualizando un registro y verificando que la búsqueda refleja el cambio.

### Framework de testing

`node:test` (built-in Node.js 18+) con `assert`. Sin dependencias externas de testing en MVP.

---

## Plan de migración

Proyecto nuevo sin datos previos. La migración consiste en:

1. Ejecutar `001-init.sql` contra la instancia PostgreSQL configurada en `DATABASE_URL`
2. El script `npm run migrate` ejecuta el archivo SQL via `pg`
3. Al ser idempotente (`IF NOT EXISTS`), puede correrse múltiples veces sin efecto

No hay datos preexistentes que migrar. No hay breaking changes. No hay rollback complejo: `DROP TABLE IF EXISTS memories; DROP TABLE IF EXISTS raw_captures;` restaura el estado inicial.

---

## Notas de configuración externa

Para registrar MindVault en Claude Code, agregar en `~/.claude.json`:

```json
{
  "mcpServers": {
    "mindvault": {
      "command": "node",
      "args": ["/ruta/a/mindvault-server/dist/index.js"],
      "env": {
        "DATABASE_URL": "postgresql://user:pass@localhost:5432/mindvault"
      }
    }
  }
}
```

El nombre del servidor `"mindvault"` define el namespace de las tools en Claude Code: `mcp__mindvault__mindvault_save`, etc.
