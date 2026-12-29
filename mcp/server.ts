import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ConvexHttpClient } from 'convex/browser';
import { z } from 'zod';

import { api } from '../convex/_generated/api';
import type { Id } from '../convex/_generated/dataModel';
import { normalizeInlineToken } from '../lib/issue-inline-tokens';
import { isResolvedIssueStatus } from '../lib/issue-status';
import { getEffectiveProjectHealth, type ProjectHealthId } from '../lib/project-health';
import {
   buildIssueListContent,
   formatDocumentListText,
   formatExecutionPathText,
   formatIssueDetailText,
   formatOneLineIssueConfirmation,
   formatProjectViewText,
   formatWorkspaceText,
   sanitizeInline,
   shouldDefaultExcludeClosed,
   toCompactListProjectsJson,
} from './compact-format';

// Compact on purpose: agents pay for every character, and none of them needs the indentation.
function result(value: unknown) {
   const text = typeof value === 'string' ? value : JSON.stringify(value);
   return {
      content: [{ type: 'text' as const, text }],
   };
}

function toolError(error: unknown) {
   const raw = error instanceof Error ? error.message : 'Unexpected Triangle MCP error.';
   // Convex wraps the useful sentence in a request ID and a stack trace.
   const message = /Uncaught (?:Convex)?Error: (.+)/.exec(raw)?.[1] ?? raw;
   return {
      content: [{ type: 'text' as const, text: message }],
      isError: true,
   };
}

async function run<T>(operation: () => Promise<T>) {
   try {
      return result(await operation());
   } catch (error) {
      return toolError(error);
   }
}

// Issue mutations confirm the change in one line; triangle_get_issue returns the full record.
async function runIssueMutation(
   operation: () => Promise<{
      id: string;
      identifier: string;
      title: string;
      status: string;
      humanAction: string | null;
   } | null>
) {
   return run(async () => {
      const issue = await operation();
      if (!issue) throw new Error('Issue not found.');
      return formatOneLineIssueConfirmation(issue);
   });
}

interface HealthBearingProject {
   health: ProjectHealthId;
   healthSetAt: string | null;
   attention: string;
   latestUpdate: { createdAt: string } | null;
}

// Agents see the same health as the UI: the declared value, decayed by the attention's cadence.
function withEffectiveHealth<P extends HealthBearingProject>(
   project: P,
   attentionOptions: Array<{ id: string; updateCadenceDays?: number | null }>
) {
   const effective = getEffectiveProjectHealth({
      declared: project.health,
      assessedAt: project.healthSetAt ?? project.latestUpdate?.createdAt ?? null,
      cadenceDays: attentionOptions.find((option) => option.id === project.attention)
         ?.updateCadenceDays,
   });
   return {
      ...project,
      health: effective.health,
      declaredHealth: effective.declared,
      daysSinceHealthAssessment: effective.daysSinceAssessment,
      healthIsStale: effective.isStale,
   };
}

// Finds @area tokens the way the update composer writes them, so agent-written updates link areas.
function findAreaMentions(body: string, areas: Array<{ id: string; name: string }>) {
   return areas.flatMap((area) => {
      const token = `@${normalizeInlineToken(area.name)}`;
      const mentions: Array<{ areaId: string; start: number; end: number }> = [];
      for (let start = body.indexOf(token); start !== -1; start = body.indexOf(token, start + 1)) {
         const end = start + token.length;
         if (!/[a-z0-9-]/.test(body[end] ?? '')) mentions.push({ areaId: area.id, start, end });
      }
      return mentions;
   });
}

const humanActionSchema = z
   .string()
   .min(1)
   .max(200)
   .describe(
      '«Te toca»: the concrete action only the human can take, in Spanish, in the imperative, and in plain text, e.g. "Prueba el respaldo en tu teléfono".'
   );
const healthSchema = z.enum(['no-update', 'off-track', 'on-track', 'at-risk']);
const formatSchema = z.enum(['text', 'json']).optional();
const optionKindSchema = z.enum(['status', 'priority', 'attention']);
const cadenceSchema = z
   .number()
   .int()
   .min(1)
   .max(365)
   .nullable()
   .describe(
      'Attention only: days between expected project updates. After one missed period health shows at-risk, after two off-track. null disables decay.'
   );
const experimentStatusSchema = z.enum([
   'idea',
   'ready',
   'running',
   'review',
   'completed',
   'discarded',
]);

const experimentCategorySchema = z.enum(['prompt', 'other']);

const issueViewPatchSchema = z
   .object({
      viewType: z.enum(['list', 'grid', 'graph']),
      listMode: z.enum(['hierarchy', 'flat']),
      objectiveIssueIds: z.array(z.string()),
      showEmptyStatuses: z.boolean(),
      hideCompletedIssues: z.boolean(),
      groupBy: z.enum(['status', 'priority', 'project', 'assignee', 'none']),
      orderBy: z.enum(['priority', 'created', 'title']),
      orderDirection: z.enum(['ascending', 'descending']),
      showSubissues: z.boolean(),
      showEmptyGroups: z.boolean(),
      visibleProperties: z
         .object({
            identifier: z.boolean(),
            labels: z.boolean(),
            project: z.boolean(),
            area: z.boolean(),
            dependencies: z.boolean(),
            assignee: z.boolean(),
            createdAt: z.boolean(),
         })
         .partial(),
   })
   .partial();

const issueFiltersPatchSchema = z
   .object({
      status: z.array(z.string()),
      assignee: z.array(z.string()),
      priority: z.array(z.string()),
      labels: z.array(z.string()),
      project: z.array(z.string()),
      area: z.array(z.string()),
   })
   .partial();

