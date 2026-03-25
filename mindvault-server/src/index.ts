// Entry point de MindVault Server
// Inicia simultáneamente el MCP Server (stdio) y la REST API (HTTP)
import express from 'express';
import { config } from './config.js';
import { pool, query } from './db/client.js';
import router from './api/routes.js';
import { startMcpServer } from './mcp/server.js';

async function main(): Promise<void> {
  // Verificar conectividad con PostgreSQL antes de aceptar cualquier conexión
  // Si falla, el proceso termina con código 1 (no arranque parcial)
  process.stderr.write('[index] Verificando conectividad con PostgreSQL...\n');
  try {
    await query('SELECT 1');
    process.stderr.write('[index] Conexión a PostgreSQL establecida.\n');
  } catch (err) {
    process.stderr.write(
      `[index] Error: No se pudo conectar a PostgreSQL. Causa: ${(err as Error).message}\n`
    );
    process.exit(1);
  }

  // Configurar y arrancar la REST API
  const app = express();
  app.use(express.json());
  app.use(router);

  await new Promise<void>((resolve) => {
    app.listen(config.API_PORT, () => {
      process.stderr.write(`[index] REST API escuchando en el puerto ${config.API_PORT}.\n`);
      resolve();
    });
  });

  // Arrancar el MCP Server via stdio
  // IMPORTANTE: después de este punto, stdout queda reservado para el protocolo MCP
  process.stderr.write('[index] Iniciando MCP Server via stdio...\n');
  await startMcpServer();

  process.stderr.write('[index] MindVault Server completamente iniciado.\n');
}

// Manejadores de señales para cierre limpio del pool de DB
process.on('SIGTERM', () => {
  process.stderr.write('[index] Recibido SIGTERM — cerrando pool de DB...\n');
  pool.end().finally(() => process.exit(0));
});

process.on('SIGINT', () => {
  process.stderr.write('[index] Recibido SIGINT — cerrando pool de DB...\n');
  pool.end().finally(() => process.exit(0));
});

main().catch((err: Error) => {
  process.stderr.write(`[index] Error fatal durante el arranque: ${err.message}\n`);
  process.exit(1);
});
