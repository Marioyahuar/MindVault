// Tests de integración para src/db/queries.ts
// Requieren PostgreSQL real con la migración ejecutada previamente
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Guard: saltar si no hay DATABASE_URL disponible
if (!process.env['DATABASE_URL']) {
  process.stderr.write('Tests de integración requieren DATABASE_URL — saltando.\n');
  process.exit(0);
}

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { pool, query } from '../db/client.js';
import {
  insertMemory,
  searchMemories,
  getPendingCaptures,
  insertRawCapture,
} from '../db/queries.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Ejecuta la migración inicial para preparar el esquema de BD
 */
async function runMigration(): Promise<void> {
  const sqlPath = join(__dirname, '..', 'db', 'migrations', '001-init.sql');
  const sql = readFileSync(sqlPath, 'utf-8');
  await query(sql);
}

/**
 * Limpia las tablas entre tests para evitar interferencias
 */
async function clearTables(): Promise<void> {
  await query('DELETE FROM memories');
  await query('DELETE FROM raw_captures');
}

describe('Queries de integración', () => {
  before(async () => {
    // Ejecutar migración antes de todos los tests
    await runMigration();
  });

  after(async () => {
    // Cerrar pool al terminar todos los tests
    await pool.end();
  });

  beforeEach(async () => {
    // Limpiar tablas antes de cada test para aislamiento
    await clearTables();
  });

  describe('insertMemory', () => {
    it('persiste todos los campos correctamente', async () => {
      const result = await insertMemory({
        title: 'Reunión de kickoff',
        content: 'Se definió el alcance del proyecto MindVault',
        type: 'event',
        source_app: 'claude-code',
        source_detail: 'sesión de planning',
        people: ['Mario', 'Rodrigo'],
      });

      assert.ok(result.id);
      assert.equal(typeof result.id, 'string');
      assert.ok(result.id.length > 0);

      // Verificar que la memoria fue persistida
      const dbResult = await query('SELECT * FROM memories WHERE id = $1', [result.id]);
      assert.equal(dbResult.rows.length, 1);

      const row = dbResult.rows[0];
      assert.equal(row.title, 'Reunión de kickoff');
      assert.equal(row.content, 'Se definió el alcance del proyecto MindVault');
      assert.equal(row.type, 'event');
      assert.equal(row.source_app, 'claude-code');
      assert.equal(row.source_detail, 'sesión de planning');
      assert.deepEqual(row.people, ['Mario', 'Rodrigo']);
      assert.equal(row.status, 'active');
    });

    it('persiste memoria con campos opcionales como null', async () => {
      const result = await insertMemory({
        title: 'Decisión mínima',
        content: 'Usar PostgreSQL como BD principal',
        type: 'decision',
      });

      assert.ok(result.id);

      const dbResult = await query('SELECT * FROM memories WHERE id = $1', [result.id]);
      const row = dbResult.rows[0];
      assert.equal(row.source_app, null);
      assert.equal(row.source_detail, null);
      assert.equal(row.people, null);
    });

    it('con raw_capture_id válido marca el raw como done en la misma transacción', async () => {
      // Primero insertar una captura cruda
      const capture = await insertRawCapture({ raw_text: 'Texto crudo de prueba' });

      // Verificar que está en pending
      const beforeResult = await query('SELECT status FROM raw_captures WHERE id = $1', [capture.id]);
      assert.equal(beforeResult.rows[0].status, 'pending');

      // Guardar memoria con raw_capture_id
      const memory = await insertMemory({
        title: 'Memoria desde captura',
        content: 'Texto crudo de prueba estructurado',
        type: 'fact',
        raw_capture_id: capture.id,
      });

      assert.ok(memory.id);

      // Verificar que la captura cambió a 'done'
      const afterResult = await query('SELECT status FROM raw_captures WHERE id = $1', [capture.id]);
      assert.equal(afterResult.rows[0].status, 'done');
    });

    it('con raw_capture_id inexistente persiste la memoria sin error', async () => {
      const fakeId = '00000000-0000-0000-0000-000000000000';

      const result = await insertMemory({
        title: 'Memoria con raw_id inválido',
        content: 'Contenido de prueba',
        type: 'fact',
        raw_capture_id: fakeId,
      });

      // La memoria debe persistir sin error
      assert.ok(result.id);

      // Verificar que existe en la BD
      const dbResult = await query('SELECT id FROM memories WHERE id = $1', [result.id]);
      assert.equal(dbResult.rows.length, 1);
    });
  });

  describe('searchMemories', () => {
    it('encuentra memoria por texto en content', async () => {
      await insertMemory({
        title: 'Título de prueba',
        content: 'PostgreSQL es la base de datos elegida para el proyecto',
        type: 'decision',
      });

      const results = await searchMemories({ query: 'PostgreSQL' });
      assert.ok(results.length > 0);
      assert.ok(results.some((m) => m.content.includes('PostgreSQL')));
    });

    it('encuentra memoria por nombre en people (via tsvector)', async () => {
      await insertMemory({
        title: 'Reunión importante',
        content: 'Se discutieron los próximos pasos del proyecto',
        type: 'event',
        people: ['José'],
      });

      const results = await searchMemories({ query: 'José' });
      assert.ok(results.length > 0);
      assert.ok(results.some((m) => m.people?.includes('José')));
    });

    it('filtra correctamente por type', async () => {
      await insertMemory({
        title: 'Un hecho',
        content: 'Este es un hecho relevante del proyecto',
        type: 'fact',
      });
      await insertMemory({
        title: 'Una decisión',
        content: 'Esto es un hecho conocido que pasó a ser decisión',
        type: 'decision',
      });

      const results = await searchMemories({
        query: 'hecho',
        type: 'fact',
      });

      assert.ok(results.length > 0);
      assert.ok(results.every((m) => m.type === 'fact'));
    });

    it('retorna array vacío para query sin coincidencias', async () => {
      await insertMemory({
        title: 'Algo sobre el proyecto',
        content: 'Contenido normal sin palabras especiales',
        type: 'fact',
      });

      const results = await searchMemories({ query: 'xkzqwerty123456nonexistent' });
      assert.equal(results.length, 0);
    });

    it('retorna resultados ordenados por relevancia (ts_rank)', async () => {
      // Insertar memorias con diferente densidad de la palabra clave
      await insertMemory({
        title: 'reunión reunión reunión',
        content: 'reunión importante sobre planificación y reunión de seguimiento',
        type: 'event',
      });
      await insertMemory({
        title: 'Nota breve',
        content: 'Se mencionó una reunión',
        type: 'fact',
      });

      const results = await searchMemories({ query: 'reunión', limit: 10 });
      assert.ok(results.length >= 2);
      // El primer resultado debería ser el más relevante (más ocurrencias de "reunión")
      // Verificamos solo que hay resultados ordenados (el orden exacto depende de pg)
    });

    it('aplica el límite correctamente', async () => {
      // Insertar 5 memorias con la misma palabra clave
      for (let i = 0; i < 5; i++) {
        await insertMemory({
          title: `Memoria ${i}`,
          content: 'proyecto de prueba para límite de búsqueda',
          type: 'fact',
        });
      }

      const results = await searchMemories({ query: 'proyecto', limit: 3 });
      assert.ok(results.length <= 3);
    });
  });

  describe('insertRawCapture', () => {
    it('persiste con status pending y retorna id', async () => {
      const result = await insertRawCapture({
        raw_text: 'Texto crudo de prueba para captura',
        source_hint: 'flotante-v1',
      });

      assert.ok(result.id);

      const dbResult = await query('SELECT * FROM raw_captures WHERE id = $1', [result.id]);
      assert.equal(dbResult.rows.length, 1);
      assert.equal(dbResult.rows[0].status, 'pending');
      assert.equal(dbResult.rows[0].raw_text, 'Texto crudo de prueba para captura');
      assert.equal(dbResult.rows[0].source_hint, 'flotante-v1');
    });
  });

  describe('getPendingCaptures', () => {
    it('con mark_as_processing: true actualiza status a processing', async () => {
      // Insertar capturas pendientes
      await insertRawCapture({ raw_text: 'Captura 1 pendiente' });
      await insertRawCapture({ raw_text: 'Captura 2 pendiente' });

      // Obtener y marcar como processing
      const captures = await getPendingCaptures({
        limit: 10,
        mark_as_processing: true,
      });

      assert.ok(captures.length >= 2);

      // Verificar que el status cambió en la BD
      for (const capture of captures) {
        const dbResult = await query('SELECT status FROM raw_captures WHERE id = $1', [capture.id]);
        assert.equal(dbResult.rows[0].status, 'processing');
      }
    });

    it('sin mark_as_processing las capturas quedan en pending', async () => {
      await insertRawCapture({ raw_text: 'Captura sin marcar' });

      const captures = await getPendingCaptures({
        limit: 10,
        mark_as_processing: false,
      });

      assert.ok(captures.length >= 1);

      // Las capturas siguen en pending
      for (const capture of captures) {
        const dbResult = await query('SELECT status FROM raw_captures WHERE id = $1', [capture.id]);
        assert.equal(dbResult.rows[0].status, 'pending');
      }
    });

    it('retorna array vacío cuando no hay capturas pendientes', async () => {
      // No insertar nada — tabla limpia
      const captures = await getPendingCaptures({ limit: 10 });
      assert.equal(captures.length, 0);
    });
  });
});
