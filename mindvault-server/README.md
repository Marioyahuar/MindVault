# MindVault Server

Servidor de memoria persistente para Claude Code. Expone tres MCP tools (`mindvault_save`, `mindvault_search`, `mindvault_pending`) y una REST API para captura de texto crudo desde el Flotante u otros clientes.

## Prerequisitos

- Node.js >= 18
- PostgreSQL (cualquier versión con soporte de `GENERATED ALWAYS AS STORED` — PostgreSQL 12+)

## Instalación

```bash
# 1. Instalar dependencias
cd mindvault-server
npm install

# 2. Configurar variables de entorno
cp .env.example .env
# Editar .env con los valores reales de DATABASE_URL y API_PORT

# 3. Ejecutar la migración de base de datos
npm run migrate
```

## Iniciar el servidor

```bash
# Modo desarrollo (recarga en cambios)
npm run dev

# Modo producción
npm run build
npm start
```

## Registrar en Claude Code

Agregar la siguiente entrada en `~/.claude.json` (crear el archivo si no existe):

```json
{
  "mcpServers": {
    "mindvault": {
      "command": "node",
      "args": ["/ruta/absoluta/a/mindvault-server/dist/index.js"],
      "env": {
        "DATABASE_URL": "postgresql://user:pass@localhost:5432/mindvault"
      }
    }
  }
}
```

Reemplazar `/ruta/absoluta/a/mindvault-server/` con la ruta real del proyecto.

Reiniciar la sesión de Claude Code para que las tools queden disponibles.

## MCP Tools disponibles

### mindvault_save

Guarda una memoria estructurada en PostgreSQL.

| Parámetro | Tipo | Requerido | Descripción |
|-----------|------|-----------|-------------|
| `title` | string | Si | Título breve de la memoria |
| `content` | string | Si | Contenido completo |
| `type` | string | Si | Tipo: `fact`, `decision`, `event`, `insight`, `reference` |
| `source_app` | string | No | Aplicación de origen (ej: "claude-code") |
| `source_detail` | string | No | Detalle adicional del origen |
| `people` | string[] | No | Personas relacionadas |
| `raw_capture_id` | string (UUID) | No | ID del raw_capture que origina esta memoria |

**Respuesta exitosa:** `{ success: true, id: "<uuid>" }`

### mindvault_search

Busca memorias por texto completo con filtros opcionales.

| Parámetro | Tipo | Requerido | Descripción |
|-----------|------|-----------|-------------|
| `query` | string | Si | Texto de búsqueda |
| `type` | string | No | Filtrar por tipo de memoria |
| `source_app` | string | No | Filtrar por aplicación de origen |
| `people` | string[] | No | Filtrar memorias que incluyan estas personas |
| `limit` | number | No | Máximo de resultados (default: 10, máximo: 50) |

**Respuesta:** `{ results: [...], total: number }`

### mindvault_pending

Lista capturas crudas pendientes de estructurar.

| Parámetro | Tipo | Requerido | Descripción |
|-----------|------|-----------|-------------|
| `limit` | number | No | Máximo de capturas (default: 10, máximo: 50) |
| `mark_as_processing` | boolean | No | Si true, marca las capturas retornadas como "processing" |

**Respuesta:** `{ pending: [...], total: number }`

## REST API

### POST /captures

Recibe texto crudo y lo persiste como captura pendiente de procesamiento.

```
POST /captures
Content-Type: application/json

{ "raw_text": "Texto crudo...", "source_hint": "flotante-v1" }
```

**Respuestas:**
- `201`: `{ "id": "<uuid>", "status": "pending" }`
- `400`: `{ "error": "mensaje" }` — raw_text ausente o vacío
- `503`: `{ "error": "Base de datos no disponible" }`

### GET /health

Verifica el estado del servidor y la conectividad con PostgreSQL.

**Respuestas:**
- `200`: `{ "status": "ok", "db": "ok" }`
- `503`: `{ "status": "degraded", "db": "error" }`

## Flujo de uso típico

1. El Flotante envía texto crudo: `POST /captures { raw_text: "..." }`
2. Claude Code llama `mindvault_pending` para ver capturas pendientes
3. Claude Code procesa cada captura y llama `mindvault_save` con el contenido estructurado y `raw_capture_id`
4. La captura queda marcada como `done` y la memoria queda disponible en `mindvault_search`
