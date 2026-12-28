import { v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { mutation, query, type MutationCtx, type QueryCtx } from './_generated/server';
import { releaseProjectDocuments } from './documentRecords';
import { listIssueStatusOptions } from './issueStatusOptions';
import { removeIssueCompletely, summarizeIssues } from './issues';
import { isResolvedIssueStatus } from '../lib/issue-status';

type ProjectHealth = 'no-update' | 'off-track' | 'on-track' | 'at-risk';
type ProjectSource = 'internal' | 'external';
type ProjectOptionTable = 'projectStatuses' | 'projectPriorities' | 'projectAttentions';

const defaultProjectStatuses = [
   { id: 'backlog', name: 'Backlog', color: '#ec4899', listPosition: 0, boardPosition: 0 },
   { id: 'to-do', name: 'Todo', color: '#f97316', listPosition: 1, boardPosition: 1 },
   { id: 'in-progress', name: 'In Progress', color: '#facc15', listPosition: 2, boardPosition: 2 },
   {
      id: 'technical-review',
      name: 'Technical Review',
      color: '#22c55e',
      listPosition: 3,
      boardPosition: 3,
   },
   { id: 'paused', name: 'Paused', color: '#0ea5e9', listPosition: 4, boardPosition: 4 },
   { id: 'completed', name: 'Completed', color: '#8b5cf6', listPosition: 5, boardPosition: 5 },
];

const defaultProjectPriorities = [
   { id: 'no-priority', name: 'No priority', color: '#94a3b8', listPosition: 0, boardPosition: 0 },
   { id: 'urgent', name: 'Urgent', color: '#ef4444', listPosition: 1, boardPosition: 1 },
   { id: 'high', name: 'High', color: '#f97316', listPosition: 2, boardPosition: 2 },
   { id: 'medium', name: 'Medium', color: '#facc15', listPosition: 3, boardPosition: 3 },
   { id: 'low', name: 'Low', color: '#22c55e', listPosition: 4, boardPosition: 4 },
];

// updateCadenceDays is how often each attention expects a project update before health decays.
const defaultProjectAttentions = [
   {
      id: 'a-su-ritmo',
      name: 'A su ritmo',
      color: '#38bdf8',
      listPosition: 0,
      boardPosition: 0,
      updateCadenceDays: 14 as number | null,
   },
   {
      id: 'a-la-espera',
      name: 'A la espera',
      color: '#94a3b8',
      listPosition: 1,
      boardPosition: 1,
      updateCadenceDays: null as number | null,
   },
   {
      id: 'en-foco',
      name: 'En foco',
      color: '#ef4444',
      listPosition: 2,
      boardPosition: 2,
      updateCadenceDays: 7 as number | null,
   },
];

const defaultProjectAttentionId = defaultProjectAttentions[0].id;

const projectHealthValues = ['no-update', 'off-track', 'on-track', 'at-risk'] as const;
const projectSourceValues = ['internal', 'external'] as const;

const nowIso = (value: number) => new Date(value).toISOString();
const toNullable = <T>(value: T | undefined): T | null => value ?? null;
const defaultIssueEnvironment = 'development' as const;

function toOptionId(value: string): string {
   return value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
}

const projectKeyPattern = /^[A-Z][A-Z0-9]{1,4}$/;

function normalizeProjectKey(value: string): string {
   return value
      .toUpperCase()
      .trim()
      .replace(/[^A-Z0-9]+/g, '')
      .slice(0, 5);
}

function createProjectKeyFromName(name: string): string {
   const words = name
      .toUpperCase()
      .trim()
      .split(/[^A-Z0-9]+/)
      .filter(Boolean);
   const acronym = words.map((word) => word[0]).join('');
   const candidate = acronym.length >= 2 ? acronym : normalizeProjectKey(name);
   const normalizedCandidate = normalizeProjectKey(candidate);

   if (normalizedCandidate.length >= 3) {
      return normalizedCandidate;
   }

   return normalizeProjectKey(name);
}

function assertValidProjectKey(key: string): void {
   if (!projectKeyPattern.test(key)) {
      throw new Error(
         'Project key must be 2-5 uppercase letters or numbers and start with a letter.'
      );
   }
}

export function toProjectHealth(value: string): ProjectHealth {
   return projectHealthValues.includes(value as ProjectHealth)
      ? (value as ProjectHealth)
      : 'no-update';
}

function toProjectSource(value: string | undefined): ProjectSource {
   return projectSourceValues.includes(value as ProjectSource)
      ? (value as ProjectSource)
      : 'internal';
}

function normalizeExternalUrl(value: string | null | undefined): string | undefined {
   const trimmedValue = value?.trim();
   if (!trimmedValue) return undefined;

   let parsedUrl: URL;
   try {
      parsedUrl = new URL(trimmedValue);
   } catch {
      throw new Error('External project URLs must be valid links.');
   }

   if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new Error('External project URLs must start with http:// or https://.');
   }

   return parsedUrl.toString();
}

function resolveProjectSourceAndUrl(
   source: string | undefined,
   externalUrl: string | null | undefined,
   currentProject?: Pick<Doc<'projects'>, 'source' | 'externalUrl'>
) {
   const nextSource = toProjectSource(source ?? currentProject?.source);
   const nextExternalUrl = normalizeExternalUrl(
      externalUrl === undefined ? currentProject?.externalUrl : externalUrl
   );

   return {
      source: nextSource,
      externalUrl: nextSource === 'external' ? nextExternalUrl : undefined,
   };
}

export function getProjectAttentionId(project: Pick<Doc<'projects'>, 'attention'>): string {
   return project.attention ?? defaultProjectAttentionId;
}

// A stored null disables decay; a row that never set the field keeps its default cadence.
function resolveAttentionCadence(id: string, stored: number | null | undefined): number | null {
   if (stored !== undefined) return stored;
   return defaultProjectAttentions.find((option) => option.id === id)?.updateCadenceDays ?? null;
}

function assertValidCadence(days: number | null | undefined) {
   if (days === undefined || days === null) return;
   if (!Number.isInteger(days) || days < 1 || days > 365) {
      throw new Error('Update cadence must be a whole number of days between 1 and 365.');
   }
}

async function serializeProject(
   ctx: QueryCtx | MutationCtx,
   project: Doc<'projects'>,
   latestUpdate: Doc<'projectUpdates'> | null
) {
   return {
      id: project._id,
      name: project.name,
      slug: project.slug,
      key: project.key,
      subtitle: null,
      description: null,
      source: toProjectSource(project.source),
      externalUrl: toNullable(project.externalUrl),
      iconType: project.iconType,
      iconValue: project.iconValue,
      status: project.status,
      priority: project.priority,
      health: toProjectHealth(project.health ?? latestUpdate?.health ?? 'no-update'),
      healthSetAt: project.healthSetAt
         ? nowIso(project.healthSetAt)
         : latestUpdate
           ? nowIso(latestUpdate.createdAt)
           : null,
      attention: getProjectAttentionId(project),
      targetDate: project.targetDate ? nowIso(project.targetDate) : null,
      latestUpdate: latestUpdate ? await serializeProjectUpdate(ctx, latestUpdate) : null,
      createdAt: nowIso(project.createdAt),
      updatedAt: nowIso(project.updatedAt),
   };
}

