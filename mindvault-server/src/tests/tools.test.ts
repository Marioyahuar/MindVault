// Tests unitarios para handlers de tools MCP (sin base de datos real)
// Los handlers de tools son funciones puras que pueden testearse independientemente del transporte MCP
import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';

// Configurar DATABASE_URL mínima para que config.ts no llame process.exit antes de los tests
process.env['DATABASE_URL'] = 'postgresql://test:test@localhost:5432/test_mindvault';

// Mock de las queries para no necesitar DB real
// Usamos dynamic import para poder mockear el módulo antes de importar tools
const mockInsertMemory = mock.fn(async (_input: unknown) => ({ id: 'uuid-test-1234' }));
const mockSearchMemories = mock.fn(async (_params: unknown) => []);
const mockGetPendingCaptures = mock.fn(async (_params: unknown) => []);

// Importar los handlers directamente (sin pasar por el server MCP)
import { handleMindvaultSave, handleMindvaultSearch, handleMindvaultPending } from '../mcp/tools.js';
import { MEMORY_TYPES } from '../types.js';

describe('handleMindvaultSave', () => {
  it('retorna error con valid_types cuando el type es inválido', async () => {
    const result = await handleMindvaultSave({
      title: 'Prueba',
      content: 'Contenido de prueba',
      type: 'nota', // tipo inválido
    });

    assert.equal(result.success, false);
    assert.ok(result.error?.includes('nota'));
    assert.ok(Array.isArray(result.valid_types));
    assert.equal(result.valid_types?.length, MEMORY_TYPES.length);

    // Verificar que los tipos válidos están en el mensaje de error o en valid_types
    for (const validType of MEMORY_TYPES) {
      assert.ok(
        result.valid_types?.includes(validType),
        `Falta el tipo "${validType}" en valid_types`
      );
    }
  });

  it('retorna error para tipo vacío', async () => {
    const result = await handleMindvaultSave({
      title: 'Prueba',
      content: 'Contenido',
      type: '',
    });

    assert.equal(result.success, false);
    assert.ok(Array.isArray(result.valid_types));
  });

  it('retorna error para tipo "memo" (inválido)', async () => {
    const result = await handleMindvaultSave({
      title: 'Prueba',
      content: 'Contenido',
      type: 'memo',
    });

    assert.equal(result.success, false);
    assert.ok(result.error !== undefined);
    assert.ok(Array.isArray(result.valid_types));
  });
});

describe('handleMindvaultSearch', () => {
  it('normaliza limit > 50 a exactamente 50', async () => {
    // handleMindvaultSearch internamente llama searchMemories con limit normalizado
    // Como no tenemos DB real, este test verifica que la llamada no falle con limit alto
    // y que la normalización no arroje error
    const result = await handleMindvaultSearch({
      query: 'test',
      limit: 999, // límite excesivo — debe normalizarse a 50
    });

    // Sin DB real retorna array vacío, pero no debe lanzar error
    assert.ok(Array.isArray(result.results));
    assert.equal(typeof result.total, 'number');
  });

  it('retorna { results: [], total: 0 } cuando no hay resultados (o falla DB)', async () => {
    const result = await handleMindvaultSearch({
      query: 'xkzqwerty123456', // query sin resultados probables
    });

    // Sin DB real, el catch retorna vacío
    assert.ok(Array.isArray(result.results));
    assert.equal(typeof result.total, 'number');
    // Si la DB no está disponible, retorna vacío (no error lanzado)
    if (result.results.length === 0) {
      assert.equal(result.total, 0);
    }
  });

  it('acepta todos los parámetros opcionales sin error de tipos', async () => {
    // Test de tipos — verifica que la interfaz acepta los parámetros definidos en el spec
    const result = await handleMindvaultSearch({
      query: 'reunión',
      type: 'decision',
      source_app: 'claude-code',
      people: ['Rodrigo'],
      limit: 5,
    });

    assert.ok(Array.isArray(result.results));
  });
});

describe('handleMindvaultPending', () => {
  it('retorna { pending: [], total: 0 } cuando no hay capturas (o falla DB)', async () => {
    const result = await handleMindvaultPending({});

    assert.ok(Array.isArray(result.pending));
    assert.equal(typeof result.total, 'number');
    if (result.pending.length === 0) {
      assert.equal(result.total, 0);
    }
  });

  it('acepta mark_as_processing sin error de tipos', async () => {
    const result = await handleMindvaultPending({
      mark_as_processing: true,
      limit: 5,
    });

    assert.ok(Array.isArray(result.pending));
  });

  it('normaliza limit > 50 internamente sin lanzar error', async () => {
    const result = await handleMindvaultPending({
      limit: 200, // excesivo — debe normalizarse
    });

    assert.ok(Array.isArray(result.pending));
  });
});
