# Spec: mindvault-mcp-memory-service

**Fecha:** 2026-03-21
**Tipo:** Spec completa (proyecto nuevo, sin specs previas en `openspec/specs/`)
**Estado:** Pendiente de aprobación

---

## Dominio 1: Arranque del servidor

**Requisitos:**
- El servidor DEBE leer la configuración desde variables de entorno al arrancar
- El servidor DEBE verificar la conectividad con PostgreSQL antes de aceptar conexiones
- El servidor DEBE fallar con un mensaje de error claro y código de salida no-cero si PostgreSQL no está disponible
- El servidor NO DEBE arrancar en estado parcialmente funcional (o todo o nada)
- El servidor DEBE exponer simultáneamente el MCP server (stdio) y la REST API (HTTP) desde el mismo proceso
- El servidor DEBE ejecutarse con `node dist/index.js` o `npx mindvault-server`

**Variables de entorno requeridas:**
- `DATABASE_URL` — cadena de conexión PostgreSQL completa
- `API_PORT` — puerto para la REST API (default: 3000)

**Escenarios:**

```
Escenario: arranque exitoso
  Given DATABASE_URL apunta a una instancia PostgreSQL accesible
  When el proceso arranca
  Then el MCP server queda listo para recibir mensajes via stdio
  And la REST API queda escuchando en API_PORT
  And se imprime un log indicando que ambos servicios están activos

Escenario: PostgreSQL no disponible al arrancar
  Given DATABASE_URL apunta a una instancia no accesible
  When el proceso arranca
  Then el proceso termina con código de salida 1
  And imprime un mensaje de error que incluye la causa del fallo
  And no queda ningún puerto en escucha

Escenario: variable de entorno faltante
  Given DATABASE_URL no está definida en el entorno
  When el proceso arranca
  Then el proceso termina con código de salida 1
  And el mensaje de error indica qué variable falta
```

---

## Dominio 2: MCP Tool — mindvault_save

**Requisitos:**
- La tool DEBE aceptar los campos: `title` (string, requerido), `content` (string, requerido), `type` (string, requerido), `source_app` (string, opcional), `source_detail` (string, opcional), `people` (array de strings, opcional), `raw_capture_id` (string UUID, opcional)
- La tool DEBE validar que `type` pertenece al conjunto: `fact`, `decision`, `event`, `insight`, `reference`
- La tool DEBE persistir la memoria en la tabla `memories` con los campos provistos
- La tool DEBE asignar automáticamente `id` (UUID), `created_at` (timestamp UTC) y `status: active`
- La tool DEBE retornar el `id` de la memoria creada y confirmación de éxito
- Si `raw_capture_id` es provisto, la tool DEBE actualizar el status de esa entrada en `raw_captures` a `done` en la misma transacción que el INSERT de la memoria
- Si `raw_capture_id` es provisto pero no existe en `raw_captures`, la tool DEBE guardar la memoria igualmente e ignorar el ID inválido sin error
- La tool NO DEBE guardar una memoria si la validación del `type` falla
- La tool DEBERÍA normalizar `people` a strings sin espacios extra

**Escenarios:**

```
Escenario: guardar memoria completa
  Given el servidor está activo con conexión a PostgreSQL
  When se llama mindvault_save con title, content, type válido, source_app, source_detail y people
  Then se persiste una fila en la tabla memories con todos los campos
  And content_fts se genera automáticamente concatenando title + content + people
  And la tool retorna { success: true, id: "<uuid>" }

Escenario: guardar memoria desde raw_capture
  Given existe una raw_capture con id "abc-123" y status "processing"
  When se llama mindvault_save con campos válidos y raw_capture_id = "abc-123"
  Then se persiste la memoria en memories
  And el status de raw_captures donde id = "abc-123" cambia a "done"
  And ambas operaciones ocurren en la misma transacción (si una falla, la otra se revierte)
  And la tool retorna { success: true, id: "<uuid>" }

Escenario: raw_capture_id inválido o inexistente
  Given no existe ninguna raw_capture con id "xyz-999"
  When se llama mindvault_save con campos válidos y raw_capture_id = "xyz-999"
  Then se persiste la memoria igualmente
  And no se produce error
  And la tool retorna { success: true, id: "<uuid>" }

Escenario: guardar memoria mínima (solo campos requeridos)
  Given el servidor está activo
  When se llama mindvault_save con title, content y type solamente
  Then se persiste la memoria con source_app, source_detail y people como null/vacío
  And la tool retorna { success: true, id: "<uuid>" }

Escenario: type inválido
  Given el servidor está activo
  When se llama mindvault_save con type = "nota"
  Then no se inserta ninguna fila en memories
  And la tool retorna un error indicando los tipos válidos aceptados

Escenario: campo requerido faltante
  Given el servidor está activo
  When se llama mindvault_save sin el campo content
  Then no se inserta ninguna fila
  And la tool retorna un error indicando el campo faltante

Escenario: fallo de base de datos durante el guardado
  Given el servidor está activo pero PostgreSQL pierde conexión
  When se llama mindvault_save con datos válidos
  Then la tool retorna un error genérico sin exponer detalles internos de la BD
```

