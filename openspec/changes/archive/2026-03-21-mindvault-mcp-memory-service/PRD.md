# PRD: MindVault — Capa de Memoria Persistente para Agentes de IA

**ID:** mindvault-mcp-memory-service
**Fecha:** 2026-03-21
**Estado:** Borrador — pendiente de aprobación

---

## Objetivo

El conocimiento valioso que generamos en nuestro día a día —correos enviados, conversaciones importantes, decisiones tomadas, ideas que surgieron en el momento— se pierde porque no hay un lugar natural donde guardarlo. Vive disperso entre bandejas de entrada, chats y notas sueltas, inaccesible cuando más se necesita.

MindVault es una **memoria personal persistente** para el usuario. No es una base de datos de contexto de proyectos ni una herramienta de productividad genérica: es un baúl de recuerdos del propio usuario — quién soy, qué hice, con quién hablé, qué decidí. El usuario captura fragmentos de su vida digital (un correo enviado a José, una decisión técnica tomada con el equipo, una conversación clave en Teams) y luego puede conversar con esas memorias a través de un agente de IA, preguntando cosas como "¿qué acordé con Rodrigo el mes pasado?" o "¿cuál fue mi razonamiento para elegir PostgreSQL?".

MindVault es storage e interfaz. La inteligencia la aporta el agente conectado (Claude Code u otro), que estructura las memorias al guardarlas y las sintetiza al consultarlas.

## Proyectos involucrados en Fase 1

MindVault se compone de dos proyectos independientes con responsabilidades distintas:

| Proyecto | Responsabilidad |
|----------|----------------|
| **MindVault Server** | Core: PostgreSQL + REST API + MCP Server. Recibe, almacena y expone memorias. |
| **MindVault Flotante** | Cliente de captura: UI de escritorio mínima que captura texto y lo envía al server vía Claude Code o API directa. Proyecto separado. |

El Flotante es uno de los posibles clientes del Server. En el futuro pueden existir otros: extensión de navegador, webhooks, CLI, integraciones con servicios externos.

## Usuarios afectados

| Rol | Impacto |
|-----|---------|
| Usuario técnico (perfil inicial: el propio desarrollador) | Captura conocimiento de su día a día sin salir de su flujo de trabajo |
| Claude Code (agente) | Consulta y escribe memorias via MCP durante sus sesiones de trabajo |
| Futuros agentes o herramientas MCP-compatibles | Acceden a la misma memoria compartida sin configuración adicional |

## Flujo principal (Fase 1)

```
[Usuario selecciona texto en cualquier app]
        ↓
[MindVault Flotante — UI mínima de escritorio]
        ↓ intenta
[claude -p "Guardá esto como memoria: {texto}"]
        ↓ Claude Code (con MCP activo) estructura y llama mem_save
[MindVault Server — MCP Tool: mem_save]
        ↓
[PostgreSQL — memoria estructurada guardada]

Si claude no está disponible:
        ↓ fallback
[MindVault Server — REST API]
        ↓
[PostgreSQL — raw_capture guardada como pendiente]
```

Cuando el usuario abre Claude Code, puede pedir "procesá las memorias pendientes" y el agente las estructura y mueve a memorias definitivas.

## Criterios de aceptación — MindVault Server

- [ ] Expone un MCP Server con las tools: `mem_save`, `mem_search`, `process_pending`
- [ ] `mem_save` recibe texto + metadata opcional y guarda una memoria estructurada
- [ ] `mem_search` permite buscar memorias por texto (full-text con `tsvector`), tipo, fuente y personas involucradas
- [ ] `process_pending` lista raw captures sin procesar para que el agente las estructure
- [ ] Expone una REST API mínima para recibir raw captures (usado como fallback por el Flotante)
- [ ] La memoria persiste en PostgreSQL y sobrevive reinicios del servidor
- [ ] El schema soporta dos estados: `raw_capture` (sin procesar) y `memory` (estructurada)
- [ ] Los campos mínimos de una memoria son: `id`, `content`, `type`, `source_app`, `source_detail`, `people`, `metadata` (JSON), `created_at`, `status`
- [ ] `source_app` indica la herramienta de origen (Gmail, Teams, WhatsApp, Claude Code, manual...)
- [ ] `source_detail` describe el contexto específico dentro de esa fuente (ej: "correo enviado a José", "conversación con Rodrigo")
- [ ] `people` es una lista de personas involucradas, buscable (ej: ["José", "Rodrigo"])
- [ ] Configurable via variables de entorno (conexión PostgreSQL, puerto)
- [ ] Ejecutable con `node` o `npx` sin configuración adicional más allá del `.env`

## Criterios de aceptación — MindVault Flotante

- [ ] Aplicación de escritorio flotante, siempre visible sobre otras ventanas
- [ ] El usuario puede pegar texto y confirmar captura con un solo click o atajo de teclado
- [ ] Intenta procesar via `claude -p` antes de guardar; muestra el resultado o el error
- [ ] Si `claude` no está disponible, guarda como raw capture via REST API del Server y notifica al usuario
- [ ] La URL del MindVault Server se configura via archivo `.env` o config local; no requiere pantalla de configuración en Fase 1
- [ ] Stack: Tauri (Rust + webview del sistema, ~10MB)

## Out of scope (Fase 1)

- Autenticación y control de acceso
- Interfaz web de administración o visualización
- Búsqueda semántica o vectorial (la búsqueda es full-text en el MVP)
- Soporte para bases de datos distintas a PostgreSQL
- Extensión de navegador (Fase 2)
- Webhooks de servicios externos (Gmail, Slack, etc.) — Fase 2
- Multi-usuario o multi-tenant
- TTL o expiración automática de memorias
- Sincronización entre instancias de MindVault

## Dependencias conocidas

- PostgreSQL accesible (local o remota)
- Node.js >= 18
- `@modelcontextprotocol/sdk` — MCP SDK para Node.js
- `pg` — cliente PostgreSQL para Node.js
- Claude Code instalado y configurado en la máquina del usuario (para el flujo principal del Flotante)
- MindVault Server configurado como MCP server en Claude Code

## Preguntas abiertas

- Tipos de memoria propuestos: `fact`, `decision`, `event`, `insight`, `reference`. ¿Se agregan o quitan tipos antes de implementar el schema?

## Notas adicionales

- El protocolo MCP es el estándar de Anthropic para conectar herramientas externas a agentes de IA. El Server debe seguir la especificación MCP (preferentemente stdio para compatibilidad con Claude Code).
- El flag `claude -p` ejecuta Claude Code en modo no-interactivo: corre, ejecuta, imprime resultado y cierra. El Flotante lo lanza como subprocess.
- La taxonomía de tipos de memoria puede evolucionar. El schema debe permitir agregar tipos sin migraciones disruptivas.
- Usuario objetivo inicial: perfil técnico que ya usa Claude Code. No se optimiza para onboarding de usuarios no técnicos en esta fase.
