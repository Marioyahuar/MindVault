-- Migración inicial de MindVault
-- Idempotente: usa IF NOT EXISTS para poder ejecutarse múltiples veces sin error

-- Tabla principal de memorias estructuradas
CREATE TABLE IF NOT EXISTS memories (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title         TEXT NOT NULL,
  content       TEXT NOT NULL,
  type          VARCHAR(50) NOT NULL,
  source_app    VARCHAR(100),
  source_detail TEXT,
  people        TEXT[],
  metadata      JSONB,
  status        VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ,
  -- Columna de full-text search mantenida por trigger (array_to_string no es IMMUTABLE)
  content_fts   TSVECTOR
);

-- Función que mantiene content_fts actualizado en INSERT y UPDATE
-- Incluye title + content + nombres de personas para búsqueda unificada
CREATE OR REPLACE FUNCTION memories_fts_update() RETURNS trigger AS $$
BEGIN
  NEW.content_fts := to_tsvector('spanish',
    coalesce(NEW.title, '') || ' ' ||
    coalesce(NEW.content, '') || ' ' ||
    coalesce(array_to_string(NEW.people, ' '), '')
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger que ejecuta la función antes de cada INSERT o UPDATE
DROP TRIGGER IF EXISTS memories_fts_trigger ON memories;
CREATE TRIGGER memories_fts_trigger
  BEFORE INSERT OR UPDATE ON memories
  FOR EACH ROW EXECUTE FUNCTION memories_fts_update();

-- Índice GIN para búsqueda full-text eficiente
CREATE INDEX IF NOT EXISTS memories_content_fts_idx ON memories USING GIN (content_fts);

-- Índices secundarios para filtros frecuentes
CREATE INDEX IF NOT EXISTS memories_type_idx ON memories (type);
CREATE INDEX IF NOT EXISTS memories_source_app_idx ON memories (source_app);

-- Tabla de capturas crudas pendientes de procesamiento
-- El flujo es: pending → processing → done (o failed)
CREATE TABLE IF NOT EXISTS raw_captures (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  raw_text     TEXT NOT NULL,
  source_hint  TEXT,
  status       VARCHAR(20) NOT NULL DEFAULT 'pending',
  captured_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Índice para consultas frecuentes por status (pending/processing)
CREATE INDEX IF NOT EXISTS raw_captures_status_idx ON raw_captures (status);
