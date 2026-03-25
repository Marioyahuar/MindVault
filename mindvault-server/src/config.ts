// Configuración del servidor — lee y valida variables de entorno al importar

/**
 * Lee DATABASE_URL del entorno. Falla explícitamente si no está definida.
 */
function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    process.stderr.write(`[config] Error: la variable de entorno "${name}" es requerida y no está definida.\n`);
    process.exit(1);
  }
  return value;
}

// Validar variables requeridas al importar el módulo
const DATABASE_URL = requireEnv('DATABASE_URL');
const API_PORT = parseInt(process.env['API_PORT'] ?? '3000', 10);

/**
 * Objeto de configuración centralizado con todas las variables de entorno
 */
export const config = {
  DATABASE_URL,
  API_PORT,
} as const;
