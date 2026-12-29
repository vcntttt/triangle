import { v } from 'convex/values';
import type { Doc } from './_generated/dataModel';
import type { MutationCtx } from './_generated/server';
import { appendReport, reportText, reportWeek } from '../lib/agent-report';
import { authorOf, mutation, type AuthoredCtx } from './authorship';
import { listIssueStatusOptions } from './issueStatusOptions';
import { recordIssueActivity, transitionIssueStatus } from './issues';
import { getProjectAttentionId, listOptions, toProjectHealth } from './projects';

const reportArgs = {
   target: v.string(),
   summary: v.string(),
   status: v.optional(v.string()),
   humanAction: v.optional(v.union(v.string(), v.null())),
   links: v.optional(v.array(v.string())),
   health: v.optional(v.string()),
};

interface Report {
   text: string;
   status?: string;
   humanAction?: string | null;
   health?: string;
}

function assertStatus(status: string | undefined, options: Array<{ id: string }>) {
   if (status === undefined || options.some((option) => option.id === status)) return;
   throw new Error(
      `Unknown status "${status}". Use one of: ${options.map((option) => option.id).join(', ')}.`
   );
}

async function findProject(ctx: MutationCtx, target: string) {
   const wanted = target.toLowerCase();
   const projects = await ctx.db.query('projects').collect();
   return projects.find((project) =>
      [project._id, project.slug, project.key, project.name].some(
         (value) => value.toLowerCase() === wanted
      )
   );
}

async function reportIssue(ctx: AuthoredCtx, issue: Doc<'issues'>, report: Report) {
   if (report.health) throw new Error('Health belongs to a project report, not to an issue.');
   const options = await listIssueStatusOptions(ctx);
   assertStatus(report.status, options);
   const status = report.status ?? issue.status;
   const completes = options.some((option) => option.id === status && option.type === 'completed');
   const pendingAction =
      report.humanAction === undefined ? issue.humanAction : report.humanAction?.trim();
   if (completes && pendingAction) {
      throw new Error(
         `${issue.identifier} still waits for the human: "${pendingAction}". Leave it in technical-review, or pass humanAction null if they already did it.`
      );
   }

   const now = Date.now();
   const patch = {
      humanAction: pendingAction || undefined,
      ...(completes ? { resolution: report.text, resolvedAt: now } : {}),
   };
   if (status === issue.status) {
      await ctx.db.patch(issue._id, { ...patch, updatedAt: now });
   } else {
      await transitionIssueStatus(ctx, issue, status, now, { patch });
   }

   if (patch.humanAction !== issue.humanAction) {
      await recordIssueActivity(ctx, {
         issueId: issue._id,
         type: 'human_action_changed',
         message: 'changed «Te toca»',
         fromValue: issue.humanAction,
         toValue: patch.humanAction,
         createdAt: now,
      });
   }

   const latestComment = await ctx.db
      .query('issueComments')
      .withIndex('by_issue_createdAt', (q) => q.eq('issueId', issue._id))
      .order('desc')
      .first();
   if (latestComment?.body !== report.text) {
      const { actorId, source } = authorOf(ctx);
      await ctx.db.insert('issueComments', {
         issueId: issue._id,
         body: report.text,
         kind: 'comment',
         authorId: actorId,
         source,
         createdAt: now,
         updatedAt: now,
      });
   }
   return `${issue.identifier}: ${status}${pendingAction ? `. Te toca: ${pendingAction}` : ''}`;
}

async function reportProject(ctx: MutationCtx, project: Doc<'projects'>, report: Report) {
   if (report.humanAction) {
      throw new Error(
         'Only an issue can wait for the human. Create it with triangle_create_issue and its humanAction.'
      );
   }
   assertStatus(report.status, await listOptions(ctx, 'projectStatuses'));

   const now = Date.now();
   const week = reportWeek(now);
   const update = await ctx.db
      .query('projectUpdates')
      .withIndex('by_project_reportWeek', (q) =>
         q.eq('projectId', project._id).eq('reportWeek', week)
      )
      .first();
   const health = toProjectHealth(report.health ?? project.health ?? 'no-update');
   const body = appendReport(update?.body ?? '', report.text, now);
   if (update) {
      await ctx.db.patch(update._id, { body, health, updatedAt: now });
   } else {
      await ctx.db.insert('projectUpdates', {
         projectId: project._id,
         health,
         attention: getProjectAttentionId(project),
         body,
         areaMentions: [],
         reportWeek: week,
         createdAt: now,
         updatedAt: now,
      });
   }
   // A report is news from the project, so it restarts the decay clock of the declared health.
   await ctx.db.patch(project._id, {
      health,
      healthSetAt: now,
      ...(report.status ? { status: report.status } : {}),
      updatedAt: now,
   });
   return `${project.slug}: anotado en la semana del ${week}`;
}

// The one write an agent needs when it finishes, blocks or hands work over. Returns one line.
export const create = mutation({
   args: reportArgs,
   handler: async (ctx, { target: rawTarget, summary, links, ...input }) => {
      const target = rawTarget.trim();
      const report = { ...input, text: reportText(summary, links) };
      const issue = await ctx.db
         .query('issues')
         .withIndex('by_identifier', (q) => q.eq('identifier', target.toUpperCase()))
         .unique();
      if (issue) return reportIssue(ctx, issue, report);
      const project = await findProject(ctx, target);
      if (project) return reportProject(ctx, project, report);
      throw new Error(`No issue or project matches "${target}".`);
   },
});
