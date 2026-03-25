# Propuesta: mindvault-mcp-memory-service

**Fecha:** 2026-03-21
**Estado:** Pendiente de aprobación

---

## Intent

El conocimiento valioso del día a día del usuario —correos enviados, conversaciones, decisiones técnicas, insights— se pierde porque no existe una capa de memoria personal accesible desde los agentes de IA que ya usa. MindVault Server es esa capa: un servidor MCP + REST API respaldado por PostgreSQL que permite capturar, estructurar y consultar memorias personales desde cualquier agente o herramienta compatible.

---

## Scope

**Incluido:**
- MindVault Server: MCP Server (stdio) + REST API mínima + PostgreSQL
- MCP tools: `mindvault_save`, `mindvault_search`, `mindvault_pending`
- REST endpoint: `POST /captures` (fallback para el Flotante)
- Schema de base de datos: tablas `raw_captures` y `memories`
- Búsqueda full-text con `tsvector + ts_rank` en español
- Configuración via `.env` (conexión PostgreSQL, puerto REST)
- Script de migración SQL inicial

**Excluido (Fase 1):**
- MindVault Flotante (proyecto separado con su propio ciclo SDD)
- Autenticación y control de acceso
- Búsqueda semántica / vectorial
- Interfaz web de administración
- Multi-usuario / multi-tenant
- HTTP+SSE transport para MCP
- Webhooks de servicios externos

---

## Approach

**MCP via stdio** — mismo patrón que Engram (sistema de memoria ya en uso). Compatible con Claude Code nativamente. Ejecutable con `npx` sin infraestructura adicional. Tools con prefijo `mindvault_` para evitar ambigüedad cuando Engram y MindVault coexisten (`mindvault_save`, `mindvault_search`, `mindvault_pending`).

**Dos tablas separadas** — `raw_captures` para capturas sin procesar (recibidas via REST API del Flotante) y `memories` para memorias estructuradas (procesadas por Claude Code via MCP). La separación hace `process_pending` trivial y mantiene claridad semántica.

**tsvector generado + GIN index** — columna `content_fts GENERATED ALWAYS AS` que concatena `content` + `people`, actualizada automáticamente por PostgreSQL. Búsqueda con `ts_rank` para relevancia. Incluir `people` en el vector elimina la necesidad de sintaxis especial para buscar por persona.

**Tipos de memoria como VARCHAR validado en app** — set constante exportado en código (`fact`, `decision`, `event`, `insight`, `reference`). Extensible sin migraciones.

**Node.js 18+ con TypeScript** — consistente con el stack del usuario. Sin frameworks pesados: `pg` para la base de datos, `@modelcontextprotocol/sdk` para el MCP, Express mínimo para la REST API.

---

## Affected Areas

Proyecto nuevo — no hay archivos existentes modificados. Archivos a crear:

```
mindvault-server/
├── src/
│   ├── index.ts                  ← entry point; arranca MCP server (stdio) + REST server
│   ├── mcp/
│   │   ├── server.ts             ← configura McpServer, registra tools
│   │   └── tools.ts              ← implementación de mindvault_save, mindvault_search, mindvault_pending
│   ├── api/
│   │   └── routes.ts             ← POST /captures, GET /health
│   └── db/
│       ├── client.ts             ← pool de conexiones pg
│       ├── queries.ts            ← wrappers tipados para raw_captures y memories
│       └── migrations/
│           └── 001-init.sql      ← tablas, índices GIN, columna tsvector generada
├── .env.example
├── tsconfig.json
└── package.json
```

Configuración externa a crear (fuera del proyecto):
- Entrada en `~/.claude.json` para registrar MindVault Server como MCP server en Claude Code

---

## Risks

| Riesgo | Probabilidad | Impacto | Resolución |
|--------|-------------|---------|------------|
| Breaking change en `@modelcontextprotocol/sdk` | Baja | Alto | Pinear versión exacta en `package.json` |
| tsvector desincronizado al editar memorias | Ninguna | Alto | Columna `GENERATED ALWAYS AS` — PostgreSQL lo maneja automáticamente |
| `claude -p` cambia de comportamiento entre versiones | Baja | Medio | Incumbe al Flotante, no al Server. Timeout 30s + fallback REST |
| PostgreSQL no disponible al arrancar | Media | Alto | Server falla con mensaje claro; no falla silenciosamente |

---

## Rollback Plan

Proyecto nuevo sin código preexistente — no hay rollback de código.

Para base de datos: la migración `001-init.sql` crea tablas nuevas sin modificar esquemas existentes. Rollback = `DROP TABLE memories; DROP TABLE raw_captures;`. Ningún dato preexistente se ve afectado.

Para la configuración MCP en Claude Code: revertir = eliminar la entrada de MindVault del `.mcp.json`.

---

## Dependencies

- PostgreSQL accesible (local o remota) con credenciales en `.env`
- Node.js >= 18 en la máquina donde corre el Server
- `@modelcontextprotocol/sdk` (versión pineada)
- `pg` (cliente PostgreSQL)
- Claude Code configurado con MindVault como MCP server via `~/.claude.json` (para el flujo principal del Flotante)

Sin dependencias de otros cambios o servicios propios del usuario.

---

## Success Criteria

### MCP Server
- [ ] `mindvault_save` recibe `{ title, content, type, source_app, source_detail, people }` y persiste en tabla `memories`
- [ ] `mindvault_search` con query de texto devuelve memorias ordenadas por `ts_rank`, filtrables por `type`, `source_app` y `people`
- [ ] `mindvault_pending` lista entradas de `raw_captures` sin procesar para que el agente las estructure y mueva a `memories`
- [ ] El server arranca con `npx` y se registra correctamente en Claude Code via `~/.claude.json`
- [ ] Claude Code puede invocar las tres tools desde una sesión activa sin conflicto con Engram

### REST API
- [ ] `POST /captures` recibe texto crudo y lo persiste en `raw_captures` con `status: pending`
- [ ] `GET /health` responde 200 cuando el server y la conexión a PostgreSQL están activos

### Base de datos
- [ ] La migración `001-init.sql` corre sin errores en PostgreSQL limpio
- [ ] La columna `content_fts` se actualiza automáticamente al insertar o editar una memoria
- [ ] Una búsqueda por nombre de persona devuelve memorias donde esa persona aparece en `people`

### Operacional
- [ ] El server falla con mensaje claro si no puede conectar a PostgreSQL al arrancar
- [ ] `.env.example` documenta todas las variables requeridas
- [ ] README mínimo explica cómo levantar el server y registrarlo en Claude Code
