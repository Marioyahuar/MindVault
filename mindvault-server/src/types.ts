// Tipos compartidos para MindVault Server

/**
 * Tipos válidos de memoria — define el conjunto cerrado de categorías
 */
export const MEMORY_TYPES = ['fact', 'decision', 'event', 'insight', 'reference'] as const;
export type MemoryType = typeof MEMORY_TYPES[number];

/**
 * Interfaz que representa una memoria persistida en la tabla `memories`
 */
export interface Memory {
  id: string;
  title: string;
  content: string;
  type: MemoryType;
  source_app: string | null;
  source_detail: string | null;
  people: string[] | null;
  metadata: Record<string, unknown> | null;
  status: string;
  created_at: Date;
  updated_at: Date | null;
}

/**
 * Interfaz que representa una captura cruda en la tabla `raw_captures`
 */
export interface RawCapture {
  id: string;
  raw_text: string;
  source_hint: string | null;
  status: string;
  captured_at: Date;
}