---

## Dominio 3: MCP Tool — mindvault_search

**Requisitos:**
- La tool DEBE aceptar los parámetros: `query` (string, requerido), `type` (string, opcional), `source_app` (string, opcional), `people` (array de strings, opcional), `limit` (entero, opcional, default 10, máximo 50)
- La tool DEBE buscar usando full-text search sobre `content_fts` (que incluye content + people)
- La tool DEBE retornar resultados ordenados por relevancia descendente (`ts_rank`)
- La tool DEBE retornar por cada resultado: `id`, `title`, `content`, `type`, `source_app`, `source_detail`, `people`, `created_at`
- La tool DEBE aplicar los filtros opcionales como condiciones AND sobre los resultados
- La tool DEBE retornar array vacío (no error) si no hay resultados
- La tool NO DEBE retornar memorias con `status` distinto de `active`
- La tool DEBE retornar el `content` completo sin truncar

**Escenarios:**

```
Escenario: búsqueda con resultados
  Given existen memorias en la tabla memories
  When se llama mindvault_search con query = "José"
  Then retorna memorias donde "José" aparece en content o en people
  And los resultados están ordenados por relevancia descendente
  And cada resultado incluye los campos definidos en requisitos

Escenario: búsqueda sin resultados
  Given existen memorias en la tabla memories
  When se llama mindvault_search con query = "xkzqw"
  Then retorna { results: [], total: 0 }

Escenario: búsqueda con filtro por type
  Given existen memorias de distintos tipos
  When se llama mindvault_search con query = "proyecto" y type = "decision"
  Then retorna solo memorias de tipo "decision" que coincidan con el query

Escenario: búsqueda con filtro por people
  Given existen memorias con distintas personas en el campo people
  When se llama mindvault_search con query = "reunión" y people = ["Rodrigo"]
  Then retorna solo memorias donde "Rodrigo" está en el array people Y el query coincide

Escenario: búsqueda por nombre de persona sin filtro explícito
  Given existe una memoria con people = ["José"] y content sin mencionar "José"
  When se llama mindvault_search con query = "José"
  Then esa memoria aparece en los resultados (porque people está en content_fts)

Escenario: limit aplicado
  Given existen 20 memorias que coinciden con el query
  When se llama mindvault_search con limit = 5
  Then retorna exactamente 5 resultados (los de mayor relevancia)
```

---

## Dominio 4: MCP Tool — mindvault_pending

**Requisitos:**
- La tool DEBE retornar las entradas de `raw_captures` con `status: pending`
- La tool DEBE aceptar parámetro opcional `limit` (default 10, máximo 50)
- La tool DEBE retornar por cada entrada: `id`, `raw_text`, `captured_at`, `source_hint`
- La tool DEBE aceptar parámetro opcional `mark_as_processing: boolean` — si es true, actualiza el status de las entradas retornadas a `processing` para evitar procesamiento duplicado
- La tool DEBE retornar array vacío si no hay capturas pendientes
- La tool NO DEBE eliminar las entradas de `raw_captures` — solo las lista (el agente decide qué hacer con ellas)

**Escenarios:**

```
Escenario: hay capturas pendientes
  Given existen 3 entradas en raw_captures con status = pending
  When se llama mindvault_pending
  Then retorna las 3 entradas con sus campos
  And las entradas permanecen en raw_captures con status = pending

Escenario: marcar como processing
  Given existen entradas pendientes
  When se llama mindvault_pending con mark_as_processing = true
  Then retorna las entradas
  And actualiza su status a "processing" en raw_captures

Escenario: no hay capturas pendientes
  Given raw_captures está vacía o todas tienen status != pending
  When se llama mindvault_pending
  Then retorna { pending: [], total: 0 }
```

---

## Dominio 5: REST API — POST /captures

