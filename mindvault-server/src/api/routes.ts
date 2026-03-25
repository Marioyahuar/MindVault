// Router Express — endpoints REST de MindVault
import { Router } from 'express';
import type { Request, Response } from 'express';
import { insertRawCapture } from '../db/queries.js';
import { query } from '../db/client.js';

const router = Router();

/**
 * POST /captures
 * Recibe texto crudo del Flotante u otros clientes y lo persiste como captura pendiente.
 * No procesa ni estructura el texto — solo lo guarda para posterior procesamiento via MCP.
 */
router.post('/captures', async (req: Request, res: Response): Promise<void> => {
  const { raw_text, source_hint } = req.body as { raw_text?: string; source_hint?: string };

  // Validar que raw_text esté presente y no sea vacío
  if (!raw_text || typeof raw_text !== 'string' || raw_text.trim().length === 0) {
    res.status(400).json({ error: 'El campo "raw_text" es requerido y no puede estar vacío.' });
    return;
  }

  try {
    const result = await insertRawCapture({
      raw_text: raw_text.trim(),
      source_hint: source_hint,
    });

    res.status(201).json({ id: result.id, status: 'pending' });
  } catch (err) {
    process.stderr.write(`[api] Error al insertar captura: ${(err as Error).message}\n`);
    res.status(503).json({ error: 'Base de datos no disponible' });
  }
});

/**
 * GET /health
 * Verifica el estado del servidor y la conectividad con PostgreSQL.
 */
router.get('/health', async (_req: Request, res: Response): Promise<void> => {
  try {
    // Query simple para verificar que PostgreSQL responde
    await query('SELECT 1');
    res.status(200).json({ status: 'ok', db: 'ok' });
  } catch (err) {
    process.stderr.write(`[api] Health check falló: ${(err as Error).message}\n`);
    res.status(503).json({ status: 'degraded', db: 'error' });
  }
});

export default router;
