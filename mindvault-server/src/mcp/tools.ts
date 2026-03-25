// Handlers de las MCP tools — lógica de negocio separada del transporte
import { MEMORY_TYPES } from '../types.js';
import type { MemoryType } from '../types.js';
import { insertMemory, searchMemories, getPendingCaptures } from '../db/queries.js';

// Tipos de entrada para los handlers
export interface SaveInput {
  title: string;
  content: string;
  type: string;
  source_app?: string;
  source_detail?: string;
  people?: string[];
  raw_capture_id?: string;
}

export interface SearchInput {
  query: string;
  type?: string;
  source_app?: string;
  people?: string[];
  limit?: number;
}

export interface PendingInput {
  limit?: number;
  mark_as_processing?: boolean;
}

// Tipos de respuesta
export interface SaveResult {
  success: boolean;
  id?: string;
  error?: string;
  valid_types?: string[];
}

export interface SearchResult {
  results: Array<{
    id: string;
    title: string;
    content: string;
    type: string;
    source_app: string | null;
    source_detail: string | null;
    people: string[];
    created_at: string;
  }>;
  total: number;
}

export interface PendingResult {
  pending: Array<{
    id: string;
    raw_text: string;
    source_hint: string | null;
    captured_at: string;
  }>;
  total: number;
}

/**
 * Handler de la tool mindvault_save.
 * Valida el type, persiste la memoria y opcionalmente marca el raw_capture como done.
 */
export async function handleMindvaultSave(input: SaveInput): Promise<SaveResult> {
  // Validar que type pertenece al conjunto de tipos permitidos
  if (!MEMORY_TYPES.includes(input.type as MemoryType)) {
    return {
      success: false,
      error: `Tipo inválido: "${input.type}". Los tipos válidos son: ${MEMORY_TYPES.join(', ')}`,
      valid_types: [...MEMORY_TYPES],
    };
  }

  try {
    const result = await insertMemory({
      title: input.title,
      content: input.content,
      type: input.type as MemoryType,
      source_app: input.source_app,
      source_detail: input.source_detail,
      people: input.people,
      raw_capture_id: input.raw_capture_id,
    });

    return { success: true, id: result.id };
  } catch (err) {
    process.stderr.write(`[tools] Error al guardar memoria: ${(err as Error).message}\n`);
    return {
      success: false,
      error: 'Error al guardar la memoria',
    };
  }
}

/**
 * Handler de la tool mindvault_search.
 * Normaliza el limit y ejecuta la búsqueda full-text con filtros opcionales.
 */
export async function handleMindvaultSearch(input: SearchInput): Promise<SearchResult> {
  // Normalizar limit: mínimo 1, máximo 50, default 10
  const limit = Math.min(Math.max(1, input.limit ?? 10), 50);

  try {
    const memories = await searchMemories({
      query: input.query,
      type: input.type as MemoryType | undefined,
      source_app: input.source_app,
      people: input.people,
      limit,
    });

    const results = memories.map((m) => ({
      id: m.id,
      title: m.title,
      content: m.content,
      type: m.type,
      source_app: m.source_app,
      source_detail: m.source_detail,
      people: m.people ?? [],
      created_at: m.created_at instanceof Date ? m.created_at.toISOString() : String(m.created_at),
    }));

    return { results, total: results.length };
  } catch (err) {
    process.stderr.write(`[tools] Error en búsqueda: ${(err as Error).message}\n`);
    return { results: [], total: 0 };
  }
}

/**
 * Handler de la tool mindvault_pending.
 * Retorna capturas crudas pendientes y opcionalmente las marca como 'processing'.
 */
export async function handleMindvaultPending(input: PendingInput): Promise<PendingResult> {
  // Normalizar limit: mínimo 1, máximo 50, default 10
  const limit = Math.min(Math.max(1, input.limit ?? 10), 50);

  try {
    const captures = await getPendingCaptures({
      limit,
      mark_as_processing: input.mark_as_processing ?? false,
    });

    const pending = captures.map((c) => ({
      id: c.id,
      raw_text: c.raw_text,
      source_hint: c.source_hint,
      captured_at: c.captured_at instanceof Date ? c.captured_at.toISOString() : String(c.captured_at),
    }));

    return { pending, total: pending.length };
  } catch (err) {
    process.stderr.write(`[tools] Error al obtener capturas pendientes: ${(err as Error).message}\n`);
    return { pending: [], total: 0 };
  }
}
