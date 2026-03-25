// Queries tipadas — wrappers sobre el pool de PostgreSQL
import { query, getClient } from './client.js';
import type { Memory, MemoryType, RawCapture } from '../types.js';

/**
 * Inserta una nueva memoria en la tabla `memories`.
 * Si se provee raw_capture_id, actualiza el status del raw_capture a 'done'
 * en la misma transacción (BEGIN/INSERT/UPDATE/COMMIT).
 */
export async function insertMemory(input: {
  title: string;
  content: string;
  type: MemoryType;
  source_app?: string;
  source_detail?: string;
  people?: string[];
  metadata?: Record<string, unknown>;
  raw_capture_id?: string;
}): Promise<{ id: string }> {
  const {
    title,
    content,
    type,
    source_app,
    source_detail,
    people,
    metadata,
    raw_capture_id,
  } = input;

  // Normalizar array de personas eliminando espacios extra
  const normalizedPeople = people?.map((p) => p.trim()).filter((p) => p.length > 0) ?? null;

  if (raw_capture_id) {
    // Usar transacción para insertar memoria y marcar raw_capture como done atómicamente
    const client = await getClient();
    try {
      await client.query('BEGIN');

      const memResult = await client.query<{ id: string }>(
        `INSERT INTO memories (title, content, type, source_app, source_detail, people, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        [
          title,
          content,
          type,
          source_app ?? null,
          source_detail ?? null,
          normalizedPeople,
          metadata ?? null,
        ]
      );

      // Intentar marcar el raw_capture como done.
      // Si el ID no existe, el UPDATE afecta 0 filas — eso es válido según la spec.
      await client.query(
        `UPDATE raw_captures SET status = 'done' WHERE id = $1::uuid`,
        [raw_capture_id]
      );

      await client.query('COMMIT');
      return { id: memResult.rows[0].id };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } else {
    // Sin raw_capture_id: insert simple sin transacción explícita
    const result = await query(
      `INSERT INTO memories (title, content, type, source_app, source_detail, people, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id`,
      [
        title,
        content,
        type,
        source_app ?? null,
        source_detail ?? null,
        normalizedPeople,
        metadata ?? null,
      ]
    );
    return { id: result.rows[0].id };
  }
}

/**
 * Busca memorias usando full-text search sobre content_fts.
 * Aplica filtros opcionales (type, source_app, people) como condiciones AND.
 * Retorna resultados ordenados por relevancia descendente.
 */
export async function searchMemories(params: {
  query: string;
  type?: MemoryType;
  source_app?: string;
  people?: string[];
  limit?: number;
}): Promise<Memory[]> {
  const { type, source_app, people, limit = 10 } = params;
  const effectiveLimit = Math.min(limit, 50);

  // Usar plainto_tsquery para manejar texto libre con múltiples palabras de forma robusta
  const conditions: string[] = [
    `content_fts @@ plainto_tsquery('spanish', $1)`,
    `status = 'active'`,
  ];
  const values: unknown[] = [params.query];
  let paramIndex = 2;

  if (type) {
    conditions.push(`type = $${paramIndex}`);
    values.push(type);
    paramIndex++;
  }

  if (source_app) {
    conditions.push(`source_app = $${paramIndex}`);
    values.push(source_app);
    paramIndex++;
  }

  if (people && people.length > 0) {
    // El operador @> verifica que el array de la BD contenga todos los elementos del filtro
    conditions.push(`people @> $${paramIndex}::text[]`);
    values.push(people);
    paramIndex++;
  }

  values.push(effectiveLimit);
  const limitParam = paramIndex;

  const sql = `
    SELECT
      id, title, content, type, source_app, source_detail,
      people, metadata, status, created_at, updated_at
    FROM memories
    WHERE ${conditions.join(' AND ')}
    ORDER BY ts_rank(content_fts, plainto_tsquery('spanish', $1)) DESC
    LIMIT $${limitParam}
  `;

  const result = await query(sql, values);
  return result.rows as Memory[];
}

/**
 * Obtiene capturas crudas con status 'pending'.
 * Si mark_as_processing es true, actualiza su status a 'processing' antes de retornar.
 */
export async function getPendingCaptures(params: {
  limit?: number;
  mark_as_processing?: boolean;
}): Promise<RawCapture[]> {
  const { limit = 10, mark_as_processing = false } = params;
  const effectiveLimit = Math.min(limit, 50);

  const selectResult = await query(
    `SELECT id, raw_text, source_hint, status, captured_at
     FROM raw_captures
     WHERE status = 'pending'
     ORDER BY captured_at ASC
     LIMIT $1`,
    [effectiveLimit]
  );

  const captures = selectResult.rows as RawCapture[];

  if (mark_as_processing && captures.length > 0) {
    // Actualizar el status de las capturas retornadas a 'processing'
    const ids = captures.map((c) => c.id);
    await query(
      `UPDATE raw_captures SET status = 'processing' WHERE id = ANY($1::uuid[])`,
      [ids]
    );
  }

  return captures;
}

/**
 * Inserta una nueva captura cruda en la tabla `raw_captures` con status 'pending'.
 */
export async function insertRawCapture(input: {
  raw_text: string;
  source_hint?: string;
}): Promise<{ id: string }> {
  const result = await query(
    `INSERT INTO raw_captures (raw_text, source_hint)
     VALUES ($1, $2)
     RETURNING id`,
    [input.raw_text, input.source_hint ?? null]
  );
  return { id: result.rows[0].id };
}