async function serializeProjectUpdate(ctx: QueryCtx | MutationCtx, update: Doc<'projectUpdates'>) {
   const [areaMentions, attentionOption] = await Promise.all([
      Promise.all(
         (update.areaMentions ?? []).map(async (mention) => {
            const area = await ctx.db.get(mention.areaId);
            return area ? { ...mention, name: area.name, color: area.color } : mention;
         })
      ),
      findOptionById(ctx, 'projectAttentions', update.attention ?? defaultProjectAttentionId),
   ]);
   const attention = attentionOption
      ? serializeOption(attentionOption)
      : (defaultProjectAttentions.find((option) => option.id === update.attention) ??
        defaultProjectAttentions.find((option) => option.id === defaultProjectAttentionId)!);

   return {
      id: update._id,
      projectId: update.projectId,
      health: toProjectHealth(update.health),
      attention,
      body: update.body,
      areaMentions,
      createdAt: nowIso(update.createdAt),
      updatedAt: nowIso(update.updatedAt),
   };
}

function serializeProjectArea(area: Doc<'projectAreas'>) {
   return {
      id: area._id,
      projectId: area.projectId,
      name: area.name,
      color: area.color,
      position: area.position,
      createdAt: nowIso(area.createdAt),
      updatedAt: nowIso(area.updatedAt),
   };
}

function serializeProjectForIssue(project: Doc<'projects'>) {
   return {
      id: project._id,
      name: project.name,
      slug: project.slug,
      key: project.key,
      iconType: project.iconType,
      iconValue: project.iconValue,
      status: project.status,
      subtitle: null,
      description: null,
      source: toProjectSource(project.source),
      externalUrl: toNullable(project.externalUrl),
      targetDate: project.targetDate ? nowIso(project.targetDate) : null,
      createdAt: nowIso(project.createdAt),
      updatedAt: nowIso(project.updatedAt),
   };
}

