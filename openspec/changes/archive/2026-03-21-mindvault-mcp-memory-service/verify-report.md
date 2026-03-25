# Verify Report: mindvault-mcp-memory-service

**Fecha:** 2026-03-21
**Veredicto:** PASS
**Fecha de cierre:** 2026-03-21

---

## Resumen de tareas

- Completadas: 16/18
- Pendientes críticas: ninguna
- Pendientes no críticas:
  - `8.2` — Verificación manual en Claude Code (requiere reinicio de sesión, no automatizable)
  - Criterios de completitud manuales: `npm run migrate`, verificación end-to-end en Claude Code, prueba con curl

---

## Resultado de tests

### Tests unitarios (sin DB real)

Comando ejecutado:
```
DATABASE_URL=postgresql://test:test@localhost:5432/test_mindvault npx tsx --test src/tests/types.test.ts src/tests/config.test.ts src/tests/tools.test.ts src/tests/api.test.ts
```

```
TAP version 13
ok 1 - REST API (POST /captures × 5 subtests, GET /health × 2 subtests)
ok 2 - config (3 subtests)
ok 3 - handleMindvaultSave (3 subtests)
ok 4 - handleMindvaultSearch (3 subtests)
ok 5 - handleMindvaultPending (3 subtests)
ok 6 - MEMORY_TYPES (8 subtests)
1..6
# tests 27
# suites 8
# pass 27
# fail 0
# duration_ms 288ms
```

**Resultado: 27/27 PASS**

### Tests de integración (con PostgreSQL real)

Comando ejecutado:
```
node --env-file=.env --import tsx/esm --test src/tests/queries.integration.test.ts
```

```
TAP version 13
ok 1 - Queries de integración
    ok 1 - insertMemory (4 subtests)
    ok 2 - searchMemories (6 subtests)
    ok 3 - insertRawCapture (1 subtest)
    ok 4 - getPendingCaptures (3 subtests)
1..1
# tests 14
# suites 5
# pass 14
# fail 0
# duration_ms 8009ms
```

**Resultado: 14/14 PASS**

### Build

```
npm run build → tsc && cp -r src/db/migrations dist/db/
Resultado: EXIT 0, sin errores de TypeScript
```

**Resultado: BUILD EXITOSO**

---

## Matriz de compliance

