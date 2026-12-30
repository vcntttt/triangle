import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ConvexHttpClient } from 'convex/browser';
import { z } from 'zod';

import { api } from '../convex/_generated/api';
import type { Id } from '../convex/_generated/dataModel';
import { findSameSubject, reviewDocumentBody } from '../lib/document-review';
import { normalizeInlineToken } from '../lib/issue-inline-tokens';
import { isResolvedIssueStatus } from '../lib/issue-status';
import { getEffectiveProjectHealth, type ProjectHealthId } from '../lib/project-health';
import {
   buildIssueListContent,
   formatDocumentListText,
   formatExecutionPathText,
   formatHistoryText,
   formatIssueDetailText,
   formatOneLineIssueConfirmation,
   formatProjectViewText,
   formatVersionDiff,
   formatWorkspaceText,
   sanitizeInline,
   shouldDefaultExcludeClosed,
   toCompactListProjectsJson,
} from './compact-format';
import { createCompactToolRegistrar, isoDateSchema } from './schema-compact';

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
   .describe('«Te toca»: imperative Spanish action only the human can take.');
const healthSchema = z.enum(['no-update', 'off-track', 'on-track', 'at-risk']);
const formatSchema = z.enum(['text', 'json']).optional();
const optionKindSchema = z.enum(['status', 'priority', 'attention']);
const cadenceSchema = z
   .number()
   .int()
   .min(1)
   .max(365)
   .nullable()
   .describe('Attention only: days between updates before health decays; null disables.');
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
            'Report outcomes with triangle_report. Start issue work with triangle_get_execution_path (returns prerequisites, stages, and full description/comments/artifacts/documents/humanAction for objectives and ready prerequisites, so no follow-up get_issue is needed). Issue, project, area, and document tools accept identifiers (PON-159), project slugs/keys (ponderapp, PON), and area names directly. Comment on documents with triangle_comment_document. Writes are signed: your harness adds `source`; leave it out unless a call asks for it.',
      }
   );
   const { registerTool, registerAuthoredTool, install } = createCompactToolRegistrar(server);

   registerAuthoredTool(
      'triangle_report',
      {
         description:
            'Record work outcome in one call on an issue (PON-159) or project (slug/key/name): saves summary, updates status/resolution or weekly update, returns one line.',
         inputSchema: {
            target: z.string().min(1).describe('Issue identifier (PON-159) or project slug/name.'),
            summary: z.string().min(1).max(600).describe('1-2 Spanish sentences on what changed.'),
            status: z
               .string()
               .optional()
               .describe('in-progress, technical-review, paused, or completed.'),
            humanAction: humanActionSchema
               .nullable()
               .optional()
               .describe('Issues only; null clears it (required before completed).'),
            links: z.array(z.string().url()).max(5).optional(),
            health: healthSchema.optional().describe('Projects only.'),
         },
         annotations: { idempotentHint: true },
      },
      (input) => run(() => convex.mutation(api.reports.create, input))
   );

   registerTool(
      'triangle_workspace',
      {
         description:
            'Return statuses, priorities, attentions, labels, areas, and projects with effective health in one compact read. format:"json" adds label, area, and update IDs.',
         inputSchema: {
            format: formatSchema,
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

   registerTool(
      'triangle_get_execution_path',
      {
         description:
            'Start issue work here: returns prerequisites, blockers, parallel stages, and objective description, comments, artifacts, documents, and «Te toca» (no follow-up get_issue needed).',
         inputSchema: {
            objectiveIdentifiers: z.array(z.string().min(1)).min(1),
            includeCompleted: z.boolean().optional(),
            format: formatSchema,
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

   registerTool(
      'triangle_list_issues',
      {
         description:
            'Search issues by project (slug/key/id), query, labels, statuses, readyOnly, awaitingHuman, or ISO dates. Excludes closed (with count) unless query/statuses/updated*/excludeClosed:false is set.',
         inputSchema: {
            projectId: z.string().optional().describe('Slug, key, name, or ID.'),
            project: z.string().optional().describe('Alias for projectId.'),
            query: z
               .string()
               .optional()
               .describe('Identifier or title substring (includes closed).'),
            labelIds: z.array(z.string()).optional(),
            statuses: z.array(z.string()).optional(),
            excludeClosed: z.boolean().optional(),
            readyOnly: z.boolean().optional().describe('Open, unblocked, not waiting on human.'),
            createdBefore: isoDateSchema.optional(),
            createdAfter: isoDateSchema.optional(),
            updatedBefore: isoDateSchema.optional(),
            updatedAfter: isoDateSchema.optional(),
            awaitingHuman: z.boolean().optional(),
            limit: z.number().int().min(1).max(500).optional(),
            format: formatSchema.describe('json (default) or text.'),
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

   registerTool(
      'triangle_get_issue',
      {
         description:
            'Get full detail of one issue by identifier (e.g. PON-167). Omits audit activity unless includeActivity:true.',
         inputSchema: {
            identifier: z.string().min(1),
            includeActivity: z.boolean().optional(),
            format: formatSchema,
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

   registerAuthoredTool(
      'triangle_create_issue',
      {
         description:
            'Create an issue assigned to me. Prefer projectName/labelNames; returns one line.',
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
            dueDate: isoDateSchema.optional(),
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

   registerAuthoredTool(
      'triangle_update_issue',
      {
         description:
            'Update an issue by identifier (PON-159) or ID; omit unchanged fields, pass null to clear.',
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
            dueDate: isoDateSchema.nullable().optional(),
            parentIssueId: z.string().nullable().optional(),
            humanAction: humanActionSchema.nullable().optional(),
         },
      },
      (input) => runIssueMutation(() => convex.mutation(api.issues.update, input))
   );

   registerAuthoredTool(
      'triangle_set_issue_status',
      {
         description:
            'Change issue status by identifier (PON-159) or ID, with optional child cascade or parent advance.',
         inputSchema: {
            issueId: z.string().min(1),
            status: z.string().min(1),
            cascadeChildren: z.boolean().optional(),
            advanceParent: z.boolean().optional(),
         },
      },
      (input) => runIssueMutation(() => convex.mutation(api.issues.setStatus, input))
   );

   registerAuthoredTool(
      'triangle_archive_issue',
      {
         description: 'Archive an issue by identifier or ID (reversible via set_issue_status).',
         inputSchema: { issueId: z.string().min(1) },
         annotations: { destructiveHint: true },
      },
      (input) => runIssueMutation(() => convex.mutation(api.issues.archive, input))
   );

   registerAuthoredTool(
      'triangle_close_issue',
      {
         description: 'Complete an issue by identifier or ID and persist its resolution.',
         inputSchema: { issueId: z.string().min(1), resolution: z.string().min(1) },
      },
      (input) => runIssueMutation(() => convex.mutation(api.issues.close, input))
   );

   registerAuthoredTool(
      'triangle_assign_issue',
      {
         description: 'Assign an issue by identifier or ID (null unassigns).',
         inputSchema: { issueId: z.string().min(1), assigneeId: z.string().nullable() },
      },
      (input) => runIssueMutation(() => convex.mutation(api.issues.assign, input))
   );

   registerAuthoredTool(
      'triangle_claim_issue',
      {
         description: 'Assign an issue (by identifier or ID) to me.',
         inputSchema: { issueId: z.string().min(1) },
      },
      (input) => runIssueMutation(() => convex.mutation(api.issues.claim, input))
   );

   registerAuthoredTool(
      'triangle_add_issue_comment',
      {
         description:
            'Add a comment or triage-note to an issue by identifier (PON-159) or ID. Returns comment ID.',
         inputSchema: {
            issueId: z.string().min(1),
            body: z.string().min(1),
            kind: z.enum(['comment', 'triage-note']).optional(),
            replyTo: z.string().optional().describe('Comment ID to answer.'),
         },
      },
      (input) => run(() => convex.mutation(api.issues.addComment, input))
   );

   registerTool(
      'triangle_activity_after_triage',
      {
         description: 'Report issue changes, comments, and artifacts after a triage note.',
         inputSchema: {
            issueId: z.string().min(1),
            triageNoteId: z.string().min(1),
         },
         annotations: { readOnlyHint: true },
      },
      (input) => run(() => convex.query(api.issues.activityAfterTriage, input))
   );

   registerAuthoredTool(
      'triangle_attach_issue_artifact',
      {
         description: 'Attach an HTTP(S) artifact to an issue by identifier or ID.',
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

   registerTool(
      'triangle_list_projects',
      {
         description: 'List projects with latest update and effective health.',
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

   registerTool(
      'triangle_get_project',
      {
         description:
            'Get a project with update, areas, counts, all «Te toca», and active issues (omitted backlog/closed counts shown; pass includeBacklog/includeClosed to expand).',
         inputSchema: {
            projectSlug: z.string().min(1),
            includeBacklog: z.boolean().optional(),
            includeClosed: z.boolean().optional(),
            format: formatSchema,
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

   registerTool(
      'triangle_create_project',
      {
         description: 'Create a project; returns one line with slug, key, status, health, and ID.',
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

   registerTool(
      'triangle_update_project',
      {
         description: 'Update project fields; setting health resets decay; null clears optionals.',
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
            targetDate: isoDateSchema.nullable().optional(),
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

   registerTool(
      'triangle_delete_project',
      {
         description:
            'Permanently delete a project (mode "unlink" keeps issues, "withIssues" deletes them). Confirm first.',
         inputSchema: {
            projectId: z.string().min(1),
            mode: z.enum(['unlink', 'withIssues']),
         },
         annotations: { destructiveHint: true },
      },
      (input) => run(() => convex.mutation(api.projects.deleteProject, input))
   );

   registerTool(
      'triangle_create_project_update',
      {
         description:
            'Publish a project update; resets health decay. Use @area-name to mention areas.',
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

   registerTool(
      'triangle_update_project_update',
      {
         description: 'Replace an existing project update body, health, and optional attention.',
         inputSchema: {
            projectId: z.string().min(1),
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

   registerAuthoredTool(
      'triangle_add_issue_blocker',
      {
         description:
            'Require blockerIssueId to finish before blockedIssueId (identifiers or IDs).',
         inputSchema: { blockedIssueId: z.string(), blockerIssueId: z.string() },
      },
      (input) => run(() => convex.mutation(api.issues.addBlocker, input))
   );
   registerAuthoredTool(
      'triangle_remove_issue_blocker',
      {
         description: 'Remove a blocking relation between two issues (identifiers or IDs).',
         inputSchema: { blockedIssueId: z.string(), blockerIssueId: z.string() },
      },
      (input) => run(() => convex.mutation(api.issues.removeBlocker, input))
   );
   registerTool(
      'triangle_create_label',
      {
         description: 'Create a label.',
         inputSchema: { name: z.string().min(1), color: z.string().min(1) },
      },
      (input) => run(() => convex.mutation(api.labels.create, input))
   );
   registerTool(
      'triangle_update_label',
      {
         description: 'Update a label.',
         inputSchema: {
            labelId: z.string(),
            name: z.string().optional(),
            color: z.string().optional(),
         },
      },
      (input) => run(() => convex.mutation(api.labels.update, input))
   );
   registerTool(
      'triangle_delete_label',
      { description: 'Delete a label.', inputSchema: { labelId: z.string() } },
      (input) => run(() => convex.mutation(api.labels.remove, input))
   );
   registerTool(
      'triangle_create_issue_status',
      {
         description: 'Create an issue status.',
         inputSchema: {
            name: z.string(),
            color: z.string(),
            type: z.enum(['unstarted', 'started', 'completed']),
         },
      },
      (input) => run(() => convex.mutation(api.issueStatuses.create, input))
   );
   registerTool(
      'triangle_update_issue_status',
      {
         description: 'Update an issue status.',
         inputSchema: {
            id: z.string(),
            name: z.string().optional(),
            color: z.string().optional(),
            type: z.enum(['unstarted', 'started', 'completed']).optional(),
         },
      },
      (input) => run(() => convex.mutation(api.issueStatuses.update, input))
   );
   registerTool(
      'triangle_delete_issue_status',
      { description: 'Delete an issue status.', inputSchema: { id: z.string() } },
      (input) => run(() => convex.mutation(api.issueStatuses.remove, input))
   );
   registerTool(
      'triangle_create_area',
      {
         description: 'Create a project area.',
         inputSchema: { projectId: z.string(), name: z.string(), color: z.string() },
      },
      (input) => run(() => convex.mutation(api.projects.createArea, input))
   );
   registerTool(
      'triangle_update_area',
      {
         description: 'Update a project area.',
         inputSchema: { areaId: z.string(), name: z.string(), color: z.string() },
      },
      (input) => run(() => convex.mutation(api.projects.updateArea, input))
   );
   registerTool(
      'triangle_delete_area',
      { description: 'Delete a project area.', inputSchema: { areaId: z.string() } },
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

   registerTool(
      'triangle_save_project_option',
      {
         description:
            'Create (omit id) or edit (pass id) a project status, priority, or attention.',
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

   registerTool(
      'triangle_delete_project_option',
      {
         description: 'Delete an unused project status, priority, or attention.',
         inputSchema: { kind: optionKindSchema, id: z.string().min(1) },
         annotations: { destructiveHint: true },
      },
      ({ kind, id }) => run(() => convex.mutation(projectOptionApi[kind].remove, { id }))
   );

   registerTool(
      'triangle_reorder_project_options',
      {
         description: 'Reorder project statuses, priorities, or attentions in list or board view.',
         inputSchema: {
            kind: optionKindSchema,
            view: z.enum(['list', 'board']),
            ids: z.array(z.string().min(1)).min(1),
         },
      },
      ({ kind, view, ids }) =>
         run(() => convex.mutation(projectOptionApi[kind].reorder, { view, ids }))
   );

   registerTool(
      'triangle_reorder_areas',
      {
         description: 'Reorder project areas.',
         inputSchema: { projectId: z.string().min(1), areaIds: z.array(z.string().min(1)) },
      },
      (input) => run(() => convex.mutation(api.projects.reorderAreas, input))
   );

   registerTool(
      'triangle_reorder_issue_statuses',
      {
         description: 'Reorder issue statuses by passing all status IDs.',
         inputSchema: { ids: z.array(z.string().min(1)).min(1) },
      },
      (input) => run(() => convex.mutation(api.issueStatuses.reorder, input))
   );

   registerTool(
      'triangle_delete_issue',
      {
         description: 'Permanently delete an issue by identifier or ID; prefer archive_issue.',
         inputSchema: { issueId: z.string().min(1) },
         annotations: { destructiveHint: true },
      },
      (input) => run(() => convex.mutation(api.issues.remove, input))
   );

   registerTool(
      'triangle_list_documents',
      {
         description:
            'List or search Markdown documents without bodies (triangle=editable, repository=read-only).',
         inputSchema: {
            query: z.string().min(1).optional(),
            projectId: z.string().min(1).optional(),
            format: formatSchema,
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

   registerTool(
      'triangle_get_document',
      {
         description:
            'Read a document body, comments and issues; pass updatedAt as expectedUpdatedAt when saving.',
         inputSchema: {
            documentId: z.string().min(1),
            chart: z.string().optional().describe('From chart:name; returns its HTML and data.'),
         },
         annotations: { readOnlyHint: true },
      },
      ({ documentId, chart }) =>
         run(async () => {
            if (!chart) return convex.query(api.documents.get, { documentId });
            const html = await convex.query(api.documents.chart, { documentId, name: chart });
            if (html === null) throw new Error(`Chart "${chart}" not found in this document.`);
            return html;
         })
   );

   registerAuthoredTool(
      'triangle_save_document',
      {
         description:
            'Create (omit documentId) or edit; body replaces all and needs expectedUpdatedAt. An article, not a chat reply; a new round edits the same document.',
         inputSchema: {
            documentId: z.string().min(1).optional(),
            title: z
               .string()
               .min(1)
               .optional()
               .describe('Subject only; author and date are recorded.'),
            body: z
               .string()
               .optional()
               .describe('Markdown; no title or date. Embed any screenshots.'),
            charts: z
               .array(z.object({ name: z.string(), html: z.string() }))
               .optional()
               .describe(
                  'HTML with theme CSS variables, no network; shown at ![what it shows](chart:name). Include those from the chat.'
               ),
            projectId: z.string().nullable().optional(),
            expectedUpdatedAt: z.number().optional(),
         },
      },
      ({ documentId, title, body, charts, projectId, expectedUpdatedAt, source }) =>
         run(async () => {
            let savedId = documentId;
            const existing =
               !documentId && projectId
                  ? await convex.query(api.documents.list, { projectId })
                  : [];
            if (!savedId) {
               if (!title || body === undefined) {
                  throw new Error('title and body are required to create a document.');
               }
               savedId = await convex.mutation(api.documents.create, {
                  title,
                  body,
                  charts,
                  projectId,
                  source,
               });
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
                  charts,
                  projectId,
                  expectedUpdatedAt,
                  source,
               });
            }
            const doc = await convex.query(api.documents.get, { documentId: savedId });
            if (!doc) return `doc ${savedId}`;
            const written = existing.filter((item) => item.source === 'triangle');
            const notes = [
               ...(body === undefined ? [] : reviewDocumentBody(doc.body)),
               ...findSameSubject(doc.title, doc.project?.name ?? '', written).map(
                  (item) =>
                     `Similar document: ${item.id} (${sanitizeInline(item.title)}). If yours is a new round of it, move the text there and delete the one you just created.`
               ),
            ];
            return [
               `doc ${doc.id} (${sanitizeInline(doc.title)}) | updatedAt:${doc.updatedAt}`,
               ...notes.map((note) => `Review: ${note}`),
            ].join('\n');
         })
   );

   registerAuthoredTool(
      'triangle_comment_document',
      {
         description:
            'Give your opinion on a document, or answer a comment, without editing it. Markdown.',
         inputSchema: {
            documentId: z.string().min(1),
            body: z.string().min(1),
            replyTo: z.string().optional().describe('Comment ID to answer.'),
         },
      },
      (input) => run(() => convex.mutation(api.comments.addToDocument, input))
   );

   registerAuthoredTool(
      'triangle_resolve_comment',
      {
         description:
            'Resolve (or reopen with resolved:false) the thread of a document or issue comment.',
         inputSchema: { commentId: z.string().min(1), resolved: z.boolean().default(true) },
      },
      (input) =>
         run(async () => {
            await convex.mutation(api.comments.setResolved, input);
            return `comment ${input.commentId}: ${input.resolved ? 'resolved' : 'reopened'}`;
         })
   );

   registerTool(
      'triangle_get_history',
      {
         description:
            'Who edited a document or issue description, and when. With version: what it changed, or its full text.',
         inputSchema: {
            target: z.string().min(1).describe('Document ID or issue identifier.'),
            version: z.number().int().min(1).optional(),
            format: z.enum(['diff', 'text']).optional(),
         },
         annotations: { readOnlyHint: true },
      },
      ({ target, version, format }) =>
         run(async () => {
            if (version === undefined) {
               return formatHistoryText(await convex.query(api.textVersions.list, { target }));
            }
            const found = await convex.query(api.textVersions.get, { target, number: version });
            if (!found) throw new Error(`Version ${version} not found.`);
            return format === 'text' ? found.body : formatVersionDiff(found);
         })
   );

   registerTool(
      'triangle_delete_document',
      {
         description: 'Permanently delete a Triangle document.',
         inputSchema: { documentId: z.string().min(1) },
         annotations: { destructiveHint: true },
      },
      (input) => run(() => convex.mutation(api.documents.remove, input))
   );

   registerTool(
      'triangle_link_document',
      {
         description: 'Link or unlink (linked:false) a document to an issue (id or identifier).',
         inputSchema: {
            documentId: z.string().min(1),
            issue: z.string().min(1),
            linked: z.boolean().default(true),
         },
      },
      (input) => run(() => convex.mutation(api.documents.setIssueLink, input))
   );

   registerTool(
      'triangle_connect_repository',
      {
         description: 'Sync Markdown docs from a GitHub repo (owner/name) or null to disconnect.',
         inputSchema: {
            projectId: z.string().min(1),
            repository: z.string().min(1).nullable(),
         },
      },
      (input) => run(() => convex.mutation(api.repositories.connect, input))
   );

   registerTool(
      'triangle_list_experiments',
      {
         description: 'List Triangle experiments.',
         annotations: { readOnlyHint: true },
      },
      () => run(() => convex.query(api.experiments.page, {}))
   );

   registerTool(
      'triangle_save_experiment',
      {
         description:
            'Create (omit experimentId) or edit an experiment; put agent text in prompt (category prompt), notes in description; null clears.',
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

   registerAuthoredTool(
      'triangle_promote_experiment',
      {
         description: 'Create a backlog issue from an experiment and mark it completed.',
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

   registerTool(
      'triangle_delete_experiment',
      {
         description: 'Permanently delete an experiment.',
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

   registerTool(
      'triangle_list_issue_automations',
      {
         description: 'List status-transition issue automations.',
         annotations: { readOnlyHint: true },
      },
      () => run(() => convex.query(api.issueAutomations.list, {}))
   );

   registerTool(
      'triangle_save_issue_automation',
      {
         description: 'Create (omit automationId) or replace a status-transition label automation.',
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

   registerTool(
      'triangle_set_issue_automation_enabled',
      {
         description: 'Enable or disable an issue automation.',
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

   registerTool(
      'triangle_delete_issue_automation',
      {
         description: 'Delete an issue automation.',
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

   registerTool(
      'triangle_get_preferences',
      {
         description: 'Return view display, filter, pinned projects, and sidebar preferences.',
         annotations: { readOnlyHint: true },
      },
      () => run(() => convex.query(api.viewer.preferences, {}))
   );

   registerTool(
      'triangle_update_preferences',
      {
         description: 'Update live view display, filters, pinned projects, or sidebar layout.',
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

   registerTool(
      'triangle_update_profile',
      {
         description: 'Update the Triangle profile.',
         inputSchema: {
            name: z.string().min(1).optional(),
            avatarUrl: z.string().url().optional(),
            email: z.string().email().optional(),
            status: z.enum(['online', 'offline', 'away']).optional(),
         },
      },
      (input) => run(() => convex.mutation(api.viewer.updateProfile, input))
   );

   install();
   return server;
}

if (process.argv[1]?.endsWith('/mcp/server.ts')) {
   const server = createTriangleMcpServer();
   await server.connect(new StdioServerTransport());
}
