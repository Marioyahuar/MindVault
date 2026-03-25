// Script de migración — ejecuta 001-init.sql contra la base de datos configurada
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { pool } from './client.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

async function runMigration(): Promise<void> {
  const sqlPath = join(__dirname, 'migrations', '001-init.sql');

  process.stderr.write(`[migrate] Leyendo migración desde: ${sqlPath}\n`);
  const sql = readFileSync(sqlPath, 'utf-8');

  process.stderr.write('[migrate] Ejecutando migración...\n');
  await pool.query(sql);
  process.stderr.write('[migrate] Migración completada con éxito.\n');
}

runMigration()
  .catch((err: Error) => {
    process.stderr.write(`[migrate] Error durante la migración: ${err.message}\n`);
    process.exit(1);
  })
  .finally(() => {
    // Cerrar el pool para que el proceso termine limpiamente
    pool.end().catch(() => {});
  });