const projectViewPatchSchema = z
   .object({
      viewType: z.enum(['list', 'board']),
      groupBy: z.enum(['status', 'priority', 'attention', 'health']),
      showEmptyGroups: z.boolean(),
      visibleProperties: z
         .object({
            health: z.boolean(),
            priority: z.boolean(),
            lead: z.boolean(),
            targetDate: z.boolean(),
            status: z.boolean(),
            attention: z.boolean(),
         })
         .partial(),
   })
   .partial();

const projectFiltersPatchSchema = z
   .object({
      health: z.array(healthSchema),
      priority: z.array(z.string()),
      sort: z.enum([
         'title-asc',
         'title-desc',
         'date-asc',
         'date-desc',
         'status-asc',
         'status-desc',
         'priority-asc',
         'priority-desc',
      ]),
   })
   .partial();

const sidebarPatchSchema = z
   .object({
      itemOrder: z.array(z.string()),
      hiddenItems: z.array(z.string()),
      collapsedSections: z.array(z.string()),
      showBadges: z.boolean(),
      projectOrder: z.array(z.string()),
   })
   .partial();

export function createTriangleMcpServer(
   convexUrl = process.env.CONVEX_SELF_HOSTED_URL ?? process.env.VITE_CONVEX_URL
) {
   if (!convexUrl) {
      throw new Error('CONVEX_SELF_HOSTED_URL or VITE_CONVEX_URL is required.');
   }

   const convex = new ConvexHttpClient(convexUrl, {
      logger: false,
      skipConvexDeploymentUrlCheck: true,
   });
   const server = new McpServer(
      { name: 'triangle', version: '0.3.0' },
      {
         instructions:
            'Finish work with triangle_report: one call records the outcome of an issue or project and what still waits for the human. When examining or working on one or more issues, call triangle_get_execution_path first with those issues as objectiveIdentifiers. It returns prerequisites, ready work, blockers, parallel stages, and full context (description, comments, artifacts, documents, «Te toca») for every objective and ready prerequisite, so you do not need a follow-up triangle_get_issue. Issue, project, area, and document tools accept human-readable identifiers (PON-159), project slugs/keys/names (ponderapp, PON), and area names directly—no lookup call needed first.',
      }
   );

   server.registerTool(
      'triangle_report',
      {
         title: 'Report work to Triangle',
         description:
            'Record what happened when work finishes, blocks, or needs the human. One call, no lookups first: target is an issue identifier (PON-159) or a project slug, key, or name. On an issue it stores the summary as a comment, moves the status, and keeps it as the resolution when completed. On a project it adds one line to the update of the week. Returns one line.',
         inputSchema: {
            target: z.string().min(1).describe('PON-159, or a project such as homelab.'),
            summary: z
               .string()
               .min(1)
               .max(600)
               .describe(
                  'Outcome in one or two sentences, in Spanish: what changed for the product.'
               ),
            status: z
               .string()
               .optional()
               .describe(
                  'in-progress, technical-review (waits for the human), paused, or completed (integrated, verified, and needing no human judgment). Omit to keep it.'
               ),
            humanAction: humanActionSchema
               .nullable()
               .optional()
               .describe(
                  '«Te toca», issues only: the concrete action only the human can take, in Spanish and in the imperative. null clears it once done. An issue cannot be completed while it has one.'
               ),
            links: z.array(z.string().url()).max(5).optional().describe('PR, commit, or evidence.'),
            health: healthSchema
               .optional()
               .describe('Projects only. Omit to keep the declared health.'),
            agent: z.enum(['claude', 'codex', 'opencode', 'antigravity']).optional(),
         },
         annotations: { idempotentHint: true },
      },
      (input) => run(() => convex.mutation(api.reports.create, input))
   );

   server.registerTool(
      'triangle_workspace',
      {
         title: 'Triangle workspace',
         description:
            'Return issue statuses, project statuses, priorities and attentions (with update cadence), projects with effective health, areas, and labels in a single compact read. format:"json" adds label, area, and update IDs.',
         inputSchema: {
            format: formatSchema.describe('Response format. Defaults to compact text.'),
         },
         annotations: { readOnlyHint: true },
      },
      ({ format }) =>
         run(async () => {
            const snapshot = await convex.query(api.projects.workspaceSnapshot, {});
            const hydrated = {
               ...snapshot,
               projects: snapshot.projects.map((project) =>
                  withEffectiveHealth(project, snapshot.projectAttentions)
               ),
            };
            return format === 'json' ? hydrated : formatWorkspaceText(hydrated);
         })
   );

   server.registerTool(
      'triangle_get_execution_path',
      {
         title: 'Get Triangle execution path',
         description:
            "Start here whenever you examine or work on one or more issues. Returns every transitive prerequisite, ready work, direct blockers, parallel stages, and each objective's description, comments, artifacts, documents, and «Te toca» (no follow-up triangle_get_issue needed). Ephemeral: never changes user objectives.",
         inputSchema: {
            objectiveIdentifiers: z
               .array(z.string().min(1))
               .min(1)
               .describe('Human-readable issue identifiers that this agent wants to achieve.'),
            includeCompleted: z
               .boolean()
               .optional()
               .describe('Include completed prerequisites in issue details. Defaults to false.'),
            format: formatSchema.describe('Response format. Defaults to compact text.'),
         },
         annotations: { readOnlyHint: true, idempotentHint: true },
      },
      ({ objectiveIdentifiers, includeCompleted, format }) =>
         run(async () => {
            const path = await convex.query(api.issues.executionPath, {
               objectiveIdentifiers,
               includeCompleted,
            });
            return format === 'json' ? path : formatExecutionPathText(path);
         })
   );

   server.registerTool(
      'triangle_list_issues',
      {
         title: 'List Triangle issues',
         description:
            'Search issues with combinable project (slug/key/id), text query, label, status, readyOnly, age, and activity filters. Excludes closed issues by default (reporting how many were omitted) unless query, statuses, updatedAfter/Before, or excludeClosed:false is passed. Returns compact rows without descriptions; blockedBy lists only open blockers.',
         inputSchema: {
            projectId: z.string().optional().describe('Project slug, key, name, or ID.'),
            project: z
               .string()
               .optional()
               .describe('Alias for projectId (slug, key, name, or ID).'),
            query: z
               .string()
               .optional()
               .describe('Filter by identifier or title substring (includes closed).'),
            labelIds: z.array(z.string()).optional(),
            statuses: z.array(z.string()).optional(),
            excludeClosed: z.boolean().optional(),
            readyOnly: z
               .boolean()
               .optional()
               .describe(
                  'Only open, unblocked issues not waiting on the human, sorted by priority.'
               ),
            createdBefore: z.string().datetime().optional(),
            createdAfter: z.string().datetime().optional(),
            updatedBefore: z.string().datetime().optional(),
            updatedAfter: z.string().datetime().optional(),
            awaitingHuman: z
               .boolean()
               .optional()
               .describe('Only issues that wait for the human («Te toca»).'),
            limit: z.number().int().min(1).max(500).optional(),
            format: formatSchema.describe(
               'json (default, sparse JSON for scripts/clients) or text (grouped compact text).'
            ),
         },
         annotations: { readOnlyHint: true },
      },
      async ({ format, ...input }) => {
         try {
            const excludeClosed = shouldDefaultExcludeClosed(input);
            const includeProject = !(input.projectId || input.project);
            // When excluding closed implicitly (not readyOnly), fetch all matches once so we can
            // report the exact omitted closed count alongside the open rows.
            if (excludeClosed && !input.readyOnly) {
               const allRows = await convex.query(api.issues.search, {
                  ...input,
                  excludeClosed: false,
                  limit: undefined,
               });
               const openRows = allRows.filter((row) => !isResolvedIssueStatus(row.status));
               const omittedClosed = allRows.length - openRows.length;
               const visible = input.limit ? openRows.slice(0, input.limit) : openRows;
               return {
                  content: buildIssueListContent(visible, {
                     format,
                     includeProject,
                     omittedClosed,
                  }),
               };
            }
            const rows = await convex.query(api.issues.search, { ...input, excludeClosed });
            return {
               content: buildIssueListContent(rows, {
                  format,
                  includeProject,
                  omittedClosed: 0,
               }),
            };
         } catch (error) {
            return toolError(error);
         }
      }
   );

   server.registerTool(
      'triangle_get_issue',
      {
         title: 'Get a Triangle issue',
         description:
            'Get the detail of one issue by its human-readable identifier, such as PON-167. Audit activity is omitted by default; pass includeActivity:true when needed.',
         inputSchema: {
            identifier: z.string().min(1),
            includeActivity: z.boolean().optional(),
            format: formatSchema.describe('Response format. Defaults to compact text.'),
         },
         annotations: { readOnlyHint: true },
      },
      ({ identifier, includeActivity, format }) =>
         run(async () => {
            const detail = await convex.query(api.issues.detail, { issueIdentifier: identifier });
            if (!detail) return null;
            return format === 'json' ? detail : formatIssueDetailText(detail, includeActivity);
         })
   );

   server.registerTool(
      'triangle_create_issue',
      {
         title: 'Create a Triangle issue',
         description:
            'Create an issue. New issues are always assigned to the current personal user (me). Use projectName and labelNames when possible; use workspace data first to choose valid status and priority IDs.',
         inputSchema: {
            title: z.string().min(1),
            description: z.string().optional(),
            status: z.string().min(1),
            priority: z.string().min(1),
            environment: z.enum(['development', 'production']).optional(),
            projectId: z.string().optional(),
            projectName: z.string().optional(),
            areaId: z.string().optional(),
            labelIds: z.array(z.string()).optional(),
            labelNames: z.array(z.string()).optional(),
            estimatedHours: z.number().nonnegative().optional(),
            dueDate: z.string().datetime().optional(),
            parentIssueId: z.string().optional(),
            humanAction: humanActionSchema.optional(),
         },
      },
      (input) =>
         runIssueMutation(() =>
            convex.mutation(api.issues.create, {
               ...input,
               assigneeId: 'me',
            })
         )
   );

   server.registerTool(
      'triangle_update_issue',
      {
         title: 'Update a Triangle issue',
         description:
            'Update an issue by identifier (e.g. PON-159) or internal ID. Omit fields that should remain unchanged. Passing null clears description, due date, parent, project, or assignee.',
         inputSchema: {
            issueId: z.string().min(1),
            title: z.string().min(1).optional(),
            description: z.string().nullable().optional(),
            status: z.string().min(1).optional(),
            priority: z.string().min(1).optional(),
            environment: z.enum(['development', 'production']).optional(),
            projectId: z.string().nullable().optional(),
            projectName: z.string().nullable().optional(),
            areaId: z.string().nullable().optional(),
            labelIds: z.array(z.string()).optional(),
            labelNames: z.array(z.string()).optional(),
            assigneeId: z.string().nullable().optional(),
            estimatedHours: z.number().nonnegative().nullable().optional(),
            dueDate: z.string().datetime().nullable().optional(),
            parentIssueId: z.string().nullable().optional(),
            humanAction: humanActionSchema.nullable().optional(),
         },
      },
      (input) => runIssueMutation(() => convex.mutation(api.issues.update, input))
   );

   server.registerTool(
      'triangle_set_issue_status',
      {
         title: 'Set Triangle issue status',
         description:
            'Change an issue status, with optional child cascading and parent advancement.',
         inputSchema: {
            issueId: z.string().min(1),
            status: z.string().min(1),
            cascadeChildren: z.boolean().optional(),
            advanceParent: z.boolean().optional(),
         },
      },
      (input) => runIssueMutation(() => convex.mutation(api.issues.setStatus, input))
   );

   server.registerTool(
      'triangle_archive_issue',
      {
         title: 'Archive a Triangle issue',
         description:
            'Archive an issue. This changes its status to archived and is reversible through triangle_set_issue_status.',
         inputSchema: { issueId: z.string().min(1) },
         annotations: { destructiveHint: true },
      },
      ({ issueId }) => runIssueMutation(() => convex.mutation(api.issues.archive, { issueId }))
   );

   server.registerTool(
      'triangle_close_issue',
      {
         title: 'Close Triangle issue with resolution',
         description:
            'Mark an issue completed and persist its resolution. Reopening the issue later does not erase the resolution.',
         inputSchema: { issueId: z.string().min(1), resolution: z.string().min(1) },
      },
      (input) => runIssueMutation(() => convex.mutation(api.issues.close, input))
   );

   server.registerTool(
      'triangle_assign_issue',
      {
         title: 'Assign Triangle issue',
         description: 'Assign an issue to an assignee ID, or pass null to unassign it.',
         inputSchema: { issueId: z.string().min(1), assigneeId: z.string().nullable() },
      },
      (input) => runIssueMutation(() => convex.mutation(api.issues.assign, input))
   );

   server.registerTool(
      'triangle_claim_issue',
      {
         title: 'Claim Triangle issue',
         description: 'Assign an issue to the current local Triangle user.',
         inputSchema: { issueId: z.string().min(1) },
      },
      (input) => runIssueMutation(() => convex.mutation(api.issues.claim, input))
   );

   server.registerTool(
      'triangle_add_issue_comment',
      {
         title: 'Add issue comment',
         description:
            'Add a comment or triage note to an issue by identifier (e.g. PON-159) or internal ID. Use authorId to mark the author ("me" or assistant name). Returns the comment ID.',
         inputSchema: {
            issueId: z.string().min(1),
            body: z.string().min(1),
            kind: z.enum(['comment', 'triage-note']).optional(),
            authorId: z.enum(['me', 'claude', 'codex', 'opencode', 'antigravity']).optional(),
         },
      },
      (input) => run(() => convex.mutation(api.issues.addComment, input))
   );

   server.registerTool(
      'triangle_activity_after_triage',
      {
         title: 'Detect activity after triage',
         description:
            'Report issue changes, comments, and artifacts created after a specific triage note.',
         inputSchema: {
            issueId: z.string().min(1),
            triageNoteId: z.string().min(1),
         },
         annotations: { readOnlyHint: true },
      },
      (input) => run(() => convex.query(api.issues.activityAfterTriage, input))
   );

   server.registerTool(
      'triangle_attach_issue_artifact',
      {
         title: 'Attach issue artifact',
         description:
            'Link a research result, prototype, document, or other HTTP(S) artifact to an issue.',
         inputSchema: {
            issueId: z.string().min(1),
            title: z.string().min(1),
            url: z.string().url(),
            kind: z.enum(['research', 'prototype', 'document', 'other']),
            description: z.string().optional(),
         },
      },
      (input) => run(() => convex.mutation(api.issues.addArtifact, input))
   );

   server.registerTool(
      'triangle_list_projects',
      {
         title: 'List Triangle projects',
         description:
            'List projects with their latest update and effective health (declared health decayed by attention cadence).',
         annotations: { readOnlyHint: true },
      },
      () =>
         run(async () => {
            const page = await convex.query(api.projects.page, {});
            return toCompactListProjectsJson(
               page.projects.map((project) => withEffectiveHealth(project, page.attentionOptions))
            );
         })
   );

   server.registerTool(
      'triangle_get_project',
      {
         title: 'Get a Triangle project',
         description:
            'Get a project with its latest update, areas, status counts, every «Te toca» issue, and active issues. Backlog and closed issues are omitted by default (with exact counts shown); pass includeBacklog:true or includeClosed:true when needed.',
         inputSchema: {
            projectSlug: z.string().min(1),
            includeBacklog: z
               .boolean()
               .optional()
               .describe('Include backlog issues without humanAction. Defaults to false.'),
            includeClosed: z
               .boolean()
               .optional()
               .describe('Include completed, canceled, and archived issues. Defaults to false.'),
            format: formatSchema.describe('Response format. Defaults to compact text.'),
         },
         annotations: { readOnlyHint: true },
      },
      ({ projectSlug, includeBacklog, includeClosed, format }) =>
         run(async () => {
            const raw = await convex.query(api.projects.agentView, {
               projectSlug,
               includeBacklog,
               includeClosed,
            });
            if (!raw) throw new Error(`No project matches "${projectSlug}".`);
            const view = {
               projectSlug: raw.projectSlug,
               project: withEffectiveHealth(raw.project, raw.attentionOptions),
               areas: raw.areas,
               counts: raw.counts,
               issues: raw.issues,
               omittedBacklog: raw.omittedBacklog,
               omittedClosed: raw.omittedClosed,
            };
            return format === 'json' ? view : formatProjectViewText(view);
         })
   );

   server.registerTool(
      'triangle_create_project',
      {
         title: 'Create a Triangle project',
         description:
            'Create a project. Use triangle_list_projects first to choose valid status and priority IDs.',
         inputSchema: {
            name: z.string().min(1),
            status: z.string().min(1),
            priority: z.string().optional(),
            attention: z.string().optional(),
            health: healthSchema.optional(),
            key: z.string().optional(),
            subtitle: z.string().optional(),
            description: z.string().optional(),
            source: z.enum(['internal', 'external']).optional(),
            externalUrl: z.string().url().optional(),
            iconType: z.string().optional(),
            iconValue: z.string().optional(),
         },
      },
      (input) =>
         run(async () => {
            const project = await convex.mutation(api.projects.create, input);
            if (!project) throw new Error('Project could not be created.');
            return `${project.slug} (${project.key}): ${project.status} | ${project.health} [id:${project.id}]`;
         })
   );

   server.registerTool(
      'triangle_update_project',
      {
         title: 'Update a Triangle project',
         description:
            'Update any project field. Setting health directly (without a written update) resets its decay clock. Passing null clears description, subtitle, external URL, or target date.',
         inputSchema: {
            projectId: z.string().min(1),
            status: z.string().min(1).optional(),
            priority: z.string().min(1).optional(),
            attention: z.string().min(1).optional(),
            health: healthSchema.optional(),
            name: z.string().min(1).optional(),
            key: z.string().optional(),
            subtitle: z.string().nullable().optional(),
            description: z.string().nullable().optional(),
            source: z.enum(['internal', 'external']).optional(),
            externalUrl: z.string().url().nullable().optional(),
            iconType: z.string().optional(),
            iconValue: z.string().optional(),
            targetDate: z.string().datetime().nullable().optional(),
         },
      },
      ({ projectId, status, priority, attention, health, ...details }) =>
         run(async () => {
            const optionsChanged = [status, priority, attention, health].some(
               (value) => value !== undefined
            );
            const detailsChanged = Object.values(details).some((value) => value !== undefined);

            if (!optionsChanged && !detailsChanged) {
               throw new Error('Provide at least one project field to update.');
            }

            if (detailsChanged) {
               await convex.mutation(api.projects.updateFields, { projectId, ...details });
            }
            if (optionsChanged) {
               await convex.mutation(api.projects.update, {
                  projectId,
                  status,
                  priority,
                  attention,
                  health,
               });
            }

            const page = await convex.query(api.projects.bySlug, { projectSlug: projectId });
            if (!page.project) return null;
            const effective = withEffectiveHealth(page.project, page.attentionOptions);
            return `${effective.slug} (${effective.key}): ${effective.status} | ${effective.health}`;
         })
   );

   server.registerTool(
      'triangle_delete_project',
      {
         title: 'Delete a Triangle project',
         description:
            'Permanently delete a project with its updates and areas. mode "unlink" keeps its issues without a project; "withIssues" deletes them too. Confirm with the user first.',
         inputSchema: {
            projectId: z.string().min(1),
            mode: z.enum(['unlink', 'withIssues']),
         },
         annotations: { destructiveHint: true },
      },
      (input) => run(() => convex.mutation(api.projects.deleteProject, input))
   );

   server.registerTool(
      'triangle_create_project_update',
      {
         title: 'Create a Triangle project update',
         description:
            'Publish a dated project update. It sets the project health (and optionally its attention) and restarts the health decay clock. Write @area-name to mention a project area.',
         inputSchema: {
            projectId: z.string().min(1),
            health: healthSchema,
            attention: z.string().min(1).optional(),
            body: z.string().min(1),
         },
      },
      (input) =>
         run(async () => {
            const areas = await convex.query(api.projects.areas, { projectId: input.projectId });
            const update = await convex.mutation(api.projects.createUpdate, {
               ...input,
               areaMentions: findAreaMentions(input.body, areas),
            });
            return `update ${update.id}: ${update.health}`;
         })
   );

   server.registerTool(
      'triangle_update_project_update',
      {
         title: 'Edit a Triangle project update',
         description:
            'Edit an existing project update; its body is replaced in full. Editing the latest update also updates the project health and attention. Write @area-name to mention a project area.',
         inputSchema: {
            projectId: z.string().min(1).describe('Project the update belongs to.'),
            updateId: z.string().min(1),
            health: healthSchema,
            attention: z.string().min(1).optional(),
            body: z.string().min(1),
         },
      },
      ({ projectId, ...input }) =>
         run(async () => {
            const areas = await convex.query(api.projects.areas, { projectId });
            const update = await convex.mutation(api.projects.updateProjectUpdate, {
               ...input,
               areaMentions: findAreaMentions(input.body, areas),
            });
            return `update ${update.id}: ${update.health}`;
         })
   );

   server.registerTool(
      'triangle_add_issue_blocker',
      {
         title: 'Add issue blocker',
         description: 'Require blockerIssueId to be completed before blockedIssueId can start.',
         inputSchema: { blockedIssueId: z.string(), blockerIssueId: z.string() },
      },
      (input) => run(() => convex.mutation(api.issues.addBlocker, input))
   );
   server.registerTool(
      'triangle_remove_issue_blocker',
      {
         title: 'Remove issue blocker',
         inputSchema: { blockedIssueId: z.string(), blockerIssueId: z.string() },
      },
      (input) => run(() => convex.mutation(api.issues.removeBlocker, input))
   );
   server.registerTool(
      'triangle_create_label',
      { title: 'Create label', inputSchema: { name: z.string().min(1), color: z.string().min(1) } },
      (input) => run(() => convex.mutation(api.labels.create, input))
   );
   server.registerTool(
      'triangle_update_label',
      {
         title: 'Update label',
         inputSchema: {
            labelId: z.string(),
            name: z.string().optional(),
            color: z.string().optional(),
         },
      },
      (input) => run(() => convex.mutation(api.labels.update, input))
   );
   server.registerTool(
      'triangle_delete_label',
      { title: 'Delete label', inputSchema: { labelId: z.string() } },
      (input) => run(() => convex.mutation(api.labels.remove, input))
   );
   server.registerTool(
      'triangle_create_issue_status',
      {
         title: 'Create issue status',
         inputSchema: {
            name: z.string(),
            color: z.string(),
            type: z.enum(['unstarted', 'started', 'completed']),
         },
      },
      (input) => run(() => convex.mutation(api.issueStatuses.create, input))
   );
   server.registerTool(
      'triangle_update_issue_status',
      {
         title: 'Update issue status',
         inputSchema: {
            id: z.string(),
            name: z.string().optional(),
            color: z.string().optional(),
            type: z.enum(['unstarted', 'started', 'completed']).optional(),
         },
      },
      (input) => run(() => convex.mutation(api.issueStatuses.update, input))
   );
   server.registerTool(
      'triangle_delete_issue_status',
      { title: 'Delete issue status', inputSchema: { id: z.string() } },
      (input) => run(() => convex.mutation(api.issueStatuses.remove, input))
   );
   server.registerTool(
      'triangle_create_area',
      {
         title: 'Create project area',
         inputSchema: { projectId: z.string(), name: z.string(), color: z.string() },
      },
      (input) => run(() => convex.mutation(api.projects.createArea, input))
   );
   server.registerTool(
      'triangle_update_area',
      {
         title: 'Update project area',
         inputSchema: { areaId: z.string(), name: z.string(), color: z.string() },
      },
      (input) => run(() => convex.mutation(api.projects.updateArea, input))
   );
   server.registerTool(
      'triangle_delete_area',
      { title: 'Delete project area', inputSchema: { areaId: z.string() } },
      (input) => run(() => convex.mutation(api.projects.deleteArea, input))
   );

   const projectOptionApi = {
      status: {
         list: api.projects.statusList,
         create: api.projects.createStatus,
         update: api.projects.updateStatus,
         remove: api.projects.deleteStatus,
         reorder: api.projects.reorderStatuses,
      },
      priority: {
         list: api.projects.priorityList,
         create: api.projects.createPriority,
         update: api.projects.updatePriority,
         remove: api.projects.deletePriority,
         reorder: api.projects.reorderPriorities,
      },
      attention: {
         list: api.projects.attentionList,
         create: api.projects.createAttention,
         update: api.projects.updateAttention,
         remove: api.projects.deleteAttention,
         reorder: api.projects.reorderAttentions,
      },
   };

   server.registerTool(
      'triangle_save_project_option',
      {
         title: 'Create or edit a project option',
         description:
            'Create (omit id) or edit (pass id) a project status, priority, or attention. Attentions also carry updateCadenceDays, which drives automatic health decay. Omitted fields keep their current value when editing.',
         inputSchema: {
            kind: optionKindSchema,
            id: z.string().min(1).optional(),
            name: z.string().min(1).optional(),
            color: z.string().min(1).optional(),
            updateCadenceDays: cadenceSchema.optional(),
         },
      },
      ({ kind, id, name, color, updateCadenceDays }) =>
         run(async () => {
            if (updateCadenceDays !== undefined && kind !== 'attention') {
               throw new Error('updateCadenceDays only applies to attentions.');
            }
            const cadence = kind === 'attention' ? { updateCadenceDays } : {};
            if (!id) {
               if (!name) throw new Error('name is required to create an option.');
               return convex.mutation(projectOptionApi[kind].create, {
                  name,
                  color: color ?? '#94a3b8',
                  ...cadence,
               });
            }
            const current = (await convex.query(projectOptionApi[kind].list, {})).find(
               (option) => option.id === id
            );
            if (!current) throw new Error(`No ${kind} option with id "${id}".`);
            return convex.mutation(projectOptionApi[kind].update, {
               id,
               name: name ?? current.name,
               color: color ?? current.color,
               ...cadence,
            });
         })
   );

   server.registerTool(
      'triangle_delete_project_option',
      {
         title: 'Delete a project option',
         description:
            'Delete a project status, priority, or attention. Options still used by projects (or issues, for priorities) are refused until reassigned.',
         inputSchema: { kind: optionKindSchema, id: z.string().min(1) },
         annotations: { destructiveHint: true },
      },
      ({ kind, id }) => run(() => convex.mutation(projectOptionApi[kind].remove, { id }))
   );

   server.registerTool(
      'triangle_reorder_project_options',
      {
         title: 'Reorder project options',
         description:
            'Set the order of project statuses, priorities, or attentions in lists (and list groups) or in board columns. Pass every option id in the desired order.',
         inputSchema: {
            kind: optionKindSchema,
            view: z.enum(['list', 'board']),
            ids: z.array(z.string().min(1)).min(1),
         },
      },
      ({ kind, view, ids }) =>
         run(() => convex.mutation(projectOptionApi[kind].reorder, { view, ids }))
   );

   server.registerTool(
      'triangle_reorder_areas',
      {
         title: 'Reorder project areas',
         inputSchema: { projectId: z.string().min(1), areaIds: z.array(z.string().min(1)) },
      },
      (input) => run(() => convex.mutation(api.projects.reorderAreas, input))
   );

   server.registerTool(
      'triangle_reorder_issue_statuses',
      {
         title: 'Reorder issue statuses',
         description: 'Pass every issue status id in the desired order.',
         inputSchema: { ids: z.array(z.string().min(1)).min(1) },
      },
      (input) => run(() => convex.mutation(api.issueStatuses.reorder, input))
   );

   server.registerTool(
      'triangle_delete_issue',
      {
         title: 'Delete a Triangle issue',
         description:
            'Permanently delete an issue with its comments, activity, artifacts, attachments, and relations. Prefer triangle_archive_issue unless the user asks to delete.',
         inputSchema: { issueId: z.string().min(1) },
         annotations: { destructiveHint: true },
      },
      (input) => run(() => convex.mutation(api.issues.remove, input))
   );

   server.registerTool(
      'triangle_list_documents',
      {
         title: 'List or search Triangle documents',
         description:
            'Markdown documents without their body. source "triangle" is written here and editable; "repository" is read from the project\'s GitHub repository and is read-only. With query, searches titles and bodies.',
         inputSchema: {
            query: z.string().min(1).optional(),
            projectId: z.string().min(1).optional(),
            format: formatSchema.describe('Response format. Defaults to compact text.'),
         },
         annotations: { readOnlyHint: true },
      },
      ({ query, projectId, format }) =>
         run(async () => {
            const docs = query
               ? await convex.query(api.documents.search, { query, projectId })
               : await convex.query(api.documents.list, { projectId });
            return format === 'json' ? docs : formatDocumentListText(docs);
         })
   );

   server.registerTool(
      'triangle_get_document',
      {
         title: 'Read a Triangle document',
         description:
            'The Markdown body and linked issues. Pass its updatedAt as expectedUpdatedAt when saving.',
         inputSchema: { documentId: z.string().min(1) },
         annotations: { readOnlyHint: true },
      },
      (input) => run(() => convex.query(api.documents.get, input))
   );

   server.registerTool(
      'triangle_save_document',
      {
         title: 'Create or edit a Triangle document',
         description:
            'Create (omit documentId; title and body are required) or edit a document, for plans, research, and notes that would not fit an issue. The title is shown apart, so leave it out of the body. body replaces the whole text: read the document first and pass its updatedAt as expectedUpdatedAt, so changes made meanwhile are not lost.',
         inputSchema: {
            documentId: z.string().min(1).optional(),
            title: z.string().min(1).optional(),
            body: z.string().optional().describe('Markdown'),
            projectId: z.string().nullable().optional(),
            expectedUpdatedAt: z.number().optional(),
         },
      },
      ({ documentId, title, body, projectId, expectedUpdatedAt }) =>
         run(async () => {
            let savedId = documentId;
            if (!savedId) {
               if (!title || body === undefined) {
                  throw new Error('title and body are required to create a document.');
               }
               savedId = await convex.mutation(api.documents.create, { title, body, projectId });
            } else {
               if (body !== undefined && expectedUpdatedAt === undefined) {
                  throw new Error(
                     'Pass expectedUpdatedAt from triangle_get_document to replace body.'
                  );
               }
               await convex.mutation(api.documents.update, {
                  documentId: savedId,
                  title,
                  body,
                  projectId,
                  expectedUpdatedAt,
               });
            }
            const doc = await convex.query(api.documents.get, { documentId: savedId });
            if (!doc) return `doc ${savedId}`;
            return `doc ${doc.id} (${sanitizeInline(doc.title)}) | updatedAt:${doc.updatedAt}`;
         })
   );

   server.registerTool(
      'triangle_delete_document',
      {
         title: 'Delete a Triangle document',
         description: 'Permanently delete a document written in Triangle.',
         inputSchema: { documentId: z.string().min(1) },
         annotations: { destructiveHint: true },
      },
      (input) => run(() => convex.mutation(api.documents.remove, input))
   );

   server.registerTool(
      'triangle_link_document',
      {
         title: 'Link a document to an issue',
         description:
            'Link a document of either source to an issue, by id or identifier. linked: false removes the link.',
         inputSchema: {
            documentId: z.string().min(1),
            issue: z.string().min(1),
            linked: z.boolean().default(true),
         },
      },
      (input) => run(() => convex.mutation(api.documents.setIssueLink, input))
   );

   server.registerTool(
      'triangle_connect_repository',
      {
         title: 'Connect a project to its GitHub repository',
         description:
            'Read the Markdown files of a repository (owner/name) as documents of the project, now and every hour. Repeating the same repository reads it again. null disconnects and removes those documents and their issue links from Triangle.',
         inputSchema: {
            projectId: z.string().min(1),
            repository: z.string().min(1).nullable(),
         },
      },
      (input) => run(() => convex.mutation(api.repositories.connect, input))
   );

   server.registerTool(
      'triangle_list_experiments',
      {
         title: 'List Triangle experiments',
         annotations: { readOnlyHint: true },
      },
      () => run(() => convex.query(api.experiments.page, {}))
   );

   server.registerTool(
      'triangle_save_experiment',
      {
         title: 'Create or edit an experiment',
         description:
            'Create an experiment (omit experimentId; it starts as idea) or edit its fields. Put the exact text to paste into an agent in prompt (category prompt) and notes or source links in description. Passing null clears description, prompt or project.',
         inputSchema: {
            experimentId: z.string().min(1).optional(),
            title: z.string().min(1).optional(),
            description: z.string().nullable().optional(),
            category: experimentCategorySchema.optional(),
            prompt: z.string().nullable().optional(),
            projectId: z.string().nullable().optional(),
            status: experimentStatusSchema.optional(),
         },
      },
      ({ experimentId, title, description, category, prompt, projectId, status }) =>
         run(async () => {
            const project =
               projectId === undefined ? {} : { projectId: projectId as Id<'projects'> | null };
            let id = experimentId as Id<'experiments'> | undefined;
            let experiment;
            if (!id) {
               if (!title) throw new Error('title is required to create an experiment.');
               experiment = await convex.mutation(api.experiments.create, {
                  title,
                  description,
                  category,
                  prompt,
                  ...project,
               });
               id = experiment.id;
            } else if (
               title !== undefined ||
               description !== undefined ||
               category !== undefined ||
               prompt !== undefined ||
               projectId !== undefined
            ) {
               experiment = await convex.mutation(api.experiments.update, {
                  experimentId: id,
                  title,
                  description,
                  category,
                  prompt,
                  ...project,
               });
            }
            if (status) {
               experiment = await convex.mutation(api.experiments.setStatus, {
                  experimentId: id,
                  status,
               });
            }
            if (!experiment) throw new Error('Provide at least one experiment field to update.');
            return `experiment ${experiment.id}: ${experiment.status} — ${sanitizeInline(experiment.title)}`;
         })
   );

   server.registerTool(
      'triangle_promote_experiment',
      {
         title: 'Promote an experiment to an issue',
         description:
            'Create a backlog issue from an experiment and mark the experiment completed. Promoting twice returns the existing link.',
         inputSchema: {
            experimentId: z.string().min(1),
            title: z.string().min(1),
            description: z.string().nullable(),
            projectId: z.string().nullable(),
         },
      },
      ({ experimentId, projectId, ...input }) =>
         run(async () => {
            const promoted = await convex.mutation(api.experiments.promoteToIssue, {
               ...input,
               experimentId: experimentId as Id<'experiments'>,
               projectId: projectId as Id<'projects'> | null,
            });
            return `experiment ${promoted.id}: ${promoted.status}${promoted.issueIdentifier ? ` -> ${promoted.issueIdentifier}` : ''}`;
         })
   );

   server.registerTool(
      'triangle_delete_experiment',
      {
         title: 'Delete an experiment permanently',
         annotations: { destructiveHint: true },
         inputSchema: { experimentId: z.string().min(1) },
      },
      ({ experimentId }) =>
         run(() =>
            convex.mutation(api.experiments.remove, {
               experimentId: experimentId as Id<'experiments'>,
            })
         )
   );

   server.registerTool(
      'triangle_list_issue_automations',
      {
         title: 'List issue automations',
         description: 'Rules that run when an issue moves between statuses.',
         annotations: { readOnlyHint: true },
      },
      () => run(() => convex.query(api.issueAutomations.list, {}))
   );

   server.registerTool(
      'triangle_save_issue_automation',
      {
         title: 'Create or edit an issue automation',
         description:
            'Create (omit automationId) or replace an automation: when an issue moves to toStatus (optionally only from fromStatus), run its actions. The only action today is removing a label.',
         inputSchema: {
            automationId: z.string().min(1).optional(),
            name: z.string().min(1),
            enabled: z.boolean(),
            fromStatus: z.string().min(1).optional(),
            toStatus: z.string().min(1),
            removeLabelIds: z.array(z.string().min(1)),
         },
      },
      ({ automationId, removeLabelIds, ...input }) =>
         run(async () => {
            const actions = removeLabelIds.map((labelId) => ({
               type: 'removeLabel' as const,
               labelId: labelId as Id<'labels'>,
            }));
            const saved = automationId
               ? await convex.mutation(api.issueAutomations.update, {
                    ...input,
                    automationId: automationId as Id<'issueAutomations'>,
                    actions,
                 })
               : await convex.mutation(api.issueAutomations.create, { ...input, actions });
            return `automation ${saved.id}: ${sanitizeInline(saved.name)} (${saved.enabled ? 'on' : 'off'})`;
         })
   );

   server.registerTool(
      'triangle_set_issue_automation_enabled',
      {
         title: 'Enable or disable an issue automation',
         inputSchema: { automationId: z.string().min(1), enabled: z.boolean() },
      },
      ({ automationId, enabled }) =>
         run(() =>
            convex.mutation(api.issueAutomations.setEnabled, {
               automationId: automationId as Id<'issueAutomations'>,
               enabled,
            })
         )
   );

   server.registerTool(
      'triangle_delete_issue_automation',
      {
         title: 'Delete an issue automation',
         inputSchema: { automationId: z.string().min(1) },
         annotations: { destructiveHint: true },
      },
      ({ automationId }) =>
         run(() =>
            convex.mutation(api.issueAutomations.remove, {
               automationId: automationId as Id<'issueAutomations'>,
            })
         )
   );

   server.registerTool(
      'triangle_get_preferences',
      {
         title: 'Get Triangle view preferences',
         description:
            "Return the user's display and filter settings for issues and projects, pinned projects, and sidebar layout.",
         annotations: { readOnlyHint: true },
      },
      () => run(() => convex.query(api.viewer.preferences, {}))
   );

   server.registerTool(
      'triangle_update_preferences',
      {
         title: 'Configure Triangle views',
         description:
            "Change how the user's views look: issue and project display (view type, grouping, ordering, visible properties, empty groups), their filters, pinned projects, and the sidebar. Only the fields passed change; arrays replace the stored list. The UI updates live.",
         inputSchema: {
            issueView: issueViewPatchSchema.optional(),
            issueFilters: issueFiltersPatchSchema.optional(),
            projectView: projectViewPatchSchema.optional(),
            projectFilters: projectFiltersPatchSchema.optional(),
            pinnedProjectIds: z.array(z.string()).optional(),
            sidebar: sidebarPatchSchema.optional(),
            sidebarOpen: z.boolean().optional(),
         },
      },
      ({ pinnedProjectIds, sidebar, ...input }) =>
         run(() =>
            convex.mutation(api.viewer.updatePreferences, {
               ...input,
               ...(pinnedProjectIds
                  ? { pinnedProjectIds: pinnedProjectIds as Id<'projects'>[] }
                  : {}),
               ...(sidebar
                  ? {
                       sidebar: {
                          ...sidebar,
                          projectOrder: sidebar.projectOrder as Id<'projects'>[] | undefined,
                       },
                    }
                  : {}),
            })
         )
   );

   server.registerTool(
      'triangle_update_profile',
      {
         title: 'Update the Triangle profile',
         inputSchema: {
            name: z.string().min(1).optional(),
            avatarUrl: z.string().url().optional(),
            email: z.string().email().optional(),
            status: z.enum(['online', 'offline', 'away']).optional(),
         },
      },
      (input) => run(() => convex.mutation(api.viewer.updateProfile, input))
   );

   return server;
}

if (process.argv[1]?.endsWith('/mcp/server.ts')) {
   const server = createTriangleMcpServer();
   await server.connect(new StdioServerTransport());
}
