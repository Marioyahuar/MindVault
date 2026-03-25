// MCP Server — instancia y configura el servidor MCP con las tres tools de MindVault
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import {
  handleMindvaultSave,
  handleMindvaultSearch,
  handleMindvaultPending,
} from './tools.js';
import { MEMORY_TYPES } from '../types.js';

/**
 * Crea y configura el servidor MCP con las tres tools registradas.
 * IMPORTANTE: stdout está reservado para el protocolo MCP — ningún log puede ir ahí.
 */
function createServer(): McpServer {
  const server = new McpServer({
    name: 'mindvault',
    version: '1.0.0',
  });

  // Tool: mindvault_save — persiste una memoria estructurada en PostgreSQL
  server.tool(
    'mindvault_save',
    'Guarda una memoria estructurada en MindVault. Usa esta tool para persistir información importante: decisiones, eventos, hechos, insights o referencias.',
    {
      title: z.string().describe('Título breve y descriptivo de la memoria'),
      content: z.string().describe('Contenido completo de la memoria'),
      type: z
        .enum(MEMORY_TYPES)
        .describe(`Tipo de memoria. Valores válidos: ${MEMORY_TYPES.join(', ')}`),
      source_app: z
        .string()
        .optional()
        .describe('Aplicación o contexto de origen (ej: "claude-code", "flotante")'),
      source_detail: z
        .string()
        .optional()
        .describe('Detalle adicional sobre el origen'),
      people: z
        .array(z.string())
        .optional()
        .describe('Personas relacionadas con esta memoria'),
      raw_capture_id: z
        .string()
        .optional()
        .describe('ID de la captura cruda en raw_captures que origina esta memoria'),
    },
    async (args) => {
      const result = await handleMindvaultSave(args);
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(result),
          },
        ],
      };
    }
  );

  // Tool: mindvault_search — busca memorias por texto completo con filtros opcionales
  server.tool(
    'mindvault_search',
    'Busca memorias en MindVault usando full-text search. Retorna resultados ordenados por relevancia.',
    {
      query: z
        .string()
        .describe('Texto de búsqueda — se busca en contenido y nombres de personas'),
      type: z
        .enum(MEMORY_TYPES)
        .optional()
        .describe('Filtrar por tipo de memoria'),
      source_app: z
        .string()
        .optional()
        .describe('Filtrar por aplicación de origen'),
      people: z
        .array(z.string())
        .optional()
        .describe('Filtrar memorias que incluyan estas personas'),
      limit: z
        .number()
        .int()
        .min(1)
        .max(50)
        .optional()
        .describe('Número máximo de resultados (default: 10, máximo: 50)'),
    },
    async (args) => {
      const result = await handleMindvaultSearch(args);
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(result),
          },
        ],
      };
    }
  );

  // Tool: mindvault_pending — lista capturas crudas pendientes de estructurar
  server.tool(
    'mindvault_pending',
    'Lista las capturas crudas pendientes de procesar en MindVault. Úsala para revisar qué textos esperan ser estructurados como memorias.',
    {
      limit: z
        .number()
        .int()
        .min(1)
        .max(50)
        .optional()
        .describe('Número máximo de capturas a retornar (default: 10, máximo: 50)'),
      mark_as_processing: z
        .boolean()
        .optional()
        .describe(
          'Si es true, marca las capturas retornadas como "processing" para evitar procesamiento duplicado'
        ),
    },
    async (args) => {
      const result = await handleMindvaultPending(args);
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(result),
          },
        ],
      };
    }
  );

  return server;
}

/**
 * Inicia el servidor MCP usando el transporte stdio.
 * El transporte lee de stdin y escribe en stdout — es imperativo no escribir nada más en stdout.
 */
export async function startMcpServer(): Promise<void> {
  const server = createServer();
  const transport = new StdioServerTransport();

  await server.connect(transport);
  process.stderr.write('[mcp] Servidor MCP conectado via stdio y listo para recibir mensajes.\n');
}
