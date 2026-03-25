# Exploración Técnica: mindvault-mcp-memory-service

**Fecha:** 2026-03-21
**Basado en:** análisis del sistema del usuario + conocimiento técnico general

---

## Contexto

MindVault es un proyecto nuevo (sin código existente). La exploración se centra en investigar el stack técnico definido en el PRD, analizar referencias locales (Engram, configuraciones MCP del usuario) y tomar decisiones de diseño fundamentadas antes de entrar en spec y diseño.

---

## Hallazgos

### MCP SDK — Patrones de uso

El usuario ya usa MCP extensivamente. Referencia clave encontrada en el sistema:

**Engram** (`/home/marioyahuar/.local/bin/engram`) — el sistema de memoria actual del usuario:
- Binario ELF 64-bit (~14MB), configurado via stdio en `.mcp.json`
- Tools expuestas: `mem_save`, `mem_search`, `mem_get_observation`, `mem_update`, `mem_delete`, `mem_context`, `mem_session_summary`
- Firma de `mem_save`: `(title, content, type, topic_key, scope, session_id)`
- Firma de `mem_search`: `(query, limit, project, scope, type)`
- Usa SQLite como storage interno (`/home/marioyahuar/.engram/engram.db`)

Tipos de memoria que usa Engram actualmente (referencia de diseño):
`tool_use`, `file_change`, `command`, `file_read`, `search`, `manual`, `decision`, `architecture`, `bugfix`, `pattern`

Patrones de transporte MCP encontrados en el sistema:

| Transporte | Quién lo usa | Configuración |
|-----------|--------------|---------------|
| **stdio** | Engram, servers locales | `{ "command": "npx", "args": [...] }` |
| **HTTP** | GitHub MCP, Atlassian | `{ "type": "http", "url": "...", "headers": {...} }` |
| **SSE** | Servicios hosteados | Manejo OAuth automático |

### PostgreSQL + tsvector

Sin referencias locales en proyectos del usuario. Decisión basada en conocimiento técnico.

Comparativa relevante para MindVault:

- `ILIKE '%query%'` — scan completo, sin stemming, sin ranking. Degradación lineal.
- `tsvector` básico — índice GIN, búsqueda por raíces, compatible con español (`'spanish'`).
- `tsvector + ts_rank` — mismo índice, añade `ORDER BY` por relevancia. Overhead mínimo.

### Engram como referencia de schema

Engram es un sistema de memoria para agentes (contexto de código/sesiones). MindVault es memoria personal del usuario (vida digital). Son complementarios, no redundantes.

Lo que MindVault toma de Engram como referencia:
- Campos `title`, `content`, `type` como base
- Búsqueda por `type` y scope
- Soft delete

Lo que MindVault añade que Engram no tiene:
- `source_app` (Gmail, Teams, WhatsApp...)
- `source_detail` (texto libre: "correo enviado a José")
- `people` (lista de personas involucradas, buscable)
- Estado de procesamiento (`raw_capture` vs `memory`)

### Tauri / MindVault Flotante

Sin proyectos Tauri en el sistema del usuario. Sin referencias locales.
MindVault Flotante es un proyecto independiente con su propio ciclo SDD. Lo que aplica de esta exploración al Flotante:
- Consume la REST API del Server (`POST /captures`) como fallback
- Lanza subprocess `claude -p "{texto}"` con timeout de 30 segundos
- Si `claude` no está en PATH o supera el timeout → fallback automático a REST API
- Mostrará indicadores de estado: Server activo/inactivo + Claude disponible/no disponible

La estructura interna del Flotante (Tauri, Rust, webview) se define en su propio `/sdd-explore`.

---

## Decisiones de diseño

### Transporte MCP: stdio vs HTTP+SSE

| Opción | Pros | Contras | Complejidad |
|--------|------|---------|-------------|
| **stdio** | Patrón probado (Engram); sin servidor externo; compatible con `npx`; latencia mínima | No escala a multi-máquina; requires process manager en prod | Baja |
| **HTTP+SSE** | Multicliente remoto; production-ready; debuggeable via browser | Requiere HTTPS para Fase 2; más boilerplate; overhead de red | Media-Alta |

**Recomendación: stdio para MVP.**
Engram usa stdio. Claude Code lo soporta nativamente. El PRD requiere `npx` sin configuración adicional. HTTP puede añadirse en Fase 2 sin romper el contrato MCP.

---

### Búsqueda full-text: tsvector básico vs tsvector + ranking

| Opción | Pros | Contras | Complejidad |
|--------|------|---------|-------------|
| `tsvector` básico | Suficiente MVP; operador `@@` simple | Resultados sin orden de relevancia | Baja |
| `tsvector + ts_rank` | Resultados ordenados; mejor UX; estándar PostgreSQL | ORDER BY con función adicional | Baja-Media |