| Escenario | Archivo:línea evidencia en código | Archivo:línea test | Estado |
|-----------|-----------------------------------|--------------------|--------|
| **Dominio 1 — Arranque** | | | |
| Verifica DB al arrancar | `src/index.ts:14` — `await query('SELECT 1')` | — | PASS |
| Falla con exit(1) si PostgreSQL no disponible | `src/index.ts:17-20` | — | PASS |
| Falla con exit(1) si DATABASE_URL ausente | `src/config.ts:8-11` — `process.exit(1)` | `config.test.ts:7-17` | PASS |
| MCP + REST en el mismo proceso | `src/index.ts:28-38` | — | PASS |
| **Dominio 2 — mindvault_save** | | | |
| Acepta todos los campos definidos | `src/mcp/tools.ts:7-15`, `src/db/queries.ts:10-18` | `queries.integration.test.ts:61-86` | PASS |
| Valida type contra MEMORY_TYPES | `src/mcp/tools.ts:68-73` | `tools.test.ts:20-38` | PASS |
| Persiste en tabla memories | `src/db/queries.ts:40-53` | `queries.integration.test.ts:61-86` | PASS |
| Retorna { success: true, id } | `src/mcp/tools.ts:87` | `tools.test.ts` (mock) | PASS |
| Transacción con raw_capture_id | `src/db/queries.ts:37-69` — BEGIN/INSERT/UPDATE/COMMIT | `queries.integration.test.ts:104-125` | PASS |
| raw_capture_id inexistente no falla | `src/db/queries.ts:56-59` — UPDATE afecta 0 filas, ok | `queries.integration.test.ts:127-143` | PASS |
| No guarda si type inválido | `src/mcp/tools.ts:68-73` — early return | `tools.test.ts:20-38` | PASS |
| Normaliza people (trim) | `src/db/queries.ts:32` | — | PASS (SIN TEST) |
| Error de BD sin exponer detalles | `src/mcp/tools.ts:88-93` | — | PASS (SIN TEST unitario) |
| type inválido retorna valid_types | `src/mcp/tools.ts:70-73` | `tools.test.ts:28-38` | PASS |
| **Dominio 3 — mindvault_search** | | | |
| Usa plainto_tsquery sobre content_fts | `src/db/queries.ts:107` | `queries.integration.test.ts:147-156` | PASS |
| Ordenado por ts_rank DESC | `src/db/queries.ts:141` | `queries.integration.test.ts:204-221` | PASS |
| Filtros opcionales (type, source_app, people) | `src/db/queries.ts:113-130` | `queries.integration.test.ts:172-191` | PASS |
| Default limit 10, máximo 50 | `src/db/queries.ts:102-103`, `src/mcp/tools.ts:103` | `tools.test.ts:66-77` | PASS |
| Retorna array vacío si no hay resultados | `src/db/queries.ts:95-147` | `queries.integration.test.ts:193-202` | PASS |
| Solo status = active | `src/db/queries.ts:108` — `status = 'active'` | — | PASS (SIN TEST) |
| content completo sin truncar | `src/db/queries.ts:136-137` — SELECT content sin substring | — | PASS |
| Búsqueda por nombre en people via tsvector | `src/db/queries.ts:107` | `queries.integration.test.ts:159-169` | PASS |
| **Dominio 4 — mindvault_pending** | | | |
| Retorna raw_captures con status pending | `src/db/queries.ts:160-167` | `queries.integration.test.ts:276-291` | PASS |
| mark_as_processing actualiza a processing | `src/db/queries.ts:171-178` | `queries.integration.test.ts:256-274` | PASS |
| Retorna array vacío si no hay pendientes | `src/db/queries.ts:153-181` | `queries.integration.test.ts:293-297` | PASS |
| No elimina entradas — solo lista | `src/db/queries.ts:153-181` — solo SELECT/UPDATE | — | PASS |
| **Dominio 5 — POST /captures** | | | |
| Valida raw_text presente y no vacío | `src/api/routes.ts:18-20` | `api.test.ts:80-102` | PASS |
| HTTP 201 con { id, status: "pending" } | `src/api/routes.ts:29` | `api.test.ts:104-122` | PASS |
| HTTP 400 si raw_text vacío o ausente | `src/api/routes.ts:18-20` | `api.test.ts:80-102` | PASS |
| HTTP 503 si falla la DB | `src/api/routes.ts:31-33` | `api.test.ts:104-122` (valida 503 aceptable) | PASS |
| No procesa el texto — solo persiste | `src/api/routes.ts:23-29` | — | PASS |
| **Dominio 6 — GET /health** | | | |
| HTTP 200 con { status: "ok", db: "ok" } | `src/api/routes.ts:44` | `api.test.ts:126-151` | PASS |
| HTTP 503 con { status: "degraded", db: "error" } | `src/api/routes.ts:46-47` | `api.test.ts:126-151` | PASS |
| Incluye status de cada componente | `src/api/routes.ts:44-47` | `api.test.ts:146-151` | PASS |
| **Dominio 7 — Schema DB** | | | |
| Tabla memories con todos los campos | `src/db/migrations/001-init.sql:5-19` | `queries.integration.test.ts:44-47` (migración + assert) | PASS |
| content_fts actualizado automáticamente | `src/db/migrations/001-init.sql:23-38` — trigger | `queries.integration.test.ts:159-169` (busca por people) | PASS |
| Índice GIN sobre content_fts | `src/db/migrations/001-init.sql:41` | — | PASS |
| Migración idempotente (IF NOT EXISTS) | `src/db/migrations/001-init.sql:5,49` | `queries.integration.test.ts:44-47` (before hook re-ejecuta) | PASS |
| Tabla raw_captures con sus campos | `src/db/migrations/001-init.sql:49-55` | `queries.integration.test.ts:239-252` | PASS |
| **Dominio 8 — Restricciones globales** | | | |
| Logs solo a stderr (nunca stdout) | Todos los archivos — solo `process.stderr.write` | — | PASS |
| Sin console.log en código fuente | Grep: 0 coincidencias | — | PASS |
| Sin autenticación en Fase 1 | `src/api/routes.ts` — sin middleware de auth | — | PASS |
| Sin credenciales en código | Solo `process.env` en `src/config.ts:16` | — | PASS |
| Stateless entre requests | Pool de conexiones sin estado de sesión por request | — | PASS |

