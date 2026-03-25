// Cliente PostgreSQL — pool singleton compartido por toda la aplicación
import pg from 'pg';
import { config } from '../config.js';

const { Pool } = pg;

/**
 * Pool de conexiones singleton.
 * Todos los módulos importan este pool para compartir las conexiones.
 */
export const pool = new Pool({
  connectionString: config.DATABASE_URL,
});

// Registrar errores del pool en stderr para no contaminar stdout (reservado para MCP)
pool.on('error', (err) => {
  process.stderr.write(`[db] Error inesperado en cliente del pool: ${err.message}\n`);
});

/**
 * Ejecuta una query usando el pool. Para operaciones simples sin transacción.
 */
export async function query(
  text: string,
  params?: unknown[]
): Promise<pg.QueryResult> {
  return pool.query(text, params);
}

/**
 * Obtiene un cliente del pool para operaciones transaccionales.
 * El caller es responsable de llamar client.release() al terminar.
 */
export async function getClient(): Promise<pg.PoolClient> {
  return pool.connect();
}