**Recomendación: tsvector + ts_rank desde el inicio.**
El índice GIN hace el trabajo pesado. `ts_rank` es una función, no una consulta extra. La diferencia de implementación es mínima y el resultado es significativamente mejor cuando hay múltiples memorias sobre el mismo tema.

---

### Schema: tabla única vs tablas separadas

| Opción | Pros | Contras | Complejidad |
|--------|------|---------|-------------|
| Tabla única + `status` | Un solo modelo; queries simples | Mezcla crudo y estructurado; índices menos eficientes | Baja |
| **Tablas separadas** (`raw_captures` + `memories`) | Claridad semántica; `process_pending` trivial; índices optimizados por tabla | Más migraciones; lógica de "mover" entre tablas | Media |

**Recomendación: tablas separadas.**
El PRD define explícitamente dos estados distintos con responsabilidades distintas. `raw_captures` recibe del Flotante (REST API). `memories` es el resultado del agente. La separación hace `process_pending` trivial y facilita auditoría futura.

---

### Tipos de memoria: enum vs string normalizado

| Opción | Pros | Contras |
|--------|------|---------|
| `ENUM` PostgreSQL | Constraint nativa; performance | Requiere migración para añadir tipos |
| `VARCHAR` normalizado | Extensible sin migración; flexible | Sin constraint de BD |

**Recomendación: VARCHAR con validación en aplicación.**
Los tipos del PRD (`fact`, `decision`, `event`, `insight`, `reference`) pueden evolucionar. Validar en la capa Node.js con un set constante exportado. Añadir un nuevo tipo = cambiar una constante, no una migración.

---

## Estructura de proyecto recomendada

```
mindvault-server/
├── src/
│   ├── mcp/
│   │   ├── server.ts      ← transporte stdio, registro de tools
│   │   └── tools.ts       ← mem_save, mem_search, process_pending
│   ├── api/
│   │   └── routes.ts      ← POST /captures (REST fallback para Flotante)
│   ├── db/
│   │   ├── client.ts      ← conexión pg
│   │   ├── queries.ts     ← wrappers tipados
│   │   └── migrations/
│   │       └── 001-init.sql
│   └── index.ts           ← entry point (inicia MCP server + REST server)
├── .env.example
└── package.json
```

---

## Riesgos identificados y resoluciones

1. **Versión del MCP SDK sin pin**
   Riesgo: `latest` puede traer breaking changes.
   **Resolución:** pinear versión en `package.json` al momento de inicializar el proyecto.

2. **tsvector en columnas editables**
   Riesgo: si el índice de búsqueda se actualiza manualmente, puede desincronizarse al editar memorias.
   **Resolución:** usar columna `GENERATED ALWAYS AS` — PostgreSQL la actualiza automáticamente:
   ```sql
   content_fts TSVECTOR GENERATED ALWAYS AS (
     to_tsvector('spanish', content || ' ' || array_to_string(people, ' '))
   ) STORED
   ```
   Riesgo cerrado en diseño, sin acción en código de aplicación.

3. **Flotante asume server activo**
   Riesgo: si el Server no está corriendo, incluso el fallback REST falla.
   **Resolución:** el Flotante mostrará indicadores de estado visibles (Server activo/inactivo, Claude disponible/no). El usuario sabe en todo momento qué está disponible antes de intentar guardar.

4. **Compatibilidad de claude -p**
   Riesgo: el flag puede variar entre versiones de Claude Code.
   **Resolución:** asumir `claude -p` como comando correcto. Aplicar timeout de 30 segundos. Si falla por cualquier causa (comando no encontrado, timeout, error), fallback automático a REST API con notificación al usuario.

5. **people como array en PostgreSQL**
   Riesgo: buscar dentro de `TEXT[]` requiere sintaxis especial (`ANY()`, `@>`), distinta al resto de filtros.
   **Resolución:** incluir `people` en el índice `tsvector` (concatenado al contenido), de modo que buscar "José" encuentre memorias relacionadas sin filtro especial. Adicionalmente, exponer filtro explícito por persona en `mem_search` para búsquedas precisas. Ambas opciones coexisten.

---

## Recomendación final

Stack mínimo para MVP:

- **MCP transport:** stdio
- **REST API:** Express mínimo (solo `POST /captures` para fallback del Flotante)
- **DB:** PostgreSQL, dos tablas (`raw_captures` + `memories`), tsvector generado + GIN index
- **Tipos de memoria:** VARCHAR validado en app
- **Búsqueda:** `tsvector + ts_rank`, filtros adicionales por `type`, `source_app`, `people`
- **Runtime:** Node.js >= 18, TypeScript, `pg`, `@modelcontextprotocol/sdk`

Este enfoque es el mínimo que satisface todos los criterios de aceptación del PRD sin sobreingeniería.
