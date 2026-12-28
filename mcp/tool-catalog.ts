import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
   ListToolsRequestSchema,
   type CallToolResult,
   type ToolAnnotations,
} from '@modelcontextprotocol/sdk/types.js';
import { z, type ZodRawShape } from 'zod';

// Daily-driver tools advertised directly in tools/list; all other actions remain available
// through triangle_manage (with on-demand schema help) and via direct legacy tools/call.
export const CORE_TOOL_NAMES = new Set([
   'triangle_report',
   'triangle_workspace',
   'triangle_list_projects',
   'triangle_get_project',
   'triangle_list_issues',
   'triangle_get_issue',
   'triangle_get_execution_path',
   'triangle_save_issue',
   'triangle_manage',
]);

// Validates ISO 8601 dates without emitting Zod v4's 285-char leap-year regex into JSON Schema.
export const isoDateSchema = z
   .string()
   .refine((value) => !Number.isNaN(Date.parse(value)), 'Must be a valid ISO 8601 timestamp.');

interface RegisteredEntry {
   name: string;
   shortAction: string;
   description?: string;
   inputSchema?: ZodRawShape;
   annotations?: ToolAnnotations;
   handler: (args: Record<string, unknown>) => Promise<CallToolResult> | CallToolResult;
}

function stripSchemaNoise(node: unknown): unknown {
   if (Array.isArray(node)) {
      return node.map(stripSchemaNoise);
   }
   if (!node || typeof node !== 'object') {
      return node;
   }
   const record = node as Record<string, unknown>;

   // Collapse Zod v4's `anyOf: [{ type: T, ... }, { type: "null" }]` into `{ type: [T, "null"], ... }`.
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

function toCompactJsonSchema(shape?: ZodRawShape): Record<string, unknown> {
   if (!shape || Object.keys(shape).length === 0) {
      return { type: 'object', properties: {} };
   }
   const raw = z.toJSONSchema(z.object(shape), {
      unrepresentable: 'any',
      io: 'input',
   });
   return stripSchemaNoise(raw) as Record<string, unknown>;
}

function actionDomain(shortAction: string): string {
   if (shortAction.includes('automation')) return 'automations';
   if (shortAction.includes('issue_status')) return 'issue_statuses';
   if (shortAction.includes('project_option')) return 'project_options';
   if (shortAction.includes('area')) return 'areas';
   if (shortAction.includes('label')) return 'labels';
   if (shortAction.includes('document') || shortAction.includes('repository')) return 'documents';
   if (shortAction.includes('experiment')) return 'experiments';
   if (shortAction.includes('preference') || shortAction.includes('profile')) return 'preferences';
   if (shortAction.includes('project')) return 'projects';
   return 'issues';
}

export function createCompactCatalog(server: McpServer) {
   const entries = new Map<string, RegisteredEntry>();
   const byShortAction = new Map<string, RegisteredEntry>();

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
      const shortAction = name.startsWith('triangle_') ? name.slice('triangle_'.length) : name;
      const entry: RegisteredEntry = {
         name,
         shortAction,
         description: config.description ?? config.title,
         inputSchema: config.inputSchema,
         annotations: config.annotations,
         handler: handler as RegisteredEntry['handler'],
      };
      entries.set(name, entry);
      if (!CORE_TOOL_NAMES.has(name)) {
         byShortAction.set(shortAction, entry);
      }
   }

   function formatHelp(query?: string): string {
      const secondary = Array.from(byShortAction.values());
      if (!query?.trim()) {
         const grouped = new Map<string, string[]>();
         for (const entry of secondary) {
            const domain = actionDomain(entry.shortAction);
            const list = grouped.get(domain) ?? [];
            list.push(entry.shortAction);
            grouped.set(domain, list);
         }
         const lines = [
            'Secondary Triangle actions (call triangle_manage({ action, params })). Pass params:{query:"<action or domain>"} for exact parameter schemas:',
         ];
         for (const [domain, actions] of grouped.entries()) {
            lines.push(`${domain}: ${actions.join(', ')}`);
         }
         return lines.join('\n');
      }

      const needle = query.trim().toLowerCase();
      const matches = secondary.filter(
         (entry) =>
            entry.shortAction.toLowerCase().includes(needle) ||
            entry.name.toLowerCase().includes(needle) ||
            actionDomain(entry.shortAction).includes(needle) ||
            (entry.description?.toLowerCase().includes(needle) ?? false)
      );
      if (matches.length === 0) {
         return `No action matches "${query}". Call triangle_manage({ action: "help" }) to list all actions.`;
      }
      return JSON.stringify(
         matches.map((entry) => ({
            action: entry.shortAction,
            ...(entry.description ? { description: entry.description } : {}),
            params: toCompactJsonSchema(entry.inputSchema),
         }))
      );
   }

   function install() {
      registerTool(
         'triangle_manage',
         {
            description:
               'Run secondary Triangle operations (comments, blockers, artifacts, triage, archive/close/assign/claim/delete issue, project/update/area CRUD, options, labels, statuses, documents/repos, experiments, automations, views/profile). Pass action:"help" (optional params:{query}) for action list and schemas.',
            inputSchema: {
               action: z
                  .string()
                  .min(1)
                  .describe('Action name (e.g. add_issue_comment, list_documents) or "help".'),
               params: z.record(z.string(), z.unknown()).optional(),
            },
         },
         async ({ action, params }) => {
            const normalized = action.trim();
            if (normalized === 'help') {
               const query = typeof params?.query === 'string' ? params.query : undefined;
               return { content: [{ type: 'text' as const, text: formatHelp(query) }] };
            }

            const entry =
               byShortAction.get(normalized) ??
               entries.get(normalized) ??
               entries.get(`triangle_${normalized}`);
            if (!entry || entry.name === 'triangle_manage') {
               return {
                  content: [
                     {
                        type: 'text' as const,
                        text: `Unknown action "${action}". Call triangle_manage({ action: "help" }) to see available actions.`,
                     },
                  ],
                  isError: true,
               };
            }

            const rawArgs = params ?? {};
            if (entry.inputSchema && Object.keys(entry.inputSchema).length > 0) {
               const parsed = await z.object(entry.inputSchema).safeParseAsync(rawArgs);
               if (!parsed.success) {
                  return {
                     content: [
                        {
                           type: 'text' as const,
                           text: `Invalid params for ${entry.shortAction}: ${parsed.error.issues.map((issue) => `${issue.path.join('.') || 'params'}: ${issue.message}`).join('; ')}. Call triangle_manage({ action: "help", params: { query: "${entry.shortAction}" } }) for schema.`,
                        },
                     ],
                     isError: true,
                  };
               }
               return entry.handler(parsed.data as Record<string, unknown>);
            }
            return entry.handler(rawArgs);
         }
      );

      // Expose only the compact 10-tool catalog in tools/list while keeping all 56 registered
      // handlers active in CallToolRequestSchema for direct legacy callers.
      server.server.setRequestHandler(ListToolsRequestSchema, () => ({
         tools: Array.from(entries.values())
            .filter((entry) => CORE_TOOL_NAMES.has(entry.name))
            .map((entry) => ({
               name: entry.name,
               ...(entry.description ? { description: entry.description } : {}),
               inputSchema: toCompactJsonSchema(entry.inputSchema),
               ...(entry.annotations ? { annotations: entry.annotations } : {}),
            })),
      }));
   }

   return { registerTool, install };
}
