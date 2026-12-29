import { v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { mutation, query, type MutationCtx, type QueryCtx } from './_generated/server';
import { createExecutionPath, type ExecutionPathIssue } from '../mcp/execution-path';
import { listIssueDocuments } from './documentRecords';
import { applyIssueStatusAutomations } from './issueAutomations';
import { listIssueStatusOptions } from './issueStatusOptions';
import { defaultIssueStatuses } from './issueStatuses';
import { listOptions } from './projects';

const nowIso = (value: number) => new Date(value).toISOString();
const toNullable = <T>(value: T | undefined): T | null => value ?? null;
const defaultIssueEnvironment = 'development' as const;

const priorityRank: Record<string, number> = {
   'urgent': 0,
   'high': 1,
   'medium': 2,
   'low': 3,
   'no-priority': 4,
};

// Accepts either an internal Convex ID or a human-readable identifier like PON-159.
async function resolveIssueDoc(ctx: QueryCtx | MutationCtx, raw: string) {
   const trimmed = raw.trim();
   if (!trimmed) return null;
   const normalized = ctx.db.normalizeId ? ctx.db.normalizeId('issues', trimmed) : null;
   if (normalized) {
      const byId = await ctx.db.get(normalized);
      if (byId) return byId;
   }
   const byIdent = await ctx.db
      .query('issues')
      .withIndex('by_identifier', (q) => q.eq('identifier', trimmed.toUpperCase()))
      .unique();
   if (byIdent) return byIdent;
   // Fallback for in-memory test fixtures without normalizeId.
   if (!ctx.db.normalizeId) {
      return ctx.db.get(trimmed as Id<'issues'>);
   }
   return null;
}

async function resolveProjectRef(ctx: QueryCtx | MutationCtx, ref: string | undefined) {
   if (!ref?.trim()) return null;
   const trimmed = ref.trim();
   const normalized = ctx.db.normalizeId ? ctx.db.normalizeId('projects', trimmed) : null;
   if (normalized) {
      const byId = await ctx.db.get(normalized);
      if (byId) return byId;
   }
   const lower = trimmed.toLowerCase();
   const bySlug = await ctx.db
      .query('projects')
      .withIndex('by_slug', (q) => q.eq('slug', lower))
      .unique();
   if (bySlug) return bySlug;
   const byKey = await ctx.db
      .query('projects')
      .withIndex('by_key', (q) => q.eq('key', trimmed.toUpperCase()))
      .unique();
   if (byKey) return byKey;
   const all = await ctx.db.query('projects').collect();
   return (
      all.find(
         (project) =>
            project._id === trimmed ||
            project.slug.toLowerCase() === lower ||
            project.key.toLowerCase() === lower ||
            project.name.toLowerCase() === lower
      ) ?? null
   );
}
async function getStatusOption(ctx: MutationCtx, status: string) {
   const stored = await ctx.db
      .query('issueStatuses')
      .withIndex('by_option_id', (q) => q.eq('id', status))
      .unique();
   if (stored) return stored.deletedAt === undefined ? stored : null;
   return defaultIssueStatuses.find((item) => item.id === status) ?? null;
}

async function unknownStatusError(ctx: MutationCtx, status: string) {
   const valid = (await listIssueStatusOptions(ctx)).map((option) => option.id).join(', ');
   return new Error(`Unknown issue status: ${status}. Valid statuses: ${valid}.`);
}

async function getStatusType(ctx: MutationCtx, statusId: string): Promise<string | null> {
   return (await getStatusOption(ctx, statusId))?.type ?? null;
}

function activityValue(value: string | null | undefined) {
   if (!value) return 'Ninguno';
   return value.replaceAll('-', ' ').replace(/\b\w/g, (character) => character.toUpperCase());
}

export async function recordIssueActivity(
   ctx: MutationCtx,
   input: {
      issueId: Id<'issues'>;
      type: string;
      message: string;
      fromValue?: string | null;
      toValue?: string | null;
      actorId?: string;
      createdAt: number;
   }
) {
   await ctx.db.insert('issueActivity', {
      issueId: input.issueId,
      actorId: input.actorId ?? 'me',
      type: input.type,
      message: input.message,
      fromValue: input.fromValue ?? undefined,
      toValue: input.toValue ?? undefined,
      createdAt: input.createdAt,
   });
}

function serializeProject(project: Doc<'projects'>, includeDetails = true) {
   return {
      id: project._id,
      name: project.name,
      slug: project.slug,
      key: project.key,
      iconType: project.iconType,
      iconValue: project.iconValue,
      status: project.status,
      subtitle: includeDetails ? toNullable(project.subtitle) : null,
      description: includeDetails ? toNullable(project.description) : null,
      createdAt: nowIso(project.createdAt),
      updatedAt: nowIso(project.updatedAt),
   };
}

function serializeProjectArea(area: Doc<'projectAreas'>) {
   return {
      id: area._id,
      projectId: area.projectId,
      name: area.name,
      color: area.color,
      position: area.position,
   };
}

async function findProjectByName(ctx: QueryCtx | MutationCtx, name: string | null | undefined) {
   if (!name) return null;
   const projects = await ctx.db.query('projects').collect();
   return projects.find((project) => project.name === name) ?? null;
}

async function findProjectById(ctx: QueryCtx | MutationCtx, id: string | null | undefined) {
   if (!id) return null;
   return ctx.db.get(id as Id<'projects'>);
}

async function findLabelsByNames(ctx: QueryCtx | MutationCtx, names: string[]) {
   if (names.length === 0) return [];
   const wanted = new Set(names);
   const labels = await ctx.db.query('labels').collect();
   return labels.filter((label) => wanted.has(label.name));
}

async function findLabelsByIds(ctx: QueryCtx | MutationCtx, ids: string[]) {
   if (ids.length === 0) return [];
   const labels = await Promise.all(ids.map((id) => ctx.db.get(id as Id<'labels'>)));
   return labels.filter((label) => label !== null);
}

async function findProjectAreaById(
   ctx: QueryCtx | MutationCtx,
   id: string | null | undefined,
   projectId: Id<'projects'> | undefined
) {
   if (!id || !projectId) return null;
   const area = await ctx.db.get(id as Id<'projectAreas'>);
   if (!area) return null;
   if (area.projectId !== projectId) {
      throw new Error('Area does not belong to the selected project.');
   }
   return area;
}

interface ListIssuesOptions {
   includeDescription?: boolean;
   includeProjectDescription?: boolean;
}

async function listIssues(
   ctx: QueryCtx | MutationCtx,
   projectId?: Id<'projects'>,
   options: ListIssuesOptions = {}
) {
   const { includeDescription = true, includeProjectDescription = true } = options;
   const [issues, projects, labels, areas, relations] = await Promise.all([
      projectId
         ? ctx.db
              .query('issues')
              .withIndex('by_project', (q) => q.eq('projectId', projectId))
              .collect()
         : ctx.db.query('issues').withIndex('by_rank').collect(),
      projectId
         ? ctx.db.get(projectId).then((project) => (project ? [project] : []))
         : ctx.db.query('projects').collect(),
      ctx.db.query('labels').collect(),
      projectId
         ? ctx.db
              .query('projectAreas')
              .withIndex('by_project', (q) => q.eq('projectId', projectId))
              .collect()
         : ctx.db.query('projectAreas').collect(),
      ctx.db.query('issueRelations').collect(),
   ]);

   const projectLookup = new Map(projects.map((project) => [project._id, project]));
   const labelLookup = new Map(labels.map((label) => [label._id, label]));
   const areaLookup = new Map(areas.map((area) => [area._id, area]));
   const relationIssueLookup = new Map<Id<'issues'>, Doc<'issues'>>(
      issues.map((issue) => [issue._id, issue] as const)
   );
   const issuesMap = new Map<
      Id<'issues'>,
      ReturnType<typeof serializeIssueBase> & {
         parentIssue: { id: string; identifier: string; title: string } | null;
         subissues: Array<{
            id: string;
            identifier: string;
            title: string;
            status: string;
            priority: string;
            assigneeId: string | null;
            rank: string;
         }>;
         blockedBy: Array<{ id: string; identifier: string; title: string; status: string }>;
         blocks: Array<{ id: string; identifier: string; title: string; status: string }>;
      }
   >();

   for (const issue of issues.toSorted((left, right) => {
      const rankCompare = left.rank.localeCompare(right.rank);
      return rankCompare === 0 ? left.createdAt - right.createdAt : rankCompare;
   })) {
      issuesMap.set(issue._id, {
         ...serializeIssueBase(
            issue,
            projectLookup.get(issue.projectId!),
            labelLookup,
            areaLookup,
            includeDescription,
            includeProjectDescription
         ),
         parentIssue: null,
         subissues: [],
         blockedBy: [],
         blocks: [],
      });
   }

   // En consultas filtradas por proyecto, carga solo los issues externos referenciados por relaciones.
   if (projectId) {
      const missingRelationIds = new Set<Id<'issues'>>();
      for (const relation of relations) {
         if (
            issuesMap.has(relation.blockedIssueId) &&
            !relationIssueLookup.has(relation.blockerIssueId)
         ) {
            missingRelationIds.add(relation.blockerIssueId);
         }
         if (
            issuesMap.has(relation.blockerIssueId) &&
            !relationIssueLookup.has(relation.blockedIssueId)
         ) {
            missingRelationIds.add(relation.blockedIssueId);
         }
      }
      if (missingRelationIds.size > 0) {
         const extraIssues = await Promise.all(
            Array.from(missingRelationIds, (id) => ctx.db.get(id))
         );
         for (const extra of extraIssues) {
            if (extra) relationIssueLookup.set(extra._id, extra);
         }
      }
   }

   for (const relation of relations) {
      const blockerInResult = issuesMap.get(relation.blockerIssueId);
      const blockedInResult = issuesMap.get(relation.blockedIssueId);

      if (blockedInResult) {
         const blocker = relationIssueLookup.get(relation.blockerIssueId);
         if (blocker) {
            blockedInResult.blockedBy.push({
               id: blocker._id,
               identifier: blocker.identifier,
               title: blocker.title,
               status: blocker.status,
            });
         }
      }

      if (blockerInResult) {
         const blocked = relationIssueLookup.get(relation.blockedIssueId);
         if (blocked) {
            blockerInResult.blocks.push({
               id: blocked._id,
               identifier: blocked.identifier,
               title: blocked.title,
               status: blocked.status,
            });
         }
      }
   }

   for (const issue of issuesMap.values()) {
      if (!issue.parentIssueId) {
         continue;
      }

      const parentIssue = issuesMap.get(issue.parentIssueId as Id<'issues'>);
      if (!parentIssue) {
         issue.parentIssueId = null;
         continue;
      }

      issue.parentIssue = {
         id: parentIssue.id,
         identifier: parentIssue.identifier,
         title: parentIssue.title,
      };

      parentIssue.subissues.push({
         id: issue.id,
         identifier: issue.identifier,
         title: issue.title,
         status: issue.status,
         priority: issue.priority,
         assigneeId: issue.assigneeId,
         rank: issue.rank,
      });
   }

   for (const issue of issuesMap.values()) {
      issue.subissues.sort((left, right) => right.rank.localeCompare(left.rank));
   }

   return Array.from(issuesMap.values());
}

async function assertCanEnterStatus(ctx: MutationCtx, issueId: Id<'issues'>, status: string) {
   const option = await getStatusOption(ctx, status);
   if (!option) throw await unknownStatusError(ctx, status);
   if (option.type === 'unstarted') return;
   const relations = await ctx.db
      .query('issueRelations')
      .withIndex('by_blocked', (q) => q.eq('blockedIssueId', issueId))
      .collect();
   const blockers = await Promise.all(
      relations.map((relation) => ctx.db.get(relation.blockerIssueId))
   );
   const pending = [];
   for (const blocker of blockers) {
      if (!blocker) continue;
      const resolved =
         (await getStatusType(ctx, blocker.status)) === 'completed' ||
         blocker.status === 'archived';
      if (!resolved) pending.push(blocker);
   }
   if (pending.length > 0) {
      throw new Error(
         `Issue is blocked by: ${pending.map((issue) => issue!.identifier).join(', ')}. Complete every blocker before starting this issue.`
      );
   }
}

export async function transitionIssueStatus(
   ctx: MutationCtx,
   issue: Doc<'issues'>,
   status: string,
   updatedAt: number,
   options: { validate?: boolean; patch?: Partial<Doc<'issues'>> } = {}
) {
   if (options.validate !== false) await assertCanEnterStatus(ctx, issue._id, status);
   const closes =
      status === 'archived' ||
      status === 'canceled' ||
      (await getStatusType(ctx, status)) === 'completed';
   await ctx.db.patch(issue._id, {
      ...options.patch,
      ...(closes ? { humanAction: undefined } : {}),
      status,
      updatedAt,
   });
   if (issue.status !== status) {
      await recordIssueActivity(ctx, {
         issueId: issue._id,
         type: 'status_changed',
         message: 'changed the status',
         fromValue: activityValue(issue.status),
         toValue: activityValue(status),
         createdAt: updatedAt,
      });
   }
   const updatedIssue = await ctx.db.get(issue._id);
   if (updatedIssue) {
      await applyIssueStatusAutomations(ctx, updatedIssue, issue.status, status, updatedAt);
   }
}

function serializeIssueBase(
   issue: Doc<'issues'>,
   project: Doc<'projects'> | undefined,
   labelLookup: Map<Id<'labels'>, Doc<'labels'>>,
   areaLookup: Map<Id<'projectAreas'>, Doc<'projectAreas'>>,
   includeDescription = true,
   includeProjectDescription = true
) {
   const area = issue.areaId ? areaLookup.get(issue.areaId) : undefined;

   return {
      id: issue._id,
      identifier: issue.identifier,
      title: issue.title,
      description: includeDescription ? toNullable(issue.description) : null,
      status: issue.status,
      priority: issue.priority,
      environment: issue.environment ?? defaultIssueEnvironment,
      assigneeId: toNullable(issue.assigneeId),
      resolution: toNullable(issue.resolution),
      resolvedAt: issue.resolvedAt ? nowIso(issue.resolvedAt) : null,
      humanAction: toNullable(issue.humanAction),
      rank: issue.rank,
      estimatedHours: toNullable(issue.estimatedHours),
      dueDate: issue.dueDate ? nowIso(issue.dueDate) : null,
      createdAt: nowIso(issue.createdAt),
      updatedAt: nowIso(issue.updatedAt),
      parentIssueId: toNullable(issue.parentIssueId),
      project: project ? serializeProject(project, includeProjectDescription) : null,
      area: area ? serializeProjectArea(area) : null,
      labels: issue.labelIds.flatMap((labelId) => {
         const label = labelLookup.get(labelId);
         return label
            ? [
                 {
                    id: label._id,
                    name: label.name,
                    color: label.color,
                 },
              ]
            : [];
      }),
   };
}

// Consulta puntual indexada por identificador para evitar escanear todos los issues en detalle.
async function getIssueByIdentifier(ctx: QueryCtx | MutationCtx, issueIdentifier: string) {
   const issue = await ctx.db
      .query('issues')
      .withIndex('by_identifier', (q) => q.eq('identifier', issueIdentifier))
      .unique();
   return issue
      ? loadIssue(ctx, issue, (child) => ({
           ...subissueSummary(child),
           description: toNullable(child.description),
        }))
      : null;
}

function subissueSummary(child: Doc<'issues'>) {
   return {
      id: child._id,
      identifier: child.identifier,
      title: child.title,
      status: child.status,
      priority: child.priority,
      assigneeId: toNullable(child.assigneeId),
      rank: child.rank,
   };
}

async function reloadIssue(ctx: MutationCtx, id: Id<'issues'>) {
   const issue = await ctx.db.get(id);
   return issue ? loadIssue(ctx, issue, subissueSummary, true) : null;
}

async function loadIssue<T>(
   ctx: QueryCtx | MutationCtx,
   issue: Doc<'issues'>,
   serializeChild: (child: Doc<'issues'>) => T,
   matchBoardOrder = false
) {
   const [project, area, parentDoc, labelDocs, subissueDocs, blockedByRelations, blocksRelations] =
      await Promise.all([
         issue.projectId ? ctx.db.get(issue.projectId) : Promise.resolve(null),
         issue.areaId ? ctx.db.get(issue.areaId) : Promise.resolve(null),
         issue.parentIssueId ? ctx.db.get(issue.parentIssueId) : Promise.resolve(null),
         Promise.all(issue.labelIds.map((labelId) => ctx.db.get(labelId))),
         ctx.db
            .query('issues')
            .withIndex('by_parent_issue', (q) => q.eq('parentIssueId', issue._id))
            .collect(),
         ctx.db
            .query('issueRelations')
            .withIndex('by_blocked', (q) => q.eq('blockedIssueId', issue._id))
            .collect(),
         ctx.db
            .query('issueRelations')
            .withIndex('by_blocker', (q) => q.eq('blockerIssueId', issue._id))
            .collect(),
      ]);

   const [blockerDocs, blockedDocs] = await Promise.all([
      Promise.all(blockedByRelations.map((relation) => ctx.db.get(relation.blockerIssueId))),
      Promise.all(blocksRelations.map((relation) => ctx.db.get(relation.blockedIssueId))),
   ]);

   const labelLookup = new Map<Id<'labels'>, Doc<'labels'>>();
   for (const label of labelDocs) {
      if (label) labelLookup.set(label._id, label);
   }
   const areaLookup = new Map<Id<'projectAreas'>, Doc<'projectAreas'>>();
   if (area) areaLookup.set(area._id, area);

   const base = serializeIssueBase(
      issue,
      project ?? undefined,
      labelLookup,
      areaLookup,
      true,
      true
   );

   const parentIssue = parentDoc
      ? {
           id: parentDoc._id,
           identifier: parentDoc.identifier,
           title: parentDoc.title,
        }
      : null;

   const subissues = subissueDocs
      .toSorted((left, right) => {
         const rank = right.rank.localeCompare(left.rank);
         return rank || (matchBoardOrder ? left.createdAt - right.createdAt : 0);
      })
      .map(serializeChild);

   const blockedBy = blockerDocs
      .filter((doc): doc is Doc<'issues'> => doc !== null)
      .map((doc) => ({
         id: doc._id,
         identifier: doc.identifier,
         title: doc.title,
         status: doc.status,
      }));

   const blocks = blockedDocs
      .filter((doc): doc is Doc<'issues'> => doc !== null)
      .map((doc) => ({
         id: doc._id,
         identifier: doc.identifier,
         title: doc.title,
         status: doc.status,
      }));

   return {
      ...base,
      parentIssueId: parentIssue ? base.parentIssueId : null,
      parentIssue,
      subissues,
      blockedBy,
      blocks,
   };
}

// Numbers only move forward: the counter keeps the highest number ever issued for a key,
// and the scan covers issues created before the counter existed.
async function prepareIssueNumbers(ctx: MutationCtx, identifierKey: string) {
   const [counter, issues] = await Promise.all([
      ctx.db
         .query('issueCounters')
         .withIndex('by_key', (q) => q.eq('key', identifierKey))
         .unique(),
      ctx.db.query('issues').collect(),
   ]);
   let lastNumber = issues.reduce((max, issue) => {
      if (!issue.identifier.startsWith(`${identifierKey}-`)) return max;
      return Math.max(max, issue.projectIssueNumber ?? 0);
   }, counter?.lastNumber ?? 0);
   let counterId = counter?._id;
   let count = issues.length;
   let hasRank = issues.some((issue) => issue.rank > '');

   return {
      async nextIdentifier() {
         const projectIssueNumber = ++lastNumber;
         if (counterId) {
            await ctx.db.patch(counterId, { lastNumber });
         } else {
            counterId = await ctx.db.insert('issueCounters', { key: identifierKey, lastNumber });
         }
         return { identifier: `${identifierKey}-${projectIssueNumber}`, projectIssueNumber };
      },
      nextRank() {
         const timestamp = Date.now().toString(36);
         count++;
         const rank = hasRank ? `${timestamp}-${count}` : timestamp;
         hasRank = true;
         return rank;
      },
   };
}

async function validateParentAssignment(
   ctx: MutationCtx,
   issueId: Id<'issues'>,
   parentIssueId: Id<'issues'> | null
) {
   if (parentIssueId === null) {
      return;
   }

   if (issueId === parentIssueId) {
      throw new Error('An issue cannot be its own parent.');
   }

   const [currentIssue, selectedParent, currentChildren] = await Promise.all([
      ctx.db.get(issueId),
      ctx.db.get(parentIssueId),
      ctx.db
         .query('issues')
         .withIndex('by_parent_issue', (q) => q.eq('parentIssueId', issueId))
         .collect(),
   ]);

   if (!currentIssue) {
      throw new Error('Issue not found.');
   }

   if (!selectedParent) {
      throw new Error('Parent issue not found.');
   }

   if (currentChildren.length > 0) {
      throw new Error('Issues with subissues cannot become subissues.');
   }

   if (selectedParent.parentIssueId) {
      throw new Error('Subissues cannot have subissues.');
   }

   if (currentChildren.some((child) => child._id === parentIssueId)) {
      throw new Error('An issue cannot be assigned under one of its subissues.');
   }
}

export const page = query({
   args: { projectId: v.optional(v.union(v.string(), v.null())) },
   handler: async (ctx, { projectId }) => {
      const [issues, statusOptions, priorityOptions] = await Promise.all([
         listIssues(ctx, projectId ? (projectId as Id<'projects'>) : undefined, {
            includeDescription: false,
            includeProjectDescription: false,
         }),
         listIssueStatusOptions(ctx),
         listOptions(ctx, 'projectPriorities'),
      ]);

      return {
         issues,
         statusOptions,
         priorityOptions,
         databaseError: null,
         isConnected: true,
      };
   },
});

export const byIdentifier = query({
   args: { issueIdentifier: v.string() },
   handler: async (ctx, { issueIdentifier }) => getIssueByIdentifier(ctx, issueIdentifier),
});

export const detail = query({
   args: { issueIdentifier: v.string() },
   handler: async (ctx, { issueIdentifier }) => {
      const issue = await getIssueByIdentifier(ctx, issueIdentifier);
      if (!issue) return null;
      const issueId = issue.id as Id<'issues'>;
      const [comments, activity, artifacts, attachments, documents] = await Promise.all([
         ctx.db
            .query('issueComments')
            .withIndex('by_issue_createdAt', (q) => q.eq('issueId', issueId))
            .collect(),
         ctx.db
            .query('issueActivity')
            .withIndex('by_issue_createdAt', (q) => q.eq('issueId', issueId))
            .collect(),
         ctx.db
            .query('issueArtifacts')
            .withIndex('by_issue_createdAt', (q) => q.eq('issueId', issueId))
            .collect(),
         ctx.db
            .query('issueAttachments')
            .withIndex('by_issue_createdAt', (q) => q.eq('issueId', issueId))
            .collect(),
         listIssueDocuments(ctx, issueId),
      ]);
      const attachmentUrls = await Promise.all(
         attachments.map((attachment) => ctx.storage.getUrl(attachment.storageId))
      );
      const serializedActivity: Array<{
         id: string;
         actorId: string;
         type: string;
         message: string;
         fromValue: string | null;
         toValue: string | null;
         createdAt: string;
      }> = activity.map((event) => ({
         id: event._id,
         actorId: event.actorId,
         type: event.type,
         message: event.message,
         fromValue: toNullable(event.fromValue),
         toValue: toNullable(event.toValue),
         createdAt: nowIso(event.createdAt),
      }));
      if (!serializedActivity.some((event) => event.type === 'created')) {
         serializedActivity.unshift({
            // Synthetic entry for issues created before activity tracking;
            // its id is only a client-side list key, never persisted.
            id: issueId,
            actorId: 'me',
            type: 'created',
            message: 'created the issue',
            fromValue: null,
            toValue: null,
            createdAt: issue.createdAt,
         });
      }
      return {
         ...issue,
         activity: serializedActivity,
         comments: comments.map((comment) => ({
            id: comment._id,
            body: comment.body,
            kind: comment.kind,
            authorId: comment.authorId,
            createdAt: nowIso(comment.createdAt),
            updatedAt: nowIso(comment.updatedAt),
         })),
         artifacts: artifacts.map((artifact) => ({
            id: artifact._id,
            title: artifact.title,
            url: artifact.url,
            kind: artifact.kind,
            description: toNullable(artifact.description),
            createdAt: nowIso(artifact.createdAt),
            updatedAt: nowIso(artifact.updatedAt),
         })),
         documents,
         attachments: attachments.map((attachment, index) => ({
            id: attachment._id,
            fileName: attachment.fileName,
            contentType: attachment.contentType,
            size: attachment.size,
            url: attachmentUrls[index] ?? null,
            createdAt: nowIso(attachment.createdAt),
         })),
      };
   },
});

// One flat row per issue, without descriptions: enough to choose issues, cheap for agents to read.
// Loads only referenced projects, areas, labels, and relations to avoid full-table scans on filtered queries.
export async function summarizeIssues(ctx: QueryCtx, issues: Doc<'issues'>[]) {
   if (issues.length === 0) return [];

   const uniqueProjectIds = Array.from(
      new Set(issues.flatMap((issue) => (issue.projectId ? [issue.projectId] : [])))
   );
   const uniqueAreaIds = Array.from(
      new Set(issues.flatMap((issue) => (issue.areaId ? [issue.areaId] : [])))
   );
   const uniqueLabelIds = Array.from(new Set(issues.flatMap((issue) => issue.labelIds)));

   const useIndexedRelations = issues.length <= 60;
   const [projectDocs, areaDocs, labelDocs, relations, statusOptions] = await Promise.all([
      Promise.all(uniqueProjectIds.map((id) => ctx.db.get(id))),
      Promise.all(uniqueAreaIds.map((id) => ctx.db.get(id))),
      Promise.all(uniqueLabelIds.map((id) => ctx.db.get(id))),
      useIndexedRelations
         ? Promise.all(
              issues.map((issue) =>
                 ctx.db
                    .query('issueRelations')
                    .withIndex('by_blocked', (q) => q.eq('blockedIssueId', issue._id))
                    .collect()
              )
           ).then((groups) => groups.flat())
         : ctx.db.query('issueRelations').collect(),
      listIssueStatusOptions(ctx),
   ]);
   const resolvedStatuses = new Set([
      'archived',
      ...statusOptions.flatMap((option) => (option.type === 'completed' ? [option.id] : [])),
   ]);
   const projectSlugs = new Map(
      projectDocs
         .filter((project): project is Doc<'projects'> => project !== null)
         .map((project) => [project._id, project.slug])
   );
   const areaNames = new Map(
      areaDocs
         .filter((area): area is Doc<'projectAreas'> => area !== null)
         .map((area) => [area._id, area.name])
   );
   const labelNames = new Map(
      labelDocs
         .filter((label): label is Doc<'labels'> => label !== null)
         .map((label) => [label._id, label.name])
   );
   const known = new Map(issues.map((issue) => [issue._id, issue]));
   const related = useIndexedRelations
      ? relations
      : relations.filter((relation) => known.has(relation.blockedIssueId));
   const missingIds = new Set(
      [
         ...related.map((relation) => relation.blockerIssueId),
         ...issues.flatMap((issue) => (issue.parentIssueId ? [issue.parentIssueId] : [])),
      ].filter((id) => !known.has(id))
   );
   for (const issue of await Promise.all(Array.from(missingIds, (id) => ctx.db.get(id)))) {
      if (issue) known.set(issue._id, issue);
   }

   const blockersByIssue = new Map<Id<'issues'>, string[]>();
   for (const relation of related) {
      const blocker = known.get(relation.blockerIssueId);
      if (!blocker || resolvedStatuses.has(blocker.status)) continue;
      const list = blockersByIssue.get(relation.blockedIssueId) ?? [];
      list.push(blocker.identifier);
      blockersByIssue.set(relation.blockedIssueId, list);
   }

   return issues.map((issue) => ({
      id: issue._id,
      identifier: issue.identifier,
      title: issue.title,
      status: issue.status,
      priority: issue.priority,
      project: (issue.projectId && projectSlugs.get(issue.projectId)) ?? null,
      area: (issue.areaId && areaNames.get(issue.areaId)) ?? null,
      labels: issue.labelIds.flatMap((id) => labelNames.get(id) ?? []),
      parent: (issue.parentIssueId && known.get(issue.parentIssueId)?.identifier) ?? null,
      blockedBy: blockersByIssue.get(issue._id) ?? [],
      humanAction: toNullable(issue.humanAction),
      dueDate: issue.dueDate ? nowIso(issue.dueDate) : null,
      updatedAt: nowIso(issue.updatedAt),
   }));
}

// Traverses only the objective issues and their transitive blockers using indexes,
// instead of loading every issue in the workspace via issues:page.
export const executionPath = query({
   args: {
      objectiveIdentifiers: v.array(v.string()),
      includeCompleted: v.optional(v.boolean()),
   },
   handler: async (ctx, { objectiveIdentifiers, includeCompleted }) => {
      const normalized = Array.from(
         new Set(objectiveIdentifiers.map((identifier) => identifier.trim().toUpperCase()))
      ).filter(Boolean);

      const [objectiveDocs, statusOptions] = await Promise.all([
         Promise.all(
            normalized.map((identifier) =>
               ctx.db
                  .query('issues')
                  .withIndex('by_identifier', (q) => q.eq('identifier', identifier))
                  .unique()
            )
         ),
         listIssueStatusOptions(ctx),
      ]);

      const missing = normalized.filter((_, index) => objectiveDocs[index] === null);
      if (missing.length > 0) {
         throw new Error(`Unknown objective identifiers: ${missing.join(', ')}.`);
      }

      const objectiveIds = new Set(objectiveDocs.map((doc) => doc!._id));
      const issueMap = new Map<Id<'issues'>, Doc<'issues'>>();
      const blockedByEdges = new Map<Id<'issues'>, Id<'issues'>[]>();
      const blocksEdges = new Map<Id<'issues'>, Id<'issues'>[]>();
      const queue: Doc<'issues'>[] = [];

      for (const doc of objectiveDocs) {
         if (doc && !issueMap.has(doc._id)) {
            issueMap.set(doc._id, doc);
            queue.push(doc);
         }
      }

      while (queue.length > 0) {
         const batch = queue.splice(0, queue.length);
         const relationGroups = await Promise.all(
            batch.map((issue) =>
               ctx.db
                  .query('issueRelations')
                  .withIndex('by_blocked', (q) => q.eq('blockedIssueId', issue._id))
                  .collect()
            )
         );
         const unseenIds = new Set<Id<'issues'>>();
         batch.forEach((issue, index) => {
            const blockerIds = relationGroups[index]!.map((relation) => relation.blockerIssueId);
            blockedByEdges.set(issue._id, blockerIds);
            for (const blockerId of blockerIds) {
               const list = blocksEdges.get(blockerId) ?? [];
               list.push(issue._id);
               blocksEdges.set(blockerId, list);
               if (!issueMap.has(blockerId)) unseenIds.add(blockerId);
            }
         });
         if (unseenIds.size > 0) {
            const fetched = await Promise.all(Array.from(unseenIds, (id) => ctx.db.get(id)));
            for (const doc of fetched) {
               if (doc && !issueMap.has(doc._id)) {
                  issueMap.set(doc._id, doc);
                  queue.push(doc);
               }
            }
         }
      }

      const nodes = Array.from(issueMap.values());
      const uniqueProjectIds = Array.from(
         new Set(nodes.flatMap((doc) => (doc.projectId ? [doc.projectId] : [])))
      );
      const uniqueAreaIds = Array.from(
         new Set(nodes.flatMap((doc) => (doc.areaId ? [doc.areaId] : [])))
      );
      const uniqueLabelIds = Array.from(new Set(nodes.flatMap((doc) => doc.labelIds)));
      const uniqueParentIds = Array.from(
         new Set(
            nodes.flatMap((doc) =>
               doc.parentIssueId && !issueMap.has(doc.parentIssueId) ? [doc.parentIssueId] : []
            )
         )
      );

      const objectiveList = objectiveDocs.filter((doc): doc is Doc<'issues'> => doc !== null);
      const [
         projectDocs,
         areaDocs,
         labelDocs,
         parentDocs,
         subissueGroups,
         objectiveComments,
         objectiveArtifacts,
         objectiveDocuments,
      ] = await Promise.all([
         Promise.all(uniqueProjectIds.map((id) => ctx.db.get(id))),
         Promise.all(uniqueAreaIds.map((id) => ctx.db.get(id))),
         Promise.all(uniqueLabelIds.map((id) => ctx.db.get(id))),
         Promise.all(uniqueParentIds.map((id) => ctx.db.get(id))),
         Promise.all(
            nodes.map((doc) =>
               ctx.db
                  .query('issues')
                  .withIndex('by_parent_issue', (q) => q.eq('parentIssueId', doc._id))
                  .collect()
            )
         ),
         Promise.all(
            objectiveList.map((doc) =>
               ctx.db
                  .query('issueComments')
                  .withIndex('by_issue_createdAt', (q) => q.eq('issueId', doc._id))
                  .collect()
            )
         ),
         Promise.all(
            objectiveList.map((doc) =>
               ctx.db
                  .query('issueArtifacts')
                  .withIndex('by_issue_createdAt', (q) => q.eq('issueId', doc._id))
                  .collect()
            )
         ),
         Promise.all(objectiveList.map((doc) => listIssueDocuments(ctx, doc._id))),
      ]);

      const commentsByObjective = new Map(
         objectiveList.map((doc, index) => [
            doc._id,
            objectiveComments[index]!.map((comment) => ({
               authorId: comment.authorId,
               kind: comment.kind,
               body: comment.body,
               createdAt: nowIso(comment.createdAt),
            })),
         ])
      );
      const artifactsByObjective = new Map(
         objectiveList.map((doc, index) => [
            doc._id,
            objectiveArtifacts[index]!.map((artifact) => ({
               kind: artifact.kind,
               title: artifact.title,
               url: artifact.url,
               description: toNullable(artifact.description),
            })),
         ])
      );
      const documentsByObjective = new Map(
         objectiveList.map((doc, index) => [
            doc._id,
            objectiveDocuments[index]!.map((document) => ({
               id: document.id,
               title: document.title,
               path: document.path,
            })),
         ])
      );

      const projectsById = new Map(
         projectDocs
            .filter((project): project is Doc<'projects'> => project !== null)
            .map((project) => [project._id, project])
      );
      const areasById = new Map(
         areaDocs
            .filter((area): area is Doc<'projectAreas'> => area !== null)
            .map((area) => [area._id, area])
      );
      const labelsById = new Map(
         labelDocs
            .filter((label): label is Doc<'labels'> => label !== null)
            .map((label) => [label._id, label])
      );
      const parentsById = new Map<Id<'issues'>, Doc<'issues'>>(issueMap);
      for (const parent of parentDocs) {
         if (parent) parentsById.set(parent._id, parent);
      }

      const pathIssues: ExecutionPathIssue[] = nodes
         .toSorted(
            (left, right) => left.rank.localeCompare(right.rank) || left.createdAt - right.createdAt
         )
         .map((doc) => {
            const nodeIndex = nodes.indexOf(doc);
            const project = doc.projectId ? projectsById.get(doc.projectId) : undefined;
            const area = doc.areaId ? areasById.get(doc.areaId) : undefined;
            const parent = doc.parentIssueId ? parentsById.get(doc.parentIssueId) : undefined;
            const subissues = (subissueGroups[nodeIndex] ?? [])
               .toSorted((left, right) => right.rank.localeCompare(left.rank))
               .map((child) => ({
                  id: child._id,
                  identifier: child.identifier,
                  title: child.title,
                  status: child.status,
               }));
            const blockedBy = (blockedByEdges.get(doc._id) ?? [])
               .map((id) => issueMap.get(id))
               .filter((blocker): blocker is Doc<'issues'> => blocker !== undefined)
               .map((blocker) => ({
                  id: blocker._id,
                  identifier: blocker.identifier,
                  title: blocker.title,
                  status: blocker.status,
               }));
            const blocks = (blocksEdges.get(doc._id) ?? [])
               .map((id) => issueMap.get(id))
               .filter((blocked): blocked is Doc<'issues'> => blocked !== undefined)
               .map((blocked) => ({
                  id: blocked._id,
                  identifier: blocked.identifier,
                  title: blocked.title,
                  status: blocked.status,
               }));

            const isObjective = objectiveIds.has(doc._id);
            return {
               id: doc._id,
               identifier: doc.identifier,
               title: doc.title,
               // Objectives carry full execution context (description, comments, artifacts, documents)
               // so agents do not need a redundant follow-up triangle_get_issue call.
               description: isObjective ? toNullable(doc.description) : null,
               status: doc.status,
               priority: doc.priority,
               assigneeId: toNullable(doc.assigneeId),
               estimatedHours: toNullable(doc.estimatedHours),
               dueDate: doc.dueDate ? nowIso(doc.dueDate) : null,
               ...(doc.humanAction ? { humanAction: doc.humanAction } : {}),
               ...(isObjective && doc.resolution ? { resolution: doc.resolution } : {}),
               project: project
                  ? { id: project._id, name: project.name, slug: project.slug }
                  : null,
               area: area ? { id: area._id, name: area.name } : null,
               labels: doc.labelIds.flatMap((id) => {
                  const label = labelsById.get(id);
                  return label ? [{ id: label._id, name: label.name }] : [];
               }),
               parentIssue: parent
                  ? { id: parent._id, identifier: parent.identifier, title: parent.title }
                  : null,
               subissues,
               blockedBy,
               blocks,
               ...(isObjective
                  ? {
                       comments: commentsByObjective.get(doc._id) ?? [],
                       artifacts: artifactsByObjective.get(doc._id) ?? [],
                       documents: documentsByObjective.get(doc._id) ?? [],
                    }
                  : {}),
            };
         });

      return createExecutionPath(pathIssues, statusOptions, objectiveIdentifiers, includeCompleted);
   },
});

export const search = query({
   args: {
      projectId: v.optional(v.string()),
      project: v.optional(v.string()),
      query: v.optional(v.string()),
      labelIds: v.optional(v.array(v.string())),
      statuses: v.optional(v.array(v.string())),
      excludeClosed: v.optional(v.boolean()),
      readyOnly: v.optional(v.boolean()),
      createdBefore: v.optional(v.string()),
      createdAfter: v.optional(v.string()),
      updatedBefore: v.optional(v.string()),
      updatedAfter: v.optional(v.string()),
      awaitingHuman: v.optional(v.boolean()),
      limit: v.optional(v.number()),
   },
   handler: async (ctx, input) => {
      const labelIds = new Set(input.labelIds ?? []);
      const statusList = Array.from(new Set(input.statuses ?? []));
      const statuses = new Set(statusList);
      const parseBoundary = (value: string | undefined) =>
         value === undefined ? undefined : new Date(value).getTime();
      const createdBefore = parseBoundary(input.createdBefore);
      const createdAfter = parseBoundary(input.createdAfter);
      const updatedBefore = parseBoundary(input.updatedBefore);
      const updatedAfter = parseBoundary(input.updatedAfter);
      for (const [name, value] of Object.entries({
         createdBefore,
         createdAfter,
         updatedBefore,
         updatedAfter,
      })) {
         if (value !== undefined && Number.isNaN(value))
            throw new Error(`${name} must be ISO 8601.`);
      }
      let resolvedProjectId: Id<'projects'> | undefined;
      if (input.projectId) {
         resolvedProjectId = input.projectId as Id<'projects'>;
      } else if (input.project) {
         const matched = await resolveProjectRef(ctx, input.project);
         if (!matched) return [];
         resolvedProjectId = matched._id;
      }

      const needle = input.query?.trim().toLowerCase();
      const statusOptions =
         input.excludeClosed || input.readyOnly ? await listIssueStatusOptions(ctx) : [];
      const closedStatuses = new Set([
         'archived',
         'canceled',
         'cancelled',
         ...statusOptions.flatMap((option) => (option.type === 'completed' ? [option.id] : [])),
      ]);

      let candidates: Doc<'issues'>[];
      if (resolvedProjectId && statusList.length > 0) {
         candidates = (
            await Promise.all(
               statusList.map((status) =>
                  ctx.db
                     .query('issues')
                     .withIndex('by_project_status', (q) =>
                        q.eq('projectId', resolvedProjectId).eq('status', status)
                     )
                     .collect()
               )
            )
         ).flat();
      } else if (resolvedProjectId && (updatedAfter !== undefined || updatedBefore !== undefined)) {
         candidates = await ctx.db
            .query('issues')
            .withIndex('by_project_updatedAt', (q) => {
               const scoped = q.eq('projectId', resolvedProjectId);
               if (updatedAfter !== undefined && updatedBefore !== undefined) {
                  return scoped.gt('updatedAt', updatedAfter).lt('updatedAt', updatedBefore);
               }
               if (updatedAfter !== undefined) return scoped.gt('updatedAt', updatedAfter);
               return scoped.lt('updatedAt', updatedBefore!);
            })
            .collect();
      } else if (statusList.length > 0) {
         candidates = (
            await Promise.all(
               statusList.map((status) =>
                  ctx.db
                     .query('issues')
                     .withIndex('by_status', (q) => q.eq('status', status))
                     .collect()
               )
            )
         ).flat();
      } else if (updatedAfter !== undefined || updatedBefore !== undefined) {
         candidates = await ctx.db
            .query('issues')
            .withIndex('by_updatedAt', (q) => {
               if (updatedAfter !== undefined && updatedBefore !== undefined) {
                  return q.gt('updatedAt', updatedAfter).lt('updatedAt', updatedBefore);
               }
               if (updatedAfter !== undefined) return q.gt('updatedAt', updatedAfter);
               return q.lt('updatedAt', updatedBefore!);
            })
            .collect();
      } else if (resolvedProjectId) {
         candidates = await ctx.db
            .query('issues')
            .withIndex('by_project', (q) => q.eq('projectId', resolvedProjectId))
            .collect();
      } else {
         candidates = await ctx.db.query('issues').withIndex('by_rank').collect();
      }
      const matches = candidates
         .filter(
            (issue) =>
               (statuses.size === 0 || statuses.has(issue.status)) &&
               (!input.excludeClosed && !input.readyOnly
                  ? true
                  : !closedStatuses.has(issue.status)) &&
               (!input.readyOnly || issue.humanAction === undefined) &&
               (labelIds.size === 0 || issue.labelIds.some((id) => labelIds.has(id))) &&
               (!input.awaitingHuman || issue.humanAction !== undefined) &&
               (!needle ||
                  issue.identifier.toLowerCase().includes(needle) ||
                  issue.title.toLowerCase().includes(needle)) &&
               (createdBefore === undefined || issue.createdAt < createdBefore) &&
               (createdAfter === undefined || issue.createdAt > createdAfter) &&
               (updatedBefore === undefined || issue.updatedAt < updatedBefore) &&
               (updatedAfter === undefined || issue.updatedAt > updatedAfter)
         )
         .toSorted((left, right) => {
            if (input.readyOnly) {
               const pDiff =
                  (priorityRank[left.priority] ?? 99) - (priorityRank[right.priority] ?? 99);
               if (pDiff !== 0) return pDiff;
            }
            return left.rank.localeCompare(right.rank) || left.createdAt - right.createdAt;
         });
      const summarized = await summarizeIssues(ctx, matches);
      const filtered = input.readyOnly
         ? summarized.filter((row) => row.blockedBy.length === 0)
         : summarized;
      const limit =
         input.limit !== undefined && input.limit > 0 ? Math.floor(input.limit) : undefined;
      return limit ? filtered.slice(0, limit) : filtered;
   },
});

export const globalSearch = query({
   args: { query: v.string() },
   handler: async (ctx, { query: rawQuery }) => {
      const trimmed = rawQuery.trim();
      const queryLower = trimmed.toLowerCase();
      if (!queryLower) return { issues: [], projects: [] };

      const [byIdentifier, byTitle, projects] = await Promise.all([
         ctx.db
            .query('issues')
            .withIndex('by_identifier', (q) => q.eq('identifier', trimmed.toUpperCase()))
            .unique(),
         ctx.db
            .query('issues')
            .withSearchIndex('search_title', (q) => q.search('title', trimmed))
            .take(12),
         ctx.db.query('projects').collect(),
      ]);
      const projectById = new Map(projects.map((project) => [project._id, project]));
      const seen = new Set<Id<'issues'>>();
      const matchedIssues: Doc<'issues'>[] = [];
      for (const issue of [byIdentifier, ...byTitle]) {
         if (!issue || seen.has(issue._id)) continue;
         seen.add(issue._id);
         matchedIssues.push(issue);
      }

      return {
         issues: matchedIssues.slice(0, 12).map((issue) => {
            const project = issue.projectId ? projectById.get(issue.projectId) : undefined;
            return {
               id: issue._id,
               identifier: issue.identifier,
               title: issue.title,
               project: project
                  ? { id: project._id, name: project.name, slug: project.slug }
                  : null,
            };
         }),
         projects: projects
            .filter(
               (project) =>
                  project.name.toLowerCase().includes(queryLower) ||
                  project.key.toLowerCase().includes(queryLower)
            )
            .slice(0, 8)
            .map((project) => ({
               id: project._id,
               name: project.name,
               slug: project.slug,
               key: project.key,
            })),
      };
   },
});

export const myWork = query({
   args: { tab: v.union(v.literal('assigned'), v.literal('activity')) },
   handler: async (ctx, { tab }) => {
      const [issues, statusOptions, priorityOptions] = await Promise.all([
         listIssues(ctx, undefined, {
            includeDescription: false,
            includeProjectDescription: false,
         }),
         listIssueStatusOptions(ctx),
         listOptions(ctx, 'projectPriorities'),
      ]);

      if (tab === 'assigned') {
         return {
            issues: issues.filter((issue) => issue.assigneeId === 'me'),
            statusOptions,
            priorityOptions,
            databaseError: null,
            isConnected: true,
         };
      }

      const activity = await ctx.db.query('issueActivity').withIndex('by_createdAt').collect();
      const latestActivity = new Map<string, number>();
      for (const event of activity) {
         const current = latestActivity.get(event.issueId);
         if (current === undefined || event.createdAt > current) {
            latestActivity.set(event.issueId, event.createdAt);
         }
      }

      return {
         issues: issues
            .map((issue) => ({
               ...issue,
               lastActivityAt: new Date(
                  latestActivity.get(issue.id as Id<'issues'>) ??
                     new Date(issue.updatedAt).getTime()
               ).toISOString(),
            }))
            .toSorted((left, right) => right.lastActivityAt.localeCompare(left.lastActivityAt))
            .slice(0, 50),
         statusOptions,
         priorityOptions,
         databaseError: null,
         isConnected: true,
      };
   },
});

// Deletes an issue and everything attached to it: reparents children,
// removes relations in both directions (including cross-project blockers),
// comments, activity, artifacts and document links. Shared by `remove` and project deletion.
export async function removeIssueCompletely(ctx: MutationCtx, issueId: Id<'issues'>) {
   const children = await ctx.db
      .query('issues')
      .withIndex('by_parent_issue', (q) => q.eq('parentIssueId', issueId))
      .collect();

   await Promise.all(
      children.map((child) =>
         ctx.db.patch(child._id, { parentIssueId: undefined, updatedAt: Date.now() })
      )
   );
   const [outgoingRelations, incomingRelations] = await Promise.all([
      ctx.db
         .query('issueRelations')
         .withIndex('by_blocker', (q) => q.eq('blockerIssueId', issueId))
         .collect(),
      ctx.db
         .query('issueRelations')
         .withIndex('by_blocked', (q) => q.eq('blockedIssueId', issueId))
         .collect(),
   ]);
   await Promise.all(
      [...outgoingRelations, ...incomingRelations].map((relation) => ctx.db.delete(relation._id))
   );
   const [comments, activity, artifacts, attachments, documentLinks] = await Promise.all([
      ctx.db
         .query('issueComments')
         .withIndex('by_issue_createdAt', (q) => q.eq('issueId', issueId))
         .collect(),
      ctx.db
         .query('issueActivity')
         .withIndex('by_issue_createdAt', (q) => q.eq('issueId', issueId))
         .collect(),
      ctx.db
         .query('issueArtifacts')
         .withIndex('by_issue_createdAt', (q) => q.eq('issueId', issueId))
         .collect(),
      ctx.db
         .query('issueAttachments')
         .withIndex('by_issue_createdAt', (q) => q.eq('issueId', issueId))
         .collect(),
      ctx.db
         .query('documentIssues')
         .withIndex('by_issue', (q) => q.eq('issueId', issueId))
         .collect(),
   ]);
   await Promise.all([
      ...comments.map((comment) => ctx.db.delete(comment._id)),
      ...activity.map((event) => ctx.db.delete(event._id)),
      ...artifacts.map((artifact) => ctx.db.delete(artifact._id)),
      ...documentLinks.map((link) => ctx.db.delete(link._id)),
      ...attachments.map(async (attachment) => {
         await ctx.storage.delete(attachment.storageId);
         await ctx.db.delete(attachment._id);
      }),
   ]);
   await ctx.db.delete(issueId);
}

type CreateIssueInput = {
   title: string;
   description?: string;
   status: string;
   priority: string;
   environment?: 'development' | 'production';
   assigneeId?: string | null;
   rank?: string;
   estimatedHours?: number | null;
   dueDate?: string | null;
   parentIssueId?: string | null;
   projectId?: string | null;
   areaId?: string | null;
   labelIds?: string[];
   projectName?: string | null;
   labelNames?: string[];
   humanAction?: string;
};

// Shared by issue creation and experiment promotion so both record activity and defaults the same way.
export async function createIssueRecord(ctx: MutationCtx, input: CreateIssueInput) {
   const project = input.projectId
      ? await findProjectById(ctx, input.projectId)
      : await findProjectByName(ctx, input.projectName);
   const area = await findProjectAreaById(ctx, input.areaId, project?._id);
   const matchedLabels =
      input.labelIds !== undefined
         ? await findLabelsByIds(ctx, input.labelIds)
         : await findLabelsByNames(ctx, input.labelNames ?? []);
   const numbers = await prepareIssueNumbers(ctx, project?.key ?? 'TRI');
   const { identifier, projectIssueNumber } = await numbers.nextIdentifier();
   if (!(await getStatusOption(ctx, input.status))) {
      throw await unknownStatusError(ctx, input.status);
   }
   const now = Date.now();
   const issueId = await ctx.db.insert('issues', {
      identifier,
      projectIssueNumber,
      title: input.title,
      description: input.description || undefined,
      status: input.status,
      priority: input.priority,
      environment: input.environment ?? defaultIssueEnvironment,
      assigneeId: input.assigneeId ?? undefined,
      rank: input.rank ?? numbers.nextRank(),
      estimatedHours:
         input.estimatedHours === undefined || input.estimatedHours === null
            ? undefined
            : input.estimatedHours.toString(),
      dueDate: input.dueDate ? new Date(input.dueDate).getTime() : undefined,
      projectId: project?._id,
      areaId: area?._id,
      parentIssueId: input.parentIssueId ? (input.parentIssueId as Id<'issues'>) : undefined,
      labelIds: matchedLabels.map((label) => label._id),
      humanAction: input.humanAction?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
   });
   await recordIssueActivity(ctx, {
      issueId,
      type: 'created',
      message: 'created the issue',
      createdAt: now,
   });

   if (input.parentIssueId) {
      await validateParentAssignment(ctx, issueId, input.parentIssueId as Id<'issues'>);
   }

   return { id: issueId, identifier };
}

export const create = mutation({
   args: {
      title: v.string(),
      description: v.optional(v.string()),
      status: v.string(),
      priority: v.string(),
      environment: v.optional(v.union(v.literal('development'), v.literal('production'))),
      assigneeId: v.optional(v.union(v.string(), v.null())),
      rank: v.optional(v.string()),
      estimatedHours: v.optional(v.union(v.number(), v.null())),
      dueDate: v.optional(v.union(v.string(), v.null())),
      parentIssueId: v.optional(v.union(v.string(), v.null())),
      projectId: v.optional(v.union(v.string(), v.null())),
      areaId: v.optional(v.union(v.string(), v.null())),
      labelIds: v.optional(v.array(v.string())),
      projectName: v.optional(v.union(v.string(), v.null())),
      labelNames: v.optional(v.array(v.string())),
      humanAction: v.optional(v.string()),
   },
   handler: async (ctx, input) => {
      const { id: issueId } = await createIssueRecord(ctx, input);
      const createdIssue = await reloadIssue(ctx, issueId);
      if (!createdIssue) {
         throw new Error('Created issue could not be reloaded.');
      }

      return createdIssue;
   },
});

export const createWithSubissues = mutation({
   args: {
      title: v.string(),
      description: v.optional(v.string()),
      status: v.string(),
      priority: v.string(),
      environment: v.optional(v.union(v.literal('development'), v.literal('production'))),
      assigneeId: v.optional(v.union(v.string(), v.null())),
      estimatedHours: v.optional(v.union(v.number(), v.null())),
      dueDate: v.optional(v.union(v.string(), v.null())),
      parentIssueId: v.optional(v.union(v.string(), v.null())),
      projectId: v.optional(v.union(v.string(), v.null())),
      areaId: v.optional(v.union(v.string(), v.null())),
      labelIds: v.optional(v.array(v.string())),
      subissues: v.array(v.object({ title: v.string() })),
   },
   handler: async (ctx, input) => {
      if (input.parentIssueId && input.subissues.some((subissue) => subissue.title.trim())) {
         throw new Error('Subissues cannot have subissues.');
      }
      const [project, matchedLabels] = await Promise.all([
         findProjectById(ctx, input.projectId),
         findLabelsByIds(ctx, input.labelIds ?? []),
      ]);
      const [area, numbers] = await Promise.all([
         findProjectAreaById(ctx, input.areaId, project?._id),
         prepareIssueNumbers(ctx, project?.key ?? 'TRI'),
      ]);
      const { identifier, projectIssueNumber } = await numbers.nextIdentifier();
      if (!(await getStatusOption(ctx, input.status))) {
         throw await unknownStatusError(ctx, input.status);
      }
      const now = Date.now();
      const issueId = await ctx.db.insert('issues', {
         identifier,
         projectIssueNumber,
         title: input.title,
         description: input.description || undefined,
         status: input.status,
         priority: input.priority,
         environment: input.environment ?? defaultIssueEnvironment,
         assigneeId: input.assigneeId ?? undefined,
         rank: numbers.nextRank(),
         estimatedHours:
            input.estimatedHours === undefined || input.estimatedHours === null
               ? undefined
               : input.estimatedHours.toString(),
         dueDate: input.dueDate ? new Date(input.dueDate).getTime() : undefined,
         projectId: project?._id,
         areaId: area?._id,
         parentIssueId: input.parentIssueId ? (input.parentIssueId as Id<'issues'>) : undefined,
         labelIds: matchedLabels.map((label) => label._id),
         createdAt: now,
         updatedAt: now,
      });
      await recordIssueActivity(ctx, {
         issueId,
         type: 'created',
         message: 'created the issue',
         createdAt: now,
      });

      if (input.parentIssueId) {
         await validateParentAssignment(ctx, issueId, input.parentIssueId as Id<'issues'>);
      }

      for (const subissue of input.subissues) {
         const title = subissue.title.trim();
         if (!title) {
            continue;
         }

         const childIdentifier = await numbers.nextIdentifier();
         const childIssueId = await ctx.db.insert('issues', {
            identifier: childIdentifier.identifier,
            projectIssueNumber: childIdentifier.projectIssueNumber,
            title,
            description: undefined,
            status: input.status,
            priority: input.priority,
            environment: input.environment ?? defaultIssueEnvironment,
            assigneeId: input.assigneeId ?? undefined,
            rank: numbers.nextRank(),
            estimatedHours: undefined,
            dueDate: undefined,
            projectId: project?._id,
            areaId: area?._id,
            parentIssueId: issueId,
            labelIds: [],
            createdAt: Date.now(),
            updatedAt: Date.now(),
         });
         await recordIssueActivity(ctx, {
            issueId: childIssueId,
            type: 'created',
            message: 'created the issue',
            createdAt: Date.now(),
         });
      }

      const createdIssue = await reloadIssue(ctx, issueId);
      if (!createdIssue) {
         throw new Error('Created issue could not be reloaded.');
      }

      return createdIssue;
   },
});

export const update = mutation({
   args: {
      issueId: v.string(),
      title: v.optional(v.string()),
      description: v.optional(v.union(v.string(), v.null())),
      status: v.optional(v.string()),
      priority: v.optional(v.string()),
      environment: v.optional(v.union(v.literal('development'), v.literal('production'))),
      assigneeId: v.optional(v.union(v.string(), v.null())),
      estimatedHours: v.optional(v.union(v.number(), v.null())),
      dueDate: v.optional(v.union(v.string(), v.null())),
      parentIssueId: v.optional(v.union(v.string(), v.null())),
      projectId: v.optional(v.union(v.string(), v.null())),
      areaId: v.optional(v.union(v.string(), v.null())),
      labelIds: v.optional(v.array(v.string())),
      projectName: v.optional(v.union(v.string(), v.null())),
      labelNames: v.optional(v.array(v.string())),
      humanAction: v.optional(v.union(v.string(), v.null())),
   },
   handler: async (ctx, { issueId, ...input }) => {
      const issue = await resolveIssueDoc(ctx, issueId);
      if (!issue) return null;
      const id = issue._id;
      const project =
         input.projectId !== undefined
            ? await findProjectById(ctx, input.projectId)
            : input.projectName !== undefined
              ? await findProjectByName(ctx, input.projectName)
              : undefined;
      const labels =
         input.labelIds !== undefined
            ? await findLabelsByIds(ctx, input.labelIds)
            : input.labelNames !== undefined
              ? await findLabelsByNames(ctx, input.labelNames)
              : undefined;
      const nextProjectId =
         input.projectId !== undefined || input.projectName !== undefined
            ? project?._id
            : issue.projectId;
      const area =
         input.areaId !== undefined
            ? await findProjectAreaById(ctx, input.areaId, nextProjectId)
            : undefined;
      // Moving an issue to another project clears its area and renumbers the
      // identifier so the key always matches the current project
      // (e.g. HOME-7 becomes TRI-12).
      const projectChanged =
         (input.projectId !== undefined || input.projectName !== undefined) &&
         issue.projectId !== nextProjectId;
      const numbers = projectChanged ? await prepareIssueNumbers(ctx, project?.key ?? 'TRI') : null;
      const renumberedIdentifier = await numbers?.nextIdentifier();

      if (input.parentIssueId !== undefined) {
         await validateParentAssignment(
            ctx,
            id,
            input.parentIssueId === null ? null : (input.parentIssueId as Id<'issues'>)
         );
      }

      const patch = {
         ...(input.title !== undefined ? { title: input.title } : {}),
         ...(input.description !== undefined
            ? { description: input.description ?? undefined }
            : {}),
         ...(input.priority !== undefined ? { priority: input.priority } : {}),
         ...(input.environment !== undefined ? { environment: input.environment } : {}),
         ...(input.assigneeId !== undefined ? { assigneeId: input.assigneeId ?? undefined } : {}),
         ...(input.estimatedHours !== undefined
            ? { estimatedHours: input.estimatedHours?.toString() ?? undefined }
            : {}),
         ...(input.dueDate !== undefined
            ? { dueDate: input.dueDate ? new Date(input.dueDate).getTime() : undefined }
            : {}),
         ...(input.parentIssueId !== undefined
            ? {
                 parentIssueId:
                    input.parentIssueId === null
                       ? undefined
                       : (input.parentIssueId as Id<'issues'>),
              }
            : {}),
         ...(input.projectId !== undefined || input.projectName !== undefined
            ? { projectId: project?._id }
            : {}),
         ...(renumberedIdentifier
            ? {
                 identifier: renumberedIdentifier.identifier,
                 projectIssueNumber: renumberedIdentifier.projectIssueNumber,
              }
            : {}),
         ...(input.areaId !== undefined
            ? { areaId: area?._id }
            : projectChanged
              ? { areaId: undefined }
              : {}),
         ...(labels !== undefined ? { labelIds: labels.map((label) => label._id) } : {}),
         ...(input.humanAction !== undefined
            ? { humanAction: input.humanAction?.trim() || undefined }
            : {}),
         updatedAt: Date.now(),
      };
      const updatedAt = patch.updatedAt;
      if (input.status !== undefined) {
         await transitionIssueStatus(ctx, issue, input.status, updatedAt, { patch });
      } else {
         await ctx.db.patch(id, patch);
      }

      if (input.title !== undefined && input.title !== issue.title) {
         await recordIssueActivity(ctx, {
            issueId: id,
            type: 'title_changed',
            message: 'changed the title',
            createdAt: updatedAt,
         });
      }
      if (
         input.description !== undefined &&
         (input.description ?? undefined) !== issue.description
      ) {
         await recordIssueActivity(ctx, {
            issueId: id,
            type: 'description_changed',
            message: 'updated the description',
            createdAt: updatedAt,
         });
      }
      if (input.priority !== undefined && input.priority !== issue.priority) {
         await recordIssueActivity(ctx, {
            issueId: id,
            type: 'priority_changed',
            message: 'changed the priority',
            fromValue: activityValue(issue.priority),
            toValue: activityValue(input.priority),
            createdAt: updatedAt,
         });
      }
      const nextHumanAction = input.humanAction?.trim() || undefined;
      if (input.humanAction !== undefined && nextHumanAction !== issue.humanAction) {
         await recordIssueActivity(ctx, {
            issueId: id,
            type: 'human_action_changed',
            message: 'changed «Te toca»',
            fromValue: issue.humanAction,
            toValue: nextHumanAction,
            createdAt: updatedAt,
         });
      }
      const previousEnvironment = issue.environment ?? defaultIssueEnvironment;
      if (input.environment !== undefined && input.environment !== previousEnvironment) {
         await recordIssueActivity(ctx, {
            issueId: id,
            type: 'environment_changed',
            message: 'changed the environment',
            fromValue: previousEnvironment,
            toValue: input.environment,
            createdAt: updatedAt,
         });
      }
      if (input.assigneeId !== undefined && (input.assigneeId ?? undefined) !== issue.assigneeId) {
         await recordIssueActivity(ctx, {
            issueId: id,
            type: 'assignee_changed',
            message: 'changed the assignee',
            fromValue: issue.assigneeId ?? null,
            toValue: input.assigneeId,
            createdAt: updatedAt,
         });
      }
      if (input.estimatedHours !== undefined) {
         const nextEstimatedHours = input.estimatedHours?.toString();
         if (nextEstimatedHours !== issue.estimatedHours) {
            await recordIssueActivity(ctx, {
               issueId: id,
               type: 'estimate_changed',
               message: 'changed the estimate',
               fromValue: issue.estimatedHours,
               toValue: nextEstimatedHours,
               createdAt: updatedAt,
            });
         }
      }
      if (input.dueDate !== undefined) {
         const nextDueDate = input.dueDate
            ? new Date(input.dueDate).toISOString().slice(0, 10)
            : undefined;
         const previousDueDate = issue.dueDate
            ? new Date(issue.dueDate).toISOString().slice(0, 10)
            : undefined;
         if (nextDueDate !== previousDueDate) {
            await recordIssueActivity(ctx, {
               issueId: id,
               type: 'due_date_changed',
               message: 'changed the due date',
               fromValue: previousDueDate,
               toValue: nextDueDate,
               createdAt: updatedAt,
            });
         }
      }
      if (numbers) {
         const previousProject = issue.projectId ? await ctx.db.get(issue.projectId) : null;
         await recordIssueActivity(ctx, {
            issueId: id,
            type: 'project_changed',
            message: 'changed the project',
            fromValue: previousProject?.name,
            toValue: project?.name,
            createdAt: updatedAt,
         });

         // Subissues move with their parent and take numbers from the new project key.
         const children = await ctx.db
            .query('issues')
            .withIndex('by_parent_issue', (q) => q.eq('parentIssueId', id))
            .collect();
         for (const child of children) {
            if (child.projectId === nextProjectId) continue;
            const childPreviousProject = child.projectId ? await ctx.db.get(child.projectId) : null;
            const childIdentifier = await numbers.nextIdentifier();
            await ctx.db.patch(child._id, {
               projectId: nextProjectId,
               areaId: undefined,
               identifier: childIdentifier.identifier,
               projectIssueNumber: childIdentifier.projectIssueNumber,
               updatedAt,
            });
            await recordIssueActivity(ctx, {
               issueId: child._id,
               type: 'project_changed',
               message: 'changed the project',
               fromValue: childPreviousProject?.name,
               toValue: project?.name,
               createdAt: updatedAt,
            });
         }
      }
      if ((input.areaId !== undefined || projectChanged) && issue.areaId !== area?._id) {
         const previousArea = issue.areaId ? await ctx.db.get(issue.areaId) : null;
         await recordIssueActivity(ctx, {
            issueId: id,
            type: 'area_changed',
            message: 'changed the area',
            fromValue: previousArea?.name,
            toValue: area?.name,
            createdAt: updatedAt,
         });
      }
      if (
         input.parentIssueId !== undefined &&
         issue.parentIssueId !== (input.parentIssueId ?? undefined)
      ) {
         const previousParent = issue.parentIssueId ? await ctx.db.get(issue.parentIssueId) : null;
         const nextParent = input.parentIssueId
            ? await ctx.db.get(input.parentIssueId as Id<'issues'>)
            : null;
         await recordIssueActivity(ctx, {
            issueId: id,
            type: 'parent_changed',
            message: 'changed the parent issue',
            fromValue: previousParent?.identifier,
            toValue: nextParent?.identifier,
            createdAt: updatedAt,
         });
      }
      if (labels !== undefined) {
         const previousLabels = await findLabelsByIds(ctx, issue.labelIds.map(String));
         const previousLabelIds = new Set(previousLabels.map((label) => label._id));
         const nextLabelIds = new Set(labels.map((label) => label._id));
         for (const label of labels) {
            if (!previousLabelIds.has(label._id)) {
               await recordIssueActivity(ctx, {
                  issueId: id,
                  type: 'label_added',
                  message: 'added a label',
                  toValue: label.name,
                  createdAt: updatedAt,
               });
            }
         }
         for (const label of previousLabels) {
            if (!nextLabelIds.has(label._id)) {
               await recordIssueActivity(ctx, {
                  issueId: id,
                  type: 'label_removed',
                  message: 'removed a label',
                  fromValue: label.name,
                  createdAt: updatedAt,
               });
            }
         }
      }

      return reloadIssue(ctx, id);
   },
});

export const setStatus = mutation({
   args: {
      issueId: v.string(),
      status: v.string(),
      cascadeChildren: v.optional(v.boolean()),
      advanceParent: v.optional(v.boolean()),
   },
   handler: async (ctx, { issueId, status, cascadeChildren, advanceParent }) => {
      const issue = await resolveIssueDoc(ctx, issueId);
      if (!issue) return null;
      const id = issue._id;

      const now = Date.now();
      await transitionIssueStatus(ctx, issue, status, now);

      if (cascadeChildren) {
         const children = await ctx.db
            .query('issues')
            .withIndex('by_parent_issue', (q) => q.eq('parentIssueId', id))
            .collect();

         await Promise.all(
            children.map(async (child) => {
               const resolved =
                  (await getStatusType(ctx, child.status)) === 'completed' ||
                  child.status === 'archived';
               if (resolved) return;
               await transitionIssueStatus(ctx, child, status, now);
            })
         );
      }

      if (advanceParent && issue.parentIssueId) {
         const statusType = await getStatusType(ctx, status);
         if (statusType === 'started' || statusType === 'completed') {
            const parent = await ctx.db.get(issue.parentIssueId);
            const parentType = parent ? await getStatusType(ctx, parent.status) : null;
            if (parent && parentType === 'unstarted') {
               const startedStatuses = (
                  await ctx.db.query('issueStatuses').withIndex('by_position').collect()
               )
                  .filter((row) => row.type === 'started' && row.deletedAt === undefined)
                  .toSorted((left, right) => left.position - right.position);
               await transitionIssueStatus(
                  ctx,
                  parent,
                  startedStatuses[0]?.id ?? 'in-progress',
                  now
               );
            }
         }
      }

      return reloadIssue(ctx, id);
   },
});

export const close = mutation({
   args: { issueId: v.string(), resolution: v.string() },
   handler: async (ctx, { issueId, resolution }) => {
      const issue = await resolveIssueDoc(ctx, issueId);
      if (!issue) throw new Error('Issue not found.');
      const id = issue._id;
      const normalizedResolution = resolution.trim();
      if (!normalizedResolution) throw new Error('Resolution is required.');
      const now = Date.now();
      await transitionIssueStatus(ctx, issue, 'completed', now, {
         patch: { resolution: normalizedResolution, resolvedAt: now },
      });
      return reloadIssue(ctx, id);
   },
});

export const assign = mutation({
   args: { issueId: v.string(), assigneeId: v.union(v.string(), v.null()) },
   handler: async (ctx, { issueId, assigneeId }) => {
      const issue = await resolveIssueDoc(ctx, issueId);
      if (!issue) throw new Error('Issue not found.');
      const id = issue._id;
      if (assigneeId !== null && assigneeId !== 'me') {
         throw new Error('Triangle is personal; the only assignable user ID is me.');
      }
      const now = Date.now();
      await ctx.db.patch(id, { assigneeId: assigneeId ?? undefined, updatedAt: now });
      if (issue.assigneeId !== (assigneeId ?? undefined)) {
         await recordIssueActivity(ctx, {
            issueId: id,
            type: 'assignee_changed',
            message: 'changed the assignee',
            fromValue: issue.assigneeId,
            toValue: assigneeId,
            createdAt: now,
         });
      }
      return reloadIssue(ctx, id);
   },
});

export const claim = mutation({
   args: { issueId: v.string() },
   handler: async (ctx, { issueId }) => {
      const issue = await resolveIssueDoc(ctx, issueId);
      if (!issue) throw new Error('Issue not found.');
      const id = issue._id;
      const profile = await ctx.db
         .query('viewerProfiles')
         .withIndex('by_singletonKey', (q) => q.eq('singletonKey', 'me'))
         .unique();
      const assigneeId = profile?.singletonKey ?? 'me';
      const now = Date.now();
      await ctx.db.patch(id, { assigneeId, updatedAt: now });
      if (issue.assigneeId !== assigneeId) {
         await recordIssueActivity(ctx, {
            issueId: id,
            type: 'assignee_changed',
            message: 'changed the assignee',
            fromValue: issue.assigneeId,
            toValue: assigneeId,
            createdAt: now,
         });
      }
      return reloadIssue(ctx, id);
   },
});

export const addComment = mutation({
   args: {
      issueId: v.string(),
      body: v.string(),
      kind: v.optional(v.union(v.literal('comment'), v.literal('triage-note'))),
      authorId: v.optional(v.string()),
   },
   handler: async (ctx, { issueId, body, kind, authorId }) => {
      const issue = await resolveIssueDoc(ctx, issueId);
      if (!issue) throw new Error('Issue not found.');
      const id = issue._id;
      const normalizedBody = body.trim();
      if (!normalizedBody) throw new Error('Comment body is required.');
      const now = Date.now();
      const commentId = await ctx.db.insert('issueComments', {
         issueId: id,
         body: normalizedBody,
         kind: kind ?? 'comment',
         authorId: authorId ?? 'me',
         createdAt: now,
         updatedAt: now,
      });
      await ctx.db.patch(id, { updatedAt: now });
      return commentId;
   },
});

export const activityAfterTriage = query({
   args: { issueId: v.string(), triageNoteId: v.string() },
   handler: async (ctx, { issueId, triageNoteId }) => {
      const resolved = await resolveIssueDoc(ctx, issueId);
      if (!resolved) throw new Error('Issue not found.');
      const id = resolved._id;
      const note = await ctx.db.get(triageNoteId as Id<'issueComments'>);
      if (!note || note.issueId !== id || note.kind !== 'triage-note') {
         throw new Error('Triage note not found for this issue.');
      }
      const [comments, artifacts] = await Promise.all([
         ctx.db
            .query('issueComments')
            .withIndex('by_issue_createdAt', (q) =>
               q.eq('issueId', id).gte('createdAt', note.createdAt)
            )
            .collect(),
         ctx.db
            .query('issueArtifacts')
            .withIndex('by_issue_createdAt', (q) =>
               q.eq('issueId', id).gte('createdAt', note.createdAt)
            )
            .collect(),
      ]);
      const issue = resolved;
      const laterComments = comments.filter(
         (comment) => comment._creationTime > note._creationTime
      );
      const laterArtifacts = artifacts.filter(
         (artifact) => artifact._creationTime > note._creationTime
      );
      const issueChanged = issue.updatedAt > note.createdAt;
      return {
         hasActivity: issueChanged || laterComments.length > 0 || laterArtifacts.length > 0,
         triageNoteId: note._id,
         since: nowIso(note.createdAt),
         issueUpdatedAt: nowIso(issue.updatedAt),
         comments: laterComments.map((comment) => ({
            id: comment._id,
            kind: comment.kind,
            body: comment.body,
            createdAt: nowIso(comment.createdAt),
         })),
         artifacts: laterArtifacts.map((artifact) => ({
            id: artifact._id,
            kind: artifact.kind,
            title: artifact.title,
            url: artifact.url,
            createdAt: nowIso(artifact.createdAt),
         })),
      };
   },
});

export const addArtifact = mutation({
   args: {
      issueId: v.string(),
      title: v.string(),
      url: v.string(),
      kind: v.union(
         v.literal('research'),
         v.literal('prototype'),
         v.literal('document'),
         v.literal('other')
      ),
      description: v.optional(v.string()),
   },
   handler: async (ctx, input) => {
      const targetIssue = await resolveIssueDoc(ctx, input.issueId);
      if (!targetIssue) throw new Error('Issue not found.');
      const issueId = targetIssue._id;
      const title = input.title.trim();
      if (!title) throw new Error('Artifact title is required.');
      let url: URL;
      try {
         url = new URL(input.url);
      } catch {
         throw new Error('Artifact URL must be absolute.');
      }
      if (!['http:', 'https:'].includes(url.protocol)) {
         throw new Error('Artifact URL must use http or https.');
      }
      const now = Date.now();
      const artifactId = await ctx.db.insert('issueArtifacts', {
         issueId,
         title,
         url: url.toString(),
         kind: input.kind,
         description: input.description?.trim() || undefined,
         createdAt: now,
         updatedAt: now,
      });
      await ctx.db.patch(issueId, { updatedAt: now });
      await recordIssueActivity(ctx, {
         issueId,
         type: 'artifact_added',
         message: 'added an artifact',
         toValue: title,
         createdAt: now,
      });
      return artifactId;
   },
});

export const addBlocker = mutation({
   args: { blockedIssueId: v.string(), blockerIssueId: v.string() },
   handler: async (ctx, input) => {
      const [blocked, blocker] = await Promise.all([
         resolveIssueDoc(ctx, input.blockedIssueId),
         resolveIssueDoc(ctx, input.blockerIssueId),
      ]);
      if (!blocked || !blocker) throw new Error('Issue not found.');
      const blockedIssueId = blocked._id;
      const blockerIssueId = blocker._id;
      if (blockedIssueId === blockerIssueId) throw new Error('An issue cannot block itself.');
      const existing = await ctx.db
         .query('issueRelations')
         .withIndex('by_pair', (q) =>
            q.eq('blockerIssueId', blockerIssueId).eq('blockedIssueId', blockedIssueId)
         )
         .unique();
      const blockedType = await getStatusType(ctx, blocked.status);
      const blockerResolved =
         (await getStatusType(ctx, blocker.status)) === 'completed' ||
         blocker.status === 'archived';
      if (!blockerResolved && blockedType !== null && blockedType !== 'unstarted')
         throw new Error('Cannot add an incomplete blocker to an issue that has already started.');
      if (existing) return existing._id;
      const visited = new Set<string>();
      const stack = [blockedIssueId];
      while (stack.length) {
         const current = stack.pop()!;
         if (current === blockerIssueId)
            throw new Error('This blocking relation would create a cycle.');
         if (visited.has(current)) continue;
         visited.add(current);
         const outgoing = await ctx.db
            .query('issueRelations')
            .withIndex('by_blocker', (q) => q.eq('blockerIssueId', current))
            .collect();
         stack.push(...outgoing.map((relation) => relation.blockedIssueId));
      }
      const now = Date.now();
      const relationId = await ctx.db.insert('issueRelations', {
         blockerIssueId,
         blockedIssueId,
         createdAt: now,
      });
      await ctx.db.patch(blockedIssueId, { updatedAt: now });
      await recordIssueActivity(ctx, {
         issueId: blockedIssueId,
         type: 'blocker_added',
         message: 'added a blocker',
         toValue: blocker.identifier,
         createdAt: now,
      });
      return relationId;
   },
});

export const removeBlocker = mutation({
   args: { blockedIssueId: v.string(), blockerIssueId: v.string() },
   handler: async (ctx, input) => {
      const [blocked, blocker] = await Promise.all([
         resolveIssueDoc(ctx, input.blockedIssueId),
         resolveIssueDoc(ctx, input.blockerIssueId),
      ]);
      if (!blocked || !blocker) return false;
      const relation = await ctx.db
         .query('issueRelations')
         .withIndex('by_pair', (q) =>
            q.eq('blockerIssueId', blocker._id).eq('blockedIssueId', blocked._id)
         )
         .unique();
      if (relation) {
         const now = Date.now();
         await ctx.db.delete(relation._id);
         await ctx.db.patch(relation.blockedIssueId, { updatedAt: now });
         await recordIssueActivity(ctx, {
            issueId: relation.blockedIssueId,
            type: 'blocker_removed',
            message: 'removed a blocker',
            fromValue: blocker.identifier,
            createdAt: now,
         });
      }
      return relation !== null;
   },
});

export const archive = mutation({
   args: { issueId: v.string() },
   handler: async (ctx, { issueId }) => {
      const issue = await resolveIssueDoc(ctx, issueId);
      if (!issue) return null;
      const id = issue._id;

      await transitionIssueStatus(ctx, issue, 'archived', Date.now(), { validate: false });

      return reloadIssue(ctx, id);
   },
});

export const setParent = mutation({
   args: {
      issueId: v.string(),
      parentIssueId: v.union(v.string(), v.null()),
   },
   handler: async (ctx, { issueId, parentIssueId }) => {
      const id = issueId as Id<'issues'>;
      await validateParentAssignment(
         ctx,
         id,
         parentIssueId === null ? null : (parentIssueId as Id<'issues'>)
      );

      const issue = await ctx.db.get(id);
      const previousParent = issue?.parentIssueId ? await ctx.db.get(issue.parentIssueId) : null;
      const nextParent = parentIssueId ? await ctx.db.get(parentIssueId as Id<'issues'>) : null;
      const now = Date.now();
      await ctx.db.patch(id, {
         parentIssueId: parentIssueId === null ? undefined : (parentIssueId as Id<'issues'>),
         updatedAt: now,
      });
      if (issue?.parentIssueId !== (parentIssueId ?? undefined)) {
         await recordIssueActivity(ctx, {
            issueId: id,
            type: 'parent_changed',
            message: 'changed the parent issue',
            fromValue: previousParent?.identifier,
            toValue: nextParent?.identifier,
            createdAt: now,
         });
      }

      return reloadIssue(ctx, id);
   },
});

export const generateAttachmentUploadUrl = mutation({
   args: {},
   handler: async (ctx) => {
      return await ctx.storage.generateUploadUrl();
   },
});

export const addAttachment = mutation({
   args: {
      issueId: v.string(),
      storageId: v.id('_storage'),
      fileName: v.string(),
      contentType: v.string(),
      size: v.number(),
   },
   handler: async (ctx, args) => {
      const issueId = args.issueId as Id<'issues'>;
      const issue = await ctx.db.get(issueId);
      if (!issue) {
         await ctx.storage.delete(args.storageId);
         throw new Error('Issue not found');
      }

      const fileName = args.fileName.trim() || 'attachment';
      const contentType = args.contentType.trim() || 'application/octet-stream';
      const size = Math.max(0, Math.round(args.size));
      const now = Date.now();
      const attachmentId = await ctx.db.insert('issueAttachments', {
         issueId,
         storageId: args.storageId,
         fileName,
         contentType,
         size,
         createdAt: now,
      });
      await ctx.db.patch(issueId, { updatedAt: now });
      await recordIssueActivity(ctx, {
         issueId,
         type: 'attachment_added',
         message: 'attached a file',
         toValue: fileName,
         createdAt: now,
      });

      return {
         id: attachmentId,
         fileName,
         contentType,
         size,
         url: await ctx.storage.getUrl(args.storageId),
         createdAt: nowIso(now),
      };
   },
});

export const deleteAttachment = mutation({
   args: { attachmentId: v.string() },
   handler: async (ctx, { attachmentId }) => {
      const id = attachmentId as Id<'issueAttachments'>;
      const attachment = await ctx.db.get(id);
      if (!attachment) return false;

      const now = Date.now();
      await ctx.storage.delete(attachment.storageId);
      await ctx.db.delete(id);
      const issue = await ctx.db.get(attachment.issueId);
      if (issue) {
         await ctx.db.patch(attachment.issueId, { updatedAt: now });
         await recordIssueActivity(ctx, {
            issueId: attachment.issueId,
            type: 'attachment_removed',
            message: 'removed an attachment',
            fromValue: attachment.fileName,
            createdAt: now,
         });
      }

      return true;
   },
});

export const remove = mutation({
   args: { issueId: v.string() },
   handler: async (ctx, { issueId }) => {
      const issue = await resolveIssueDoc(ctx, issueId);
      if (!issue) return false;

      await removeIssueCompletely(ctx, issue._id);

      return true;
   },
});