**Requisitos:**
- El endpoint DEBE aceptar `Content-Type: application/json`
- El endpoint DEBE aceptar el body: `{ raw_text: string (requerido), source_hint: string (opcional) }`
- El endpoint DEBE persistir la captura en `raw_captures` con `status: pending` y `captured_at: now()`
- El endpoint DEBE retornar HTTP 201 con `{ id, status: "pending" }` ante éxito
- El endpoint DEBE retornar HTTP 400 si `raw_text` está ausente o vacío
- El endpoint DEBE retornar HTTP 503 si no puede conectar a PostgreSQL
- El endpoint NO DEBE procesar ni estructurar el texto — solo persistirlo

**Escenarios:**

```
Escenario: captura recibida correctamente
  Given el servidor y PostgreSQL están activos
  When POST /captures con { raw_text: "Envié correo a José sobre el contrato" }
  Then se persiste en raw_captures con status = pending
  And responde HTTP 201 con { id: "<uuid>", status: "pending" }

Escenario: raw_text vacío
  Given el servidor está activo
  When POST /captures con { raw_text: "" }
  Then responde HTTP 400 con mensaje de error
  And no se inserta ninguna fila

Escenario: body sin raw_text
  Given el servidor está activo
  When POST /captures con body {}
  Then responde HTTP 400
```

---

## Dominio 6: REST API — GET /health

**Requisitos:**
- El endpoint DEBE responder HTTP 200 cuando el servidor y PostgreSQL están operativos
- El endpoint DEBE responder HTTP 503 cuando no puede alcanzar PostgreSQL
- El endpoint DEBE incluir en la respuesta el status de cada componente

**Escenarios:**

```
Escenario: sistema saludable
  Given el servidor y PostgreSQL están operativos
  When GET /health
  Then responde HTTP 200 con { status: "ok", db: "ok" }

Escenario: PostgreSQL no disponible
  Given el servidor está activo pero PostgreSQL no responde
  When GET /health
  Then responde HTTP 503 con { status: "degraded", db: "error" }
```

---

## Dominio 7: Schema de base de datos

**Requisitos:**
- La tabla `memories` DEBE tener los campos: `id` (UUID, PK), `title` (TEXT, NOT NULL), `content` (TEXT, NOT NULL), `type` (VARCHAR(50), NOT NULL), `source_app` (VARCHAR(100)), `source_detail` (TEXT), `people` (TEXT[]), `metadata` (JSONB), `status` (VARCHAR(20), default `active`), `created_at` (TIMESTAMPTZ, default now()), `updated_at` (TIMESTAMPTZ)
- La tabla `memories` DEBE tener una columna `content_fts` (TSVECTOR) generada automáticamente como `to_tsvector('spanish', content || ' ' || coalesce(array_to_string(people, ' '), ''))`
- La columna `content_fts` DEBE tener un índice GIN
- La tabla `raw_captures` DEBE tener los campos: `id` (UUID, PK), `raw_text` (TEXT, NOT NULL), `source_hint` (TEXT), `status` (VARCHAR(20), default `pending`), `captured_at` (TIMESTAMPTZ, default now())
- El status de `raw_captures` DEBE ser uno de: `pending`, `processing`, `done`, `failed`
- La migración DEBE ser idempotente (usar `CREATE TABLE IF NOT EXISTS`)

**Escenarios:**

```
Escenario: migración en base de datos limpia
  Given una instancia PostgreSQL sin tablas de MindVault
  When se ejecuta 001-init.sql
  Then se crean las tablas memories y raw_captures sin errores
  And se crea el índice GIN sobre content_fts

Escenario: migración idempotente
  Given 001-init.sql ya fue ejecutada previamente
  When se ejecuta 001-init.sql nuevamente
  Then no se producen errores
  And los datos existentes no se modifican

Escenario: actualización automática de content_fts
  Given una memoria existe con content = "reunión de equipo" y people = ["Rodrigo"]
  When se actualiza el content a "llamada de equipo"
  Then content_fts se actualiza automáticamente sin intervención de la aplicación
  And una búsqueda por "llamada" encuentra la memoria actualizada
  And una búsqueda por "Rodrigo" sigue encontrando la memoria
```

---

## Dominio 8: Restricciones globales

**Requisitos:**
- El servidor NO DEBE exponer trazas de stack o detalles internos de PostgreSQL en respuestas de error al cliente
- El servidor NO DEBE requerir autenticación en Fase 1
- El servidor NO DEBE almacenar credenciales en código — solo via variables de entorno
- Las tools MCP NO DEBEN entrar en conflicto con las tools de Engram (prefijo `mindvault_` garantiza namespace distinto)
- El servidor DEBE ser stateless entre requests REST (la sesión de estado vive solo en PostgreSQL)
- Los logs DEBEN ir a stdout/stderr (sin archivos de log en Fase 1)