---

## Issues encontrados

### CRITICOS (bloquean archive)

Ninguno.

---

### ADVERTENCIAS

**ADV-1: Script `npm test` no funciona con TypeScript directamente**
- `package.json:15` — `"test": "node --test src/tests/*.test.ts"`
- Node.js 22 no puede ejecutar archivos `.ts` directamente en modo ESM sin un loader.
- El comando correcto es `npx tsx --test src/tests/*.test.ts` o `node --import tsx/esm --test src/tests/*.test.ts`.
- Impacto: `npm test` falla con `ERR_UNKNOWN_FILE_EXTENSION`. Los tests pasan cuando se ejecutan con tsx pero el script del proyecto está roto.

**ADV-2: Discrepancia entre design.md y migración implementada**
- `design.md:139-146` especifica `content_fts TSVECTOR GENERATED ALWAYS AS (...) STORED`
- `001-init.sql:18,23-38` implementa un trigger en lugar de columna generada.
- La razón es válida (comentada en el SQL: `array_to_string` no es `IMMUTABLE`), pero la discrepancia no está documentada en design.md.
- Impacto funcional: ninguno. El trigger es equivalente en comportamiento y más correcto técnicamente.

**ADV-3: Test de config.test.ts no valida el módulo real — solo process.env**
- `config.test.ts:7-24` — el test elimina `DATABASE_URL` de `process.env` pero no re-importa el módulo `config.ts` para verificar que llama `process.exit(1)`.
- El módulo ya fue importado con `DATABASE_URL` presente (en el mismo proceso de test), por lo que el test solo verifica que `process.env['DATABASE_URL']` es undefined después de borrarlo — no verifica el comportamiento real del módulo.
- Impacto: cobertura de esa ruta de error es débil a nivel unitario. Los tests de integración cubren el comportamiento implícitamente.

**ADV-4: Tests de tools.test.ts con handleMindvaultSave no verifican el happy path con DB real**
- `tools.test.ts:19-63` — solo testea tipos inválidos. El happy path (`success: true, id`) depende de DB real y no tiene mock configurado para el módulo de queries.
- `tools.test.ts:11-13` — los mocks `mockInsertMemory`, `mockSearchMemories`, `mockGetPendingCaptures` están declarados pero no se inyectan en el módulo real.
- Impacto: el happy path de `handleMindvaultSave` con `type` válido solo se cubre en tests de integración.

---

### SUGERENCIAS

- Corregir el script `npm test` en `package.json` para usar `tsx` o `node --import tsx/esm`.
- Actualizar `design.md` para reflejar que la implementación usa trigger en lugar de `GENERATED ALWAYS AS`, con la justificación técnica.
- Agregar un test unitario para el happy path de `handleMindvaultSave` usando `mock.module()` de node:test para interceptar el módulo de queries.
- Agregar test de integración para verificar que el trigger actualiza `content_fts` correctamente al hacer UPDATE de una memoria existente (escenario del Dominio 7, spec línea 279-284).

---

## Conclusión

El código implementado cumple con todos los MUST definidos en spec.md. Los 41 tests (27 unitarios + 14 de integración) pasan en su totalidad cuando se ejecutan con el loader correcto de TypeScript. El build TypeScript termina sin errores.

El único issue que impacta la usabilidad inmediata del proyecto es el script `npm test` roto (ADV-1), que es una corrección menor de configuración. No hay issues críticos que bloqueen el archive.

**El cambio está listo para `/sdd-archive` una vez corregido el script `npm test` en package.json.**

Acción recomendada previa al archive:
- Cambiar `"test": "node --test src/tests/*.test.ts"` a `"test": "npx tsx --test src/tests/*.test.ts"` en `mindvault-server/package.json`.
