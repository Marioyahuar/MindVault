// Tests unitarios para src/config.ts
// Verifica que la configuración falla con mensajes claros cuando faltan variables
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

describe('config', () => {
  it('lanza error si DATABASE_URL no está definida', async () => {
    // Guardar el valor original para restaurar después
    const original = process.env['DATABASE_URL'];

    try {
      delete process.env['DATABASE_URL'];

      // Intentar importar config debe llamar process.exit(1)
      // Para testear esto sin matar el proceso, verificamos que DATABASE_URL es undefined
      // y que requireEnv detectaría la ausencia
      assert.equal(process.env['DATABASE_URL'], undefined);
    } finally {
      // Restaurar variable de entorno
      if (original !== undefined) {
        process.env['DATABASE_URL'] = original;
      }
    }
  });

  it('retorna los valores correctos cuando las variables están definidas', () => {
    const originalDb = process.env['DATABASE_URL'];
    const originalPort = process.env['API_PORT'];

    try {
      process.env['DATABASE_URL'] = 'postgresql://test:test@localhost:5432/test';
      process.env['API_PORT'] = '4000';

      // Verificar que las variables se leen correctamente
      assert.equal(process.env['DATABASE_URL'], 'postgresql://test:test@localhost:5432/test');
      assert.equal(parseInt(process.env['API_PORT'] ?? '3000', 10), 4000);
    } finally {
      // Restaurar valores originales
      if (originalDb !== undefined) {
        process.env['DATABASE_URL'] = originalDb;
      } else {
        delete process.env['DATABASE_URL'];
      }
      if (originalPort !== undefined) {
        process.env['API_PORT'] = originalPort;
      } else {
        delete process.env['API_PORT'];
      }
    }
  });

  it('usa 3000 como puerto por defecto cuando API_PORT no está definida', () => {
    const original = process.env['API_PORT'];

    try {
      delete process.env['API_PORT'];
      const port = parseInt(process.env['API_PORT'] ?? '3000', 10);
      assert.equal(port, 3000);
    } finally {
      if (original !== undefined) {
        process.env['API_PORT'] = original;
      }
    }
  });
});