function serializeIssueBase(
   issue: Doc<'issues'>,
   project: Doc<'projects'> | undefined,
   labelLookup: Map<Id<'labels'>, Doc<'labels'>>,
   areaLookup: Map<Id<'projectAreas'>, Doc<'projectAreas'>>
) {
   const area = issue.areaId ? areaLookup.get(issue.areaId) : undefined;

   return {
      id: issue._id,
      identifier: issue.identifier,
      title: issue.title,
      description: null,
      status: issue.status,
      priority: issue.priority,
      environment: issue.environment ?? defaultIssueEnvironment,
      assigneeId: toNullable(issue.assigneeId),
      humanAction: toNullable(issue.humanAction),
      rank: issue.rank,
      estimatedHours: toNullable(issue.estimatedHours),
      dueDate: issue.dueDate ? nowIso(issue.dueDate) : null,
      createdAt: nowIso(issue.createdAt),
      updatedAt: nowIso(issue.updatedAt),
      parentIssueId: toNullable(issue.parentIssueId),
      project: project ? serializeProjectForIssue(project) : null,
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

async function listProjectIssues(ctx: QueryCtx, projectId: Id<'projects'>) {
   const [issues, project, labels, areas, relations] = await Promise.all([
      ctx.db
         .query('issues')
         .withIndex('by_project', (q) => q.eq('projectId', projectId))
         .collect(),
      ctx.db.get(projectId),
      ctx.db.query('labels').collect(),
      ctx.db
         .query('projectAreas')
         .withIndex('by_project_position', (q) => q.eq('projectId', projectId))
         .collect(),
      ctx.db.query('issueRelations').collect(),
   ]);
   const issueLookup = new Map<Id<'issues'>, Doc<'issues'>>(
      issues.map((issue) => [issue._id, issue])
   );
   const projectLookup = new Map<Id<'projects'>, Doc<'projects'>>(
      project ? [[project._id, project]] : []
   );
   const labelLookup = new Map(labels.map((label) => [label._id, label]));
   const areaLookup = new Map(areas.map((area) => [area._id, area]));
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
         ...serializeIssueBase(issue, projectLookup.get(issue.projectId!), labelLookup, areaLookup),
         parentIssue: null,
         subissues: [],
         blockedBy: [],
         blocks: [],
      });
   }

   const missingRelationIds = new Set<Id<'issues'>>();
   for (const relation of relations) {
      if (issuesMap.has(relation.blockedIssueId) && !issueLookup.has(relation.blockerIssueId)) {
         missingRelationIds.add(relation.blockerIssueId);
      }
      if (issuesMap.has(relation.blockerIssueId) && !issueLookup.has(relation.blockedIssueId)) {
         missingRelationIds.add(relation.blockedIssueId);
      }
   }
   if (missingRelationIds.size > 0) {
      const extraIssues = await Promise.all(Array.from(missingRelationIds, (id) => ctx.db.get(id)));
      for (const extra of extraIssues) {
         if (extra) issueLookup.set(extra._id, extra);
      }
   }

   for (const relation of relations) {
      const blockerInProject = issuesMap.get(relation.blockerIssueId);
      const blockedInProject = issuesMap.get(relation.blockedIssueId);

      if (blockedInProject) {
         const blocker = issueLookup.get(relation.blockerIssueId);
         if (blocker) {
            blockedInProject.blockedBy.push({
               id: blocker._id,
               identifier: blocker.identifier,
               title: blocker.title,
               status: blocker.status,
            });
         }
      }

      if (blockerInProject) {
         const blocked = issueLookup.get(relation.blockedIssueId);
         if (blocked) {
            blockerInProject.blocks.push({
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

function serializeOption(
   option: Doc<'projectStatuses'> | Doc<'projectPriorities'> | Doc<'projectAttentions'>
) {
   const legacyPosition = option.position ?? 0;

   return {
      id: option.id,
      name: option.name,
      color: option.color,
      listPosition: option.listPosition ?? legacyPosition,
      boardPosition: option.boardPosition ?? option.listPosition ?? legacyPosition,
   };
}

// Defaults stay implicit until edited; a row with deletedAt hides its default for good.
export async function listOptions(ctx: QueryCtx, table: ProjectOptionTable) {
   const rows = await ctx.db.query(table).collect();
   const defaults =
      table === 'projectStatuses'
         ? defaultProjectStatuses
         : table === 'projectPriorities'
           ? defaultProjectPriorities
           : defaultProjectAttentions;

   const values = new Map<
      string,
      ReturnType<typeof serializeOption> & { updateCadenceDays?: number | null }
   >(defaults.map((item) => [item.id, { ...item }]));
   for (const row of rows) {
      if (row.deletedAt === undefined) {
         values.set(
            row.id,
            table === 'projectAttentions'
               ? {
                    ...serializeOption(row),
                    updateCadenceDays: resolveAttentionCadence(
                       row.id,
                       'updateCadenceDays' in row ? row.updateCadenceDays : undefined
                    ),
                 }
               : serializeOption(row)
         );
      } else {
         values.delete(row.id);
      }
   }

   return Array.from(values.values()).toSorted(
      (left, right) => left.listPosition - right.listPosition || left.name.localeCompare(right.name)
   );
}

async function getLatestProjectUpdate(ctx: QueryCtx | MutationCtx, projectId: Id<'projects'>) {
   const updates = await ctx.db
      .query('projectUpdates')
      .withIndex('by_project_createdAt', (q) => q.eq('projectId', projectId))
      .order('desc')
      .take(1);

   return updates[0] ?? null;
}

async function listProjects(ctx: QueryCtx | MutationCtx) {
   const projects = await ctx.db
      .query('projects')
      .withIndex('by_updatedAt')
      .order('desc')
      .collect();

   return Promise.all(
      projects.map(async (project) =>
         serializeProject(ctx, project, await getLatestProjectUpdate(ctx, project._id))
      )
   );
}

async function listProjectAreas(ctx: QueryCtx | MutationCtx, projectId: Id<'projects'>) {
   const areas = await ctx.db
      .query('projectAreas')
      .withIndex('by_project_position', (q) => q.eq('projectId', projectId))
      .collect();

   return areas
      .map(serializeProjectArea)
      .toSorted(
         (left, right) => left.position - right.position || left.name.localeCompare(right.name)
      );
}

async function getProjectById(ctx: QueryCtx | MutationCtx, projectId: Id<'projects'>) {
   const project = await ctx.db.get(projectId);
   if (!project) return null;
   return serializeProject(ctx, project, await getLatestProjectUpdate(ctx, projectId));
}

async function findProjectBySlugOrId(ctx: QueryCtx, slugOrId: string) {
   const trimmed = slugOrId.trim();
   const lower = trimmed.toLowerCase();
   const bySlug = await ctx.db
      .query('projects')
      .withIndex('by_slug', (q) => q.eq('slug', lower))
      .unique();

   if (bySlug) {
      return bySlug;
   }

   const byKey = await ctx.db
      .query('projects')
      .withIndex('by_key', (q) => q.eq('key', trimmed.toUpperCase()))
      .unique();
   if (byKey) {
      return byKey;
   }

   const normalized = ctx.db.normalizeId ? ctx.db.normalizeId('projects', trimmed) : null;
   if (normalized) {
      const byId = await ctx.db.get(normalized);
      if (byId) return byId;
   }

   if (!ctx.db.normalizeId) {
      const byId = await ctx.db.get(trimmed as Id<'projects'>);
      if (byId) return byId;
   }

   const all = await ctx.db.query('projects').collect();
   return all.find((project) => project.name.toLowerCase() === lower) ?? null;
}

async function findOptionById(ctx: QueryCtx | MutationCtx, table: ProjectOptionTable, id: string) {
   return ctx.db
      .query(table)
      .withIndex('by_option_id', (q) => q.eq('id', id))
      .unique();
}

async function findOptionByName(
   ctx: QueryCtx | MutationCtx,
   table: ProjectOptionTable,
   name: string
) {
   const rows = await ctx.db
      .query(table)
      .withIndex('by_name', (q) => q.eq('name', name))
      .collect();
   return rows.find((row) => row.deletedAt === undefined) ?? null;
}

function defaultOptionsFor(table: ProjectOptionTable) {
   return table === 'projectStatuses'
      ? defaultProjectStatuses
      : table === 'projectPriorities'
        ? defaultProjectPriorities
        : defaultProjectAttentions;
}

async function saveOption(
   ctx: MutationCtx,
   table: ProjectOptionTable,
   input: { name: string; color: string; updateCadenceDays?: number | null }
) {
   const id = toOptionId(input.name);
   assertValidCadence(input.updateCadenceDays);
   const cadence =
      table === 'projectAttentions' && input.updateCadenceDays !== undefined
         ? { updateCadenceDays: input.updateCadenceDays }
         : {};

   if (!id) {
      throw new Error('Option name must contain letters or numbers.');
   }

   const existing = await findOptionById(ctx, table, id);
   if (existing && existing.deletedAt === undefined) {
      throw new Error('An option with that name already exists.');
   }

   const currentOptions = await listOptions(ctx, table);
   const nextListPosition =
      currentOptions.reduce((max, option) => Math.max(max, option.listPosition), -1) + 1;
   const nextBoardPosition =
      currentOptions.reduce((max, option) => Math.max(max, option.boardPosition), -1) + 1;
   const now = Date.now();
   if (existing) {
      await ctx.db.patch(existing._id, {
         name: input.name,
         color: input.color,
         listPosition: nextListPosition,
         boardPosition: nextBoardPosition,
         ...cadence,
         deletedAt: undefined,
         updatedAt: now,
      });
      return serializeOption((await ctx.db.get(existing._id))!);
   }

   const optionId = await ctx.db.insert(table, {
      id,
      name: input.name,
      color: input.color,
      listPosition: nextListPosition,
      boardPosition: nextBoardPosition,
      ...cadence,
      createdAt: now,
      updatedAt: now,
   });

   return serializeOption((await ctx.db.get(optionId))!);
}

async function updateOption(
   ctx: MutationCtx,
   table: ProjectOptionTable,
   input: { id: string; name: string; color: string; updateCadenceDays?: number | null }
) {
   assertValidCadence(input.updateCadenceDays);
   const cadence =
      table === 'projectAttentions' && input.updateCadenceDays !== undefined
         ? { updateCadenceDays: input.updateCadenceDays }
         : {};
   const [existing, conflictingName] = await Promise.all([
      findOptionById(ctx, table, input.id),
      findOptionByName(ctx, table, input.name),
   ]);

   if (conflictingName && conflictingName.id !== input.id) {
      throw new Error('An option with that name already exists.');
   }

   const now = Date.now();

   if (existing?.deletedAt !== undefined) {
      throw new Error('Option not found.');
   }

   if (!existing) {
      const defaultOption = defaultOptionsFor(table).find((option) => option.id === input.id);
      const optionId = await ctx.db.insert(table, {
         id: input.id,
         name: input.name,
         color: input.color,
         listPosition: defaultOption?.listPosition ?? 0,
         boardPosition: defaultOption?.boardPosition ?? 0,
         ...cadence,
         createdAt: now,
         updatedAt: now,
      });
      return serializeOption((await ctx.db.get(optionId))!);
   }

   await ctx.db.patch(existing._id, {
      name: input.name,
      color: input.color,
      ...cadence,
      updatedAt: now,
   });

   return serializeOption((await ctx.db.get(existing._id))!);
}

// Options in use are kept: deleting them would leave projects or issues with dangling ids.
async function deleteOption(ctx: MutationCtx, table: ProjectOptionTable, id: string) {
   const options = await listOptions(ctx, table);
   if (!options.some((option) => option.id === id)) {
      return;
   }
   if (options.length === 1) {
      throw new Error('At least one option is required.');
   }
   if (table === 'projectAttentions' && id === defaultProjectAttentionId) {
      throw new Error('The default attention option cannot be deleted.');
   }

   const projects = await ctx.db.query('projects').collect();
   const projectsInUse = projects.filter((project) =>
      table === 'projectStatuses'
         ? project.status === id
         : table === 'projectPriorities'
           ? project.priority === id
           : project.attention === id
   ).length;
   const issuesInUse =
      table === 'projectPriorities'
         ? (await ctx.db.query('issues').collect()).filter((issue) => issue.priority === id).length
         : 0;
   if (projectsInUse > 0 || issuesInUse > 0) {
      const usage = [
         projectsInUse > 0 ? `${projectsInUse} project${projectsInUse === 1 ? '' : 's'}` : null,
         issuesInUse > 0 ? `${issuesInUse} issue${issuesInUse === 1 ? '' : 's'}` : null,
      ]
         .filter(Boolean)
         .join(' and ');
      throw new Error(`Cannot delete an option used by ${usage}. Reassign them first.`);
   }

   const now = Date.now();
   const existing = await findOptionById(ctx, table, id);
   if (existing) {
      await ctx.db.patch(existing._id, { deletedAt: now, updatedAt: now });
      return;
   }
   const defaultOption = defaultOptionsFor(table).find((option) => option.id === id)!;
   await ctx.db.insert(table, { ...defaultOption, deletedAt: now, createdAt: now, updatedAt: now });
}

export const options = query({
   args: {},
   handler: async (ctx) => listProjects(ctx),
});

export const statusList = query({
   args: {},
   handler: async (ctx) => listOptions(ctx, 'projectStatuses'),
});

export const priorityList = query({
   args: {},
   handler: async (ctx) => listOptions(ctx, 'projectPriorities'),
});

export const attentionList = query({
   args: {},
   handler: async (ctx) => listOptions(ctx, 'projectAttentions'),
});

export const page = query({
   args: {},
   handler: async (ctx) => {
      const [projects, statusOptions, priorityOptions, attentionOptions] = await Promise.all([
         listProjects(ctx),
         listOptions(ctx, 'projectStatuses'),
         listOptions(ctx, 'projectPriorities'),
         listOptions(ctx, 'projectAttentions'),
      ]);

      return {
         projects,
         statusOptions,
         priorityOptions,
         attentionOptions,
         databaseError: null,
         isConnected: true,
      };
   },
});

// Single-query workspace snapshot for MCP agents (replaces 15 HTTP round-trips).
export const workspaceSnapshot = query({
   args: {},
   handler: async (ctx) => {
      const [
         projects,
         allAreas,
         labels,
         issueStatuses,
         projectStatuses,
         projectPriorities,
         projectAttentions,
      ] = await Promise.all([
         ctx.db.query('projects').withIndex('by_updatedAt').order('desc').collect(),
         ctx.db.query('projectAreas').collect(),
         ctx.db.query('labels').collect(),
         listIssueStatusOptions(ctx),
         listOptions(ctx, 'projectStatuses'),
         listOptions(ctx, 'projectPriorities'),
         listOptions(ctx, 'projectAttentions'),
      ]);
      const latestUpdates = await Promise.all(
         projects.map((project) => getLatestProjectUpdate(ctx, project._id))
      );
      const areasByProject = new Map<Id<'projects'>, string[]>();
      for (const area of allAreas.toSorted(
         (left, right) => left.position - right.position || left.name.localeCompare(right.name)
      )) {
         const list = areasByProject.get(area.projectId) ?? [];
         list.push(area.name);
         areasByProject.set(area.projectId, list);
      }

      return {
         issueStatuses: issueStatuses.map(({ id, type }) => ({ id, type })),
         projectStatuses: projectStatuses.map(({ id }) => id),
         projectPriorities: projectPriorities.map(({ id }) => id),
         projectAttentions: projectAttentions.map(({ id, updateCadenceDays }) => ({
            id,
            updateCadenceDays: updateCadenceDays ?? null,
         })),
         labels: labels.map((label) => label.name).toSorted((a, b) => a.localeCompare(b)),
         projects: projects.map((project, index) => {
            const latestUpdate = latestUpdates[index] ?? null;
            return {
               id: project._id,
               slug: project.slug,
               key: project.key,
               name: project.name,
               status: project.status,
               priority: project.priority,
               attention: getProjectAttentionId(project),
               health: toProjectHealth(project.health ?? latestUpdate?.health ?? 'no-update'),
               healthSetAt: project.healthSetAt
                  ? nowIso(project.healthSetAt)
                  : latestUpdate
                    ? nowIso(latestUpdate.createdAt)
                    : null,
               targetDate: project.targetDate ? nowIso(project.targetDate) : null,
               areas: areasByProject.get(project._id) ?? [],
               latestUpdate: latestUpdate
                  ? {
                       health: toProjectHealth(latestUpdate.health),
                       body: latestUpdate.body,
                       createdAt: nowIso(latestUpdate.createdAt),
                    }
                  : null,
            };
         }),
      };
   },
});

// Active-first and incremental (`since`) project view for MCP agents.
export const agentView = query({
   args: {
      projectSlug: v.string(),
      includeBacklog: v.optional(v.boolean()),
      includeClosed: v.optional(v.boolean()),
      since: v.optional(v.union(v.number(), v.string())),
   },
   handler: async (ctx, { projectSlug, includeBacklog = false, includeClosed = false, since }) => {
      const [attentionOptions, project] = await Promise.all([
         listOptions(ctx, 'projectAttentions'),
         findProjectBySlugOrId(ctx, projectSlug),
      ]);
      if (!project) return null;

      const [latestUpdate, areas, rawIssues] = await Promise.all([
         getLatestProjectUpdate(ctx, project._id),
         ctx.db
            .query('projectAreas')
            .withIndex('by_project_position', (q) => q.eq('projectId', project._id))
            .collect(),
         ctx.db
            .query('issues')
            .withIndex('by_project', (q) => q.eq('projectId', project._id))
            .collect(),
      ]);

      const counts: Record<string, number> = {};
      let maxUpdatedAt = Math.max(project.updatedAt, latestUpdate?.updatedAt ?? 0);
      for (const area of areas) {
         if (area.updatedAt > maxUpdatedAt) maxUpdatedAt = area.updatedAt;
      }
      for (const issue of rawIssues) {
         counts[issue.status] = (counts[issue.status] ?? 0) + 1;
         if (issue.updatedAt > maxUpdatedAt) maxUpdatedAt = issue.updatedAt;
      }

      const areaNames = areas
         .toSorted(
            (left, right) => left.position - right.position || left.name.localeCompare(right.name)
         )
         .map((area) => area.name);

      const slimProject = {
         id: project._id,
         slug: project.slug,
         key: project.key,
         name: project.name,
         status: project.status,
         priority: project.priority,
         attention: getProjectAttentionId(project),
         health: toProjectHealth(project.health ?? latestUpdate?.health ?? 'no-update'),
         healthSetAt: project.healthSetAt
            ? nowIso(project.healthSetAt)
            : latestUpdate
              ? nowIso(latestUpdate.createdAt)
              : null,
         targetDate: project.targetDate ? nowIso(project.targetDate) : null,
         latestUpdate: latestUpdate
            ? {
                 health: toProjectHealth(latestUpdate.health),
                 body: latestUpdate.body,
                 createdAt: nowIso(latestUpdate.createdAt),
              }
            : null,
      };

      const sinceMs =
         since === undefined
            ? undefined
            : typeof since === 'number'
              ? since
              : new Date(since).getTime();
      if (sinceMs !== undefined && Number.isNaN(sinceMs)) {
         throw new Error('since must be a revision number (epoch ms) or ISO 8601 timestamp.');
      }

      if (sinceMs !== undefined) {
         const changedIssues = rawIssues
            .filter((issue) => issue.updatedAt > sinceMs)
            .toSorted(
               (left, right) =>
                  left.rank.localeCompare(right.rank) || left.createdAt - right.createdAt
            );
         const projectChanged =
            project.updatedAt > sinceMs || (latestUpdate?.updatedAt ?? 0) > sinceMs;
         const areasChanged = areas.some((area) => area.updatedAt > sinceMs);
         if (!projectChanged && !areasChanged && changedIssues.length === 0) {
            return {
               mode: 'delta' as const,
               unchanged: true,
               rev: maxUpdatedAt,
               projectSlug: project.slug,
               counts,
               attentionOptions,
            };
         }
         const summarized =
            changedIssues.length > 0 ? await summarizeIssues(ctx, changedIssues) : [];
         return {
            mode: 'delta' as const,
            unchanged: false,
            rev: maxUpdatedAt,
            projectSlug: project.slug,
            counts,
            attentionOptions,
            ...(projectChanged ? { project: slimProject } : {}),
            ...(areasChanged ? { areas: areaNames } : {}),
            updated: summarized,
         };
      }

      let omittedBacklog = 0;
      let omittedClosed = 0;
      const visible = rawIssues
         .filter((issue) => {
            if (isResolvedIssueStatus(issue.status)) {
               if (!includeClosed) {
                  omittedClosed++;
                  return false;
               }
               return true;
            }
            if (!includeBacklog && issue.status === 'backlog' && !issue.humanAction) {
               omittedBacklog++;
               return false;
            }
            return true;
         })
         .toSorted(
            (left, right) => left.rank.localeCompare(right.rank) || left.createdAt - right.createdAt
         );

      return {
         mode: 'full' as const,
         rev: maxUpdatedAt,
         projectSlug: project.slug,
         project: slimProject,
         areas: areaNames,
         counts,
         issues: await summarizeIssues(ctx, visible),
         omittedBacklog,
         omittedClosed,
         attentionOptions,
      };
   },
});

export const bySlug = query({
   args: { projectSlug: v.string() },
   handler: async (ctx, { projectSlug }) => {
      const [statusOptions, priorityOptions, attentionOptions, project] = await Promise.all([
         listOptions(ctx, 'projectStatuses'),
         listOptions(ctx, 'projectPriorities'),
         listOptions(ctx, 'projectAttentions'),
         findProjectBySlugOrId(ctx, projectSlug),
      ]);
      const latestUpdate = project ? await getLatestProjectUpdate(ctx, project._id) : null;

      return {
         project: project ? await serializeProject(ctx, project, latestUpdate) : null,
         statusOptions,
         priorityOptions,
         attentionOptions,
         databaseError: null,
         isConnected: true,
      };
   },
});

export const detail = query({
   args: { projectSlug: v.string() },
   handler: async (ctx, { projectSlug }) => {
      const [statusOptions, priorityOptions, attentionOptions, issueStatusOptions, project] =
         await Promise.all([
            listOptions(ctx, 'projectStatuses'),
            listOptions(ctx, 'projectPriorities'),
            listOptions(ctx, 'projectAttentions'),
            listIssueStatusOptions(ctx),
            findProjectBySlugOrId(ctx, projectSlug),
         ]);
      const [latestUpdate, areas, issues] = project
         ? await Promise.all([
              getLatestProjectUpdate(ctx, project._id),
              listProjectAreas(ctx, project._id),
              listProjectIssues(ctx, project._id),
           ])
         : [null, [], []];

      return {
         project: project ? await serializeProject(ctx, project, latestUpdate) : null,
         statusOptions,
         issueStatusOptions,
         priorityOptions,
         attentionOptions,
         areas,
         issues,
         databaseError: null,
         isConnected: true,
      };
   },
});

export const areas = query({
   args: { projectId: v.string() },
   handler: async (ctx, { projectId }) => {
      return listProjectAreas(ctx, projectId as Id<'projects'>);
   },
});

export const updatesPage = query({
   args: {},
   handler: async (ctx) => {
      const [updates, areas] = await Promise.all([
         ctx.db.query('projectUpdates').withIndex('by_createdAt').order('desc').collect(),
         ctx.db.query('projectAreas').collect(),
      ]);

      return {
         updates: (
            await Promise.all(
               updates.map(async (update) => {
                  const project = await ctx.db.get(update.projectId);
                  if (!project) return null;

                  return {
                     ...(await serializeProjectUpdate(ctx, update)),
                     project: {
                        id: project._id,
                        name: project.name,
                        slug: project.slug,
                     },
                  };
               })
            )
         ).filter((update) => update !== null),
         areas: (
            await Promise.all(
               areas.map(async (area) => {
                  const project = await ctx.db.get(area.projectId);
                  return project
                     ? { ...serializeProjectArea(area), projectName: project.name }
                     : null;
               })
            )
         ).filter((area) => area !== null),
         databaseError: null,
         isConnected: true,
      };
   },
});

export const create = mutation({
   args: {
      name: v.string(),
      key: v.optional(v.string()),
      source: v.optional(v.union(v.literal('internal'), v.literal('external'))),
      externalUrl: v.optional(v.union(v.string(), v.null())),
      subtitle: v.optional(v.string()),
      description: v.optional(v.string()),
      iconType: v.optional(v.string()),
      iconValue: v.optional(v.string()),
      status: v.string(),
      priority: v.optional(v.string()),
      health: v.optional(v.string()),
      attention: v.optional(v.string()),
   },
   handler: async (ctx, input) => {
      const slug = toOptionId(input.name);
      const key = normalizeProjectKey(input.key || createProjectKeyFromName(input.name));
      const sourceAndUrl = resolveProjectSourceAndUrl(input.source, input.externalUrl);

      if (!slug) {
         throw new Error(
            'Project name must contain letters or numbers so a slug can be generated.'
         );
      }

      assertValidProjectKey(key);

      const [existingSlug, existingKey] = await Promise.all([
         ctx.db
            .query('projects')
            .withIndex('by_slug', (q) => q.eq('slug', slug))
            .unique(),
         ctx.db
            .query('projects')
            .withIndex('by_key', (q) => q.eq('key', key))
            .unique(),
      ]);

      if (existingSlug) {
         throw new Error(
            `A project with the slug "${slug}" already exists. Choose a different name.`
         );
      }

      if (existingKey) {
         throw new Error(`A project with the key "${key}" already exists. Choose a different key.`);
      }

      const now = Date.now();
      const projectId = await ctx.db.insert('projects', {
         name: input.name,
         slug,
         key,
         ...sourceAndUrl,
         subtitle: input.subtitle || undefined,
         description: input.description || undefined,
         iconType: input.iconType ?? 'lucide',
         iconValue: input.iconValue ?? 'box',
         status: input.status,
         priority: input.priority ?? 'no-priority',
         health: input.health ?? 'no-update',
         ...(input.health && input.health !== 'no-update' ? { healthSetAt: now } : {}),
         attention: input.attention ?? defaultProjectAttentionId,
         createdAt: now,
         updatedAt: now,
      });

      return getProjectById(ctx, projectId);
   },
});

export const update = mutation({
   args: {
      projectId: v.string(),
      status: v.optional(v.string()),
      priority: v.optional(v.string()),
      health: v.optional(v.string()),
      attention: v.optional(v.string()),
   },
   handler: async (ctx, { projectId, ...input }) => {
      const id = projectId as Id<'projects'>;
      const project = await ctx.db.get(id);
      if (!project) return null;

      await ctx.db.patch(id, {
         ...(input.status !== undefined ? { status: input.status } : {}),
         ...(input.priority !== undefined ? { priority: input.priority } : {}),
         ...(input.health !== undefined ? { health: input.health, healthSetAt: Date.now() } : {}),
         ...(input.attention !== undefined ? { attention: input.attention } : {}),
         updatedAt: Date.now(),
      });

      return getProjectById(ctx, id);
   },
});

export const updateDetails = mutation({
   args: {
      projectId: v.string(),
      name: v.optional(v.string()),
      key: v.optional(v.string()),
      source: v.optional(v.union(v.literal('internal'), v.literal('external'))),
      externalUrl: v.optional(v.union(v.string(), v.null())),
      subtitle: v.optional(v.union(v.string(), v.null())),
      description: v.optional(v.union(v.string(), v.null())),
      iconType: v.optional(v.string()),
      iconValue: v.optional(v.string()),
   },
   handler: async (ctx, { projectId, ...input }) => {
      const id = projectId as Id<'projects'>;
      const project = await ctx.db.get(id);
      if (!project) return null;

      const sourceAndUrl = resolveProjectSourceAndUrl(input.source, input.externalUrl, project);

      const key = input.key === undefined ? undefined : normalizeProjectKey(input.key);
      if (key !== undefined) {
         assertValidProjectKey(key);
         const existingKey = await ctx.db
            .query('projects')
            .withIndex('by_key', (q) => q.eq('key', key))
            .unique();
         if (existingKey && existingKey._id !== id) {
            throw new Error(
               `A project with the key "${key}" already exists. Choose a different key.`
            );
         }
      }

      await ctx.db.patch(id, {
         ...(input.name !== undefined ? { name: input.name } : {}),
         ...(key !== undefined ? { key } : {}),
         ...(input.source !== undefined ? { source: sourceAndUrl.source } : {}),
         ...(input.externalUrl !== undefined || input.source === 'internal'
            ? { externalUrl: sourceAndUrl.externalUrl }
            : {}),
         ...(input.subtitle !== undefined ? { subtitle: input.subtitle ?? undefined } : {}),
         ...(input.description !== undefined
            ? { description: input.description ?? undefined }
            : {}),
         ...(input.iconType !== undefined ? { iconType: input.iconType } : {}),
         ...(input.iconValue !== undefined ? { iconValue: input.iconValue } : {}),
         updatedAt: Date.now(),
      });

      return getProjectById(ctx, id);
   },
});

export const updateFields = mutation({
   args: {
      projectId: v.string(),
      name: v.optional(v.string()),
      key: v.optional(v.string()),
      source: v.optional(v.union(v.literal('internal'), v.literal('external'))),
      externalUrl: v.optional(v.union(v.string(), v.null())),
      subtitle: v.optional(v.union(v.string(), v.null())),
      description: v.optional(v.union(v.string(), v.null())),
      iconType: v.optional(v.string()),
      iconValue: v.optional(v.string()),
      targetDate: v.optional(v.union(v.string(), v.null())),
   },
   handler: async (ctx, { projectId, ...input }) => {
      const id = projectId as Id<'projects'>;
      const project = await ctx.db.get(id);
      if (!project) return null;

      const sourceAndUrl = resolveProjectSourceAndUrl(input.source, input.externalUrl, project);

      const key = input.key === undefined ? undefined : normalizeProjectKey(input.key);
      if (key !== undefined) {
         assertValidProjectKey(key);
         const existingKey = await ctx.db
            .query('projects')
            .withIndex('by_key', (q) => q.eq('key', key))
            .unique();
         if (existingKey && existingKey._id !== id) {
            throw new Error(
               `A project with the key "${key}" already exists. Choose a different key.`
            );
         }
      }

      await ctx.db.patch(id, {
         ...(input.name !== undefined ? { name: input.name } : {}),
         ...(key !== undefined ? { key } : {}),
         ...(input.source !== undefined ? { source: sourceAndUrl.source } : {}),
         ...(input.externalUrl !== undefined || input.source === 'internal'
            ? { externalUrl: sourceAndUrl.externalUrl }
            : {}),
         ...(input.subtitle !== undefined ? { subtitle: input.subtitle ?? undefined } : {}),
         ...(input.description !== undefined
            ? { description: input.description ?? undefined }
            : {}),
         ...(input.iconType !== undefined ? { iconType: input.iconType } : {}),
         ...(input.iconValue !== undefined ? { iconValue: input.iconValue } : {}),
         ...(input.targetDate !== undefined
            ? { targetDate: input.targetDate ? new Date(input.targetDate).getTime() : undefined }
            : {}),
         updatedAt: Date.now(),
      });

      return getProjectById(ctx, id);
   },
});

export const createUpdate = mutation({
   args: {
      projectId: v.string(),
      health: v.string(),
      attention: v.optional(v.string()),
      body: v.string(),
      areaMentions: v.optional(
         v.array(v.object({ areaId: v.string(), start: v.number(), end: v.number() }))
      ),
   },
   handler: async (ctx, input) => {
      const projectId = input.projectId as Id<'projects'>;
      const project = await ctx.db.get(projectId);
      if (!project) {
         throw new Error('Project does not exist.');
      }

      const areaMentions = await Promise.all(
         (input.areaMentions ?? []).map(async (mention) => {
            const area = await ctx.db.get(mention.areaId as Id<'projectAreas'>);
            if (!area || area.projectId !== projectId) {
               throw new Error('Mentioned area does not belong to this project.');
            }
            if (
               mention.start < 0 ||
               mention.end <= mention.start ||
               mention.end > input.body.length ||
               input.body.slice(mention.start, mention.end) !== `@${toOptionId(area.name)}`
            ) {
               throw new Error('Area mention has an invalid text range.');
            }
            return {
               areaId: area._id,
               start: mention.start,
               end: mention.end,
               name: area.name,
               color: area.color,
            };
         })
      );

      const now = Date.now();
      const attention = input.attention ?? getProjectAttentionId(project);
      const updateId = await ctx.db.insert('projectUpdates', {
         projectId,
         health: input.health,
         attention,
         body: input.body,
         areaMentions,
         createdAt: now,
         updatedAt: now,
      });
      await ctx.db.patch(projectId, {
         health: input.health,
         healthSetAt: now,
         attention,
         updatedAt: now,
      });

      return serializeProjectUpdate(ctx, (await ctx.db.get(updateId))!);
   },
});

export const updateProjectUpdate = mutation({
   args: {
      updateId: v.string(),
      health: v.string(),
      attention: v.optional(v.string()),
      body: v.string(),
      areaMentions: v.optional(
         v.array(v.object({ areaId: v.string(), start: v.number(), end: v.number() }))
      ),
   },
   handler: async (ctx, input) => {
      const updateId = input.updateId as Id<'projectUpdates'>;
      const update = await ctx.db.get(updateId);
      if (!update) throw new Error('Project update does not exist.');

      const areaMentions = await Promise.all(
         (input.areaMentions ?? []).map(async (mention) => {
            const area = await ctx.db.get(mention.areaId as Id<'projectAreas'>);
            if (!area || area.projectId !== update.projectId) {
               throw new Error('Mentioned area does not belong to this project.');
            }
            if (
               mention.start < 0 ||
               mention.end <= mention.start ||
               mention.end > input.body.length ||
               input.body.slice(mention.start, mention.end) !== `@${toOptionId(area.name)}`
            ) {
               throw new Error('Area mention has an invalid text range.');
            }
            return {
               areaId: area._id,
               start: mention.start,
               end: mention.end,
               name: area.name,
               color: area.color,
            };
         })
      );

      const now = Date.now();
      await ctx.db.patch(updateId, {
         health: input.health,
         attention: input.attention ?? update.attention,
         body: input.body,
         areaMentions,
         updatedAt: now,
      });
      const latest = await getLatestProjectUpdate(ctx, update.projectId);
      if (latest && latest._id === updateId) {
         await ctx.db.patch(update.projectId, {
            health: input.health,
            ...(input.health !== update.health ? { healthSetAt: now } : {}),
            attention: input.attention ?? update.attention,
            updatedAt: now,
         });
      }

      return serializeProjectUpdate(ctx, (await ctx.db.get(updateId))!);
   },
});

export const createArea = mutation({
   args: { projectId: v.string(), name: v.string(), color: v.string() },
   handler: async (ctx, input) => {
      const projectId = input.projectId as Id<'projects'>;
      const project = await ctx.db.get(projectId);
      if (!project) {
         throw new Error('Project does not exist.');
      }

      const name = input.name.trim();
      if (!name) {
         throw new Error('Area name is required.');
      }

      const existingAreas = await ctx.db
         .query('projectAreas')
         .withIndex('by_project_position', (q) => q.eq('projectId', projectId))
         .collect();
      const now = Date.now();
      const areaId = await ctx.db.insert('projectAreas', {
         projectId,
         name,
         color: input.color,
         position: existingAreas.length,
         createdAt: now,
         updatedAt: now,
      });

      await ctx.db.patch(projectId, { updatedAt: now });
      return serializeProjectArea((await ctx.db.get(areaId))!);
   },
});

export const updateArea = mutation({
   args: { areaId: v.string(), name: v.string(), color: v.string() },
   handler: async (ctx, input) => {
      const areaId = input.areaId as Id<'projectAreas'>;
      const area = await ctx.db.get(areaId);
      if (!area) {
         throw new Error('Area not found.');
      }

      const name = input.name.trim();
      if (!name) {
         throw new Error('Area name is required.');
      }

      const now = Date.now();
      await Promise.all([
         ctx.db.patch(areaId, { name, color: input.color, updatedAt: now }),
         ctx.db.patch(area.projectId, { updatedAt: now }),
      ]);
      return serializeProjectArea((await ctx.db.get(areaId))!);
   },
});

export const deleteArea = mutation({
   args: { areaId: v.string() },
   handler: async (ctx, { areaId }) => {
      const id = areaId as Id<'projectAreas'>;
      const area = await ctx.db.get(id);
      if (!area) {
         return { ok: true };
      }

      const issues = await ctx.db
         .query('issues')
         .withIndex('by_project', (q) => q.eq('projectId', area.projectId))
         .collect();
      const now = Date.now();

      const issueUpdates = [];
      for (const issue of issues) {
         if (issue.areaId === id) {
            issueUpdates.push(ctx.db.patch(issue._id, { areaId: undefined, updatedAt: now }));
         }
      }
      await Promise.all(issueUpdates);
      await Promise.all([ctx.db.delete(id), ctx.db.patch(area.projectId, { updatedAt: now })]);

      return { ok: true };
   },
});

export const reorderAreas = mutation({
   args: { projectId: v.string(), areaIds: v.array(v.string()) },
   handler: async (ctx, { projectId, areaIds }) => {
      const id = projectId as Id<'projects'>;
      const project = await ctx.db.get(id);
      if (!project) {
         throw new Error('Project not found.');
      }

      const now = Date.now();
      await Promise.all(
         areaIds.map(async (areaId, position) => {
            const area = await ctx.db.get(areaId as Id<'projectAreas'>);
            if (area?.projectId === id) {
               await ctx.db.patch(area._id, { position, updatedAt: now });
            }
         })
      );
      await ctx.db.patch(id, { updatedAt: now });

      return { ok: true };
   },
});

export const createStatus = mutation({
   args: { name: v.string(), color: v.string() },
   handler: async (ctx, input) => saveOption(ctx, 'projectStatuses', input),
});

export const updateStatus = mutation({
   args: { id: v.string(), name: v.string(), color: v.string() },
   handler: async (ctx, input) => updateOption(ctx, 'projectStatuses', input),
});

export const deleteStatus = mutation({
   args: { id: v.string() },
   handler: async (ctx, { id }) => {
      await deleteOption(ctx, 'projectStatuses', id);
      return { ok: true };
   },
});

export const reorderStatuses = mutation({
   args: {
      ids: v.array(v.string()),
      view: v.union(v.literal('list'), v.literal('board')),
   },
   handler: async (ctx, { ids, view }) => {
      const now = Date.now();
      const defaults = new Map(defaultProjectStatuses.map((option) => [option.id, option]));
      await Promise.all(
         ids.map(async (id, position) => {
            const existing = await findOptionById(ctx, 'projectStatuses', id);
            if (existing?.deletedAt !== undefined) return;
            if (existing) {
               await ctx.db.patch(existing._id, {
                  listPosition: existing.listPosition ?? existing.position ?? position,
                  boardPosition:
                     existing.boardPosition ??
                     existing.listPosition ??
                     existing.position ??
                     position,
                  [view === 'list' ? 'listPosition' : 'boardPosition']: position,
                  updatedAt: now,
               });
               return;
            }

            const defaultOption = defaults.get(id);
            if (defaultOption) {
               await ctx.db.insert('projectStatuses', {
                  ...defaultOption,
                  [view === 'list' ? 'listPosition' : 'boardPosition']: position,
                  createdAt: now,
                  updatedAt: now,
               });
            }
         })
      );
      return { ok: true };
   },
});

export const createPriority = mutation({
   args: { name: v.string(), color: v.string() },
   handler: async (ctx, input) => saveOption(ctx, 'projectPriorities', input),
});

export const updatePriority = mutation({
   args: { id: v.string(), name: v.string(), color: v.string() },
   handler: async (ctx, input) => updateOption(ctx, 'projectPriorities', input),
});

export const deletePriority = mutation({
   args: { id: v.string() },
   handler: async (ctx, { id }) => {
      await deleteOption(ctx, 'projectPriorities', id);
      return { ok: true };
   },
});

export const reorderPriorities = mutation({
   args: {
      ids: v.array(v.string()),
      view: v.union(v.literal('list'), v.literal('board')),
   },
   handler: async (ctx, { ids, view }) => {
      const now = Date.now();
      const defaults = new Map(defaultProjectPriorities.map((option) => [option.id, option]));
      await Promise.all(
         ids.map(async (id, position) => {
            const existing = await findOptionById(ctx, 'projectPriorities', id);
            if (existing?.deletedAt !== undefined) return;
            if (existing) {
               await ctx.db.patch(existing._id, {
                  listPosition: existing.listPosition ?? existing.position ?? position,
                  boardPosition:
                     existing.boardPosition ??
                     existing.listPosition ??
                     existing.position ??
                     position,
                  [view === 'list' ? 'listPosition' : 'boardPosition']: position,
                  updatedAt: now,
               });
               return;
            }

            const defaultOption = defaults.get(id);
            if (defaultOption) {
               await ctx.db.insert('projectPriorities', {
                  ...defaultOption,
                  [view === 'list' ? 'listPosition' : 'boardPosition']: position,
                  createdAt: now,
                  updatedAt: now,
               });
            }
         })
      );
      return { ok: true };
   },
});

const cadenceArg = v.optional(v.union(v.number(), v.null()));

export const createAttention = mutation({
   args: { name: v.string(), color: v.string(), updateCadenceDays: cadenceArg },
   handler: async (ctx, input) => saveOption(ctx, 'projectAttentions', input),
});

export const updateAttention = mutation({
   args: { id: v.string(), name: v.string(), color: v.string(), updateCadenceDays: cadenceArg },
   handler: async (ctx, input) => updateOption(ctx, 'projectAttentions', input),
});

export const deleteAttention = mutation({
   args: { id: v.string() },
   handler: async (ctx, { id }) => {
      await deleteOption(ctx, 'projectAttentions', id);
      return { ok: true };
   },
});

export const reorderAttentions = mutation({
   args: {
      ids: v.array(v.string()),
      view: v.union(v.literal('list'), v.literal('board')),
   },
   handler: async (ctx, { ids, view }) => {
      const now = Date.now();
      const defaults = new Map(defaultProjectAttentions.map((option) => [option.id, option]));
      await Promise.all(
         ids.map(async (id, position) => {
            const existing = await findOptionById(ctx, 'projectAttentions', id);
            if (existing?.deletedAt !== undefined) return;
            if (existing) {
               await ctx.db.patch(existing._id, {
                  listPosition: existing.listPosition ?? existing.position ?? position,
                  boardPosition:
                     existing.boardPosition ??
                     existing.listPosition ??
                     existing.position ??
                     position,
                  [view === 'list' ? 'listPosition' : 'boardPosition']: position,
                  updatedAt: now,
               });
               return;
            }

            const defaultOption = defaults.get(id);
            if (defaultOption) {
               await ctx.db.insert('projectAttentions', {
                  ...defaultOption,
                  [view === 'list' ? 'listPosition' : 'boardPosition']: position,
                  createdAt: now,
                  updatedAt: now,
               });
            }
         })
      );
      return { ok: true };
   },
});

export const deleteProject = mutation({
   args: {
      projectId: v.string(),
      mode: v.union(v.literal('unlink'), v.literal('withIssues')),
   },
   handler: async (ctx, { projectId, mode }) => {
      const id = projectId as Id<'projects'>;
      const project = await ctx.db.get(id);
      if (!project) {
         throw new Error('Project not found.');
      }

      const [issues, updates, areas] = await Promise.all([
         ctx.db
            .query('issues')
            .withIndex('by_project', (q) => q.eq('projectId', id))
            .collect(),
         ctx.db
            .query('projectUpdates')
            .withIndex('by_project_createdAt', (q) => q.eq('projectId', id))
            .collect(),
         ctx.db
            .query('projectAreas')
            .withIndex('by_project', (q) => q.eq('projectId', id))
            .collect(),
      ]);

      if (mode === 'unlink') {
         await Promise.all(
            issues.map((issue) =>
               ctx.db.patch(issue._id, { projectId: undefined, areaId: undefined })
            )
         );
      } else {
         await Promise.all(issues.map((issue) => removeIssueCompletely(ctx, issue._id)));
      }

      await Promise.all(updates.map((update) => ctx.db.delete(update._id)));
      await Promise.all(areas.map((area) => ctx.db.delete(area._id)));
      await releaseProjectDocuments(ctx, id);
      await ctx.db.delete(id);

      return { ok: true };
   },
});
