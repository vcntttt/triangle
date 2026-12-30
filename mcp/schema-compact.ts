import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
   ListToolsRequestSchema,
   type CallToolResult,
   type ToolAnnotations,
} from '@modelcontextprotocol/sdk/types.js';
import { z, type ZodRawShape } from 'zod';

import { t3ThreadLink } from '../lib/t3-threads';

// Validates ISO 8601 timestamps without emitting Zod v4's 285-char leap-year regex into JSON Schema.
export const isoDateSchema = z
   .string()
   .refine((value) => !Number.isNaN(Date.parse(value)), 'Must be a valid ISO 8601 timestamp.');

export const agentSourceSchema = z.object({
   agent: z
      .string()
      .trim()
      .toLowerCase()
      .min(1)
      .refine((agent) => agent !== 'me', 'must name the agent, not the user'),
   model: z.string().trim().min(1),
   effort: z.string().trim().min(1).optional(),
   thread: z.string().regex(t3ThreadLink, 'must be a t3-thread:// link').optional(),
   threadTitle: z.string().optional(),
   subagent: z.string().optional(),
   verified: z.boolean().optional(),
});

const missingSource =
   'This write must be signed and arrived without `source`. Repeat it with source: {agent, model, effort, thread}: the exact model ID, your reasoning effort, and the t3-thread:// link of this thread (t3_thread_list gives it). Omit thread only outside T3 Code, and effort only if your harness has none.';

interface RegisteredTool {
   name: string;
   description?: string;
   inputSchema?: ZodRawShape;
   annotations?: ToolAnnotations;
   authored?: boolean;
}

// Strips JSON Schema boilerplate that adds tokens without changing tool semantics:
// `$schema`, `additionalProperties: false`, empty `required`, `minLength: 1`, redundant
// `type: "string"` beside `enum`, Zod v4 datetime regexes, and verbose `anyOf` + `null` unions.
export function stripSchemaNoise(node: unknown): unknown {
   if (Array.isArray(node)) {
      return node.map(stripSchemaNoise);
   }
   if (!node || typeof node !== 'object') {
      return node;
   }
   const record = node as Record<string, unknown>;

   if (Array.isArray(record.anyOf) && record.anyOf.length === 2) {
      const nonNull = record.anyOf.find(
         (branch) =>
            branch &&
            typeof branch === 'object' &&
            (branch as Record<string, unknown>).type !== 'null'
      ) as Record<string, unknown> | undefined;
      const hasNull = record.anyOf.some(
         (branch) =>
            branch &&
            typeof branch === 'object' &&
            (branch as Record<string, unknown>).type === 'null'
      );
      if (nonNull && hasNull && typeof nonNull.type === 'string') {
         const merged: Record<string, unknown> = {
            ...nonNull,
            ...record,
            type: [nonNull.type, 'null'],
         };
         delete merged.anyOf;
         return stripSchemaNoise(merged);
      }
   }

   const out: Record<string, unknown> = {};
   for (const [key, value] of Object.entries(record)) {
      if (key === '$schema') continue;
      if (key === 'additionalProperties' && value === false) continue;
      if (key === 'required' && Array.isArray(value) && value.length === 0) continue;
      if (key === 'minLength' && value === 1) continue;
      if (key === 'type' && value === 'string' && Array.isArray(record.enum)) continue;
      if (
         key === 'pattern' &&
         record.format === 'date-time' &&
         typeof value === 'string' &&
         value.length > 60
      ) {
         continue;
      }
      out[key] = stripSchemaNoise(value);
   }
   return out;
}

export function toCompactJsonSchema(shape?: ZodRawShape): Record<string, unknown> {
   if (!shape || Object.keys(shape).length === 0) {
      return { type: 'object', properties: {} };
   }
   const raw = z.toJSONSchema(z.object(shape), {
      unrepresentable: 'any',
      io: 'input',
   });
   return stripSchemaNoise(raw) as Record<string, unknown>;
}

// Keeps all direct tools registered and advertised in tools/list, while serving
// noise-free JSON Schemas (saving ~45% schema tokens in both eager and deferred MCP clients).
export function createCompactToolRegistrar(server: McpServer) {
   const tools: RegisteredTool[] = [];

   function registerTool<Shape extends ZodRawShape | undefined = undefined>(
      name: string,
      config: {
         title?: string;
         description?: string;
         inputSchema?: Shape;
         annotations?: ToolAnnotations;
      },
      handler: (
         args: Shape extends ZodRawShape ? z.infer<z.ZodObject<Shape>> : Record<string, unknown>
      ) => Promise<CallToolResult> | CallToolResult
   ) {
      server.registerTool(
         name,
         config as Parameters<McpServer['registerTool']>[1],
         handler as Parameters<McpServer['registerTool']>[2]
      );
      tools.push({
         name,
         description: config.description ?? config.title,
         inputSchema: config.inputSchema,
         annotations: config.annotations,
      });
   }

   // For writes that leave a signed record. The harness hook adds `source`, so tools/list only
   // hints at it: the error explains the fields to the few agents that must fill them in.
   function registerAuthoredTool<Shape extends ZodRawShape>(
      name: string,
      config: { description: string; inputSchema: Shape; annotations?: ToolAnnotations },
      handler: (
         args: z.infer<z.ZodObject<Shape>> & { source: z.infer<typeof agentSourceSchema> }
      ) => Promise<CallToolResult>
   ) {
      server.registerTool(
         name,
         {
            ...config,
            inputSchema: { ...config.inputSchema, source: agentSourceSchema.optional() },
         } as Parameters<McpServer['registerTool']>[1],
         ((args: Parameters<typeof handler>[0]) =>
            args.source
               ? handler(args)
               : {
                    content: [{ type: 'text', text: missingSource }],
                    isError: true,
                 }) as Parameters<McpServer['registerTool']>[2]
      );
      tools.push({ name, ...config, authored: true });
   }

   function advertisedSchema(tool: RegisteredTool) {
      const schema = toCompactJsonSchema(tool.inputSchema);
      if (!tool.authored) return schema;
      return { ...schema, properties: { ...schema.properties!, source: { type: 'object' } } };
   }

   function install() {
      server.server.setRequestHandler(ListToolsRequestSchema, () => ({
         tools: tools.map((tool) => ({
            name: tool.name,
            ...(tool.description ? { description: tool.description } : {}),
            inputSchema: advertisedSchema(tool),
            ...(tool.annotations ? { annotations: tool.annotations } : {}),
         })),
      }));
   }

   return { registerTool, registerAuthoredTool, install };
}
