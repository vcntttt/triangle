import { createPatch } from 'diff';
import { describeModel, groupThreads, type AgentSource } from '../lib/authorship';
import type { ProjectHealthId } from '../lib/project-health';
import type { ExecutionPathComment } from './execution-path';

export interface CompactIssueRow {
   id?: string;
   identifier: string;
   title: string;
   status: string;
   priority: string;
   project: string | null;
   area: string | null;
   labels: string[];
   parent: string | null;
   blockedBy: string[];
   humanAction: string | null;
   dueDate: string | null;
   updatedAt: string;
}

export interface CompactProjectMeta {
   id: string;
   slug: string;
   key: string;
   name: string;
   status: string;
   priority: string;
   attention: string;
   health: ProjectHealthId;
   declaredHealth: ProjectHealthId;
   daysSinceHealthAssessment: number | null;
   healthIsStale: boolean;
   targetDate: string | null;
   latestUpdate: {
      health: ProjectHealthId;
      body: string;
      createdAt: string;
   } | null;
}

export interface AgentProjectView {
   projectSlug: string;
   project: CompactProjectMeta;
   areas: string[];
   counts: Record<string, number>;
   issues: CompactIssueRow[];
   omittedBacklog: number;
   omittedClosed: number;
}

export interface WorkspaceSnapshotView {
   issueStatuses: Array<{ id: string; type: 'unstarted' | 'started' | 'completed' }>;
   projectStatuses: string[];
   projectPriorities: string[];
   projectAttentions: Array<{ id: string; updateCadenceDays: number | null }>;
   labels: Array<{ id: string; name: string }>;
   projects: Array<
      CompactProjectMeta & {
         areas: Array<{ id: string; name: string }>;
      }
   >;
}

// Collapses newlines and tabs so user text with line breaks, tabs, pipes, or accents
// stays on one unambiguous row without losing characters.
export function sanitizeInline(value: string): string {
   return value
      .replace(/\r\n|\r|\n/g, ' ↵ ')
      .replace(/\t+/g, ' ')
      .trim();
}

function shortDate(iso: string | null | undefined): string {
   return iso ? iso.slice(0, 10) : '';
}

function formatAuthor(actorId: string, source?: AgentSource | null) {
   return source ? `${actorId} (${describeModel(source)})` : actorId;
}

// Answers go indented under the comment they reply to; the ID is what replyTo and resolve take.
function formatComments(comments: ExecutionPathComment[]) {
   const line = (comment: ExecutionPathComment) =>
      `- ${shortDate(comment.createdAt)} ${formatAuthor(comment.authorId, comment.source)}${comment.id ? ` [${comment.id}]` : ''}: ${comment.kind === 'triage-note' ? '[triage] ' : ''}${comment.resolved ? '[resolved] ' : ''}${comment.body.trim()}`;
   return groupThreads(comments).flatMap(({ root, replies }) => [
      line(root),
      ...replies.map((reply) => `  ${line(reply)}`),
   ]);
}

interface HistoryVersion {
   number: number;
   title: string;
   actorId: string;
   source: AgentSource | null;
   createdAt: number;
}

export function formatHistoryText(versions: HistoryVersion[]) {
   if (versions.length === 0) return 'No recorded versions yet.';
   return versions
      .map(({ number, actorId, source, createdAt, title }) =>
         [
            `v${number}`,
            new Date(createdAt).toISOString(),
            formatAuthor(actorId, source),
            source?.thread,
            sanitizeInline(title),
         ]
            .filter(Boolean)
            .join(' | ')
      )
      .join('\n');
}

export function formatVersionDiff(
   version: HistoryVersion & { body: string; previous: { title: string; body: string } | null }
) {
   const { previous } = version;
   const asText = ({ title, body }: { title: string; body: string }) => `# ${title}\n\n${body}\n`;
   const patch = createPatch('text', previous ? asText(previous) : '', asText(version), '', '', {
      context: 2,
   });
   // The first lines only repeat the file name.
   return `${formatHistoryText([version])}\n${patch.slice(patch.indexOf('@@'))}`;
}

function formatIssueLine(
   issue: CompactIssueRow,
   options: { includeProject?: boolean; includeStatus?: boolean } = {}
) {
   const tags: string[] = [];
   if (options.includeStatus) tags.push(issue.status);
   if (issue.priority && issue.priority !== 'no-priority') tags.push(issue.priority);
   if (options.includeProject && issue.project) tags.push(issue.project);
   if (issue.area) tags.push(`@${sanitizeInline(issue.area)}`);
   if (issue.labels.length > 0) tags.push(issue.labels.map(sanitizeInline).join(','));
   if (issue.parent) tags.push(`^${issue.parent}`);
   if (issue.blockedBy.length > 0) tags.push(`blocked:${issue.blockedBy.join(',')}`);
   if (issue.dueDate) tags.push(`due:${shortDate(issue.dueDate)}`);
   const meta = tags.length > 0 ? ` [${tags.join(' | ')}]` : '';
   const human = issue.humanAction ? ` -> TE TOCA: ${sanitizeInline(issue.humanAction)}` : '';
   return `${issue.identifier}\t${sanitizeInline(issue.title)}${meta}${human}`;
}

function formatHealthTag(
   project: Pick<
      CompactProjectMeta,
      'health' | 'declaredHealth' | 'daysSinceHealthAssessment' | 'healthIsStale'
   >
) {
   if (!project.healthIsStale) return `health:${project.health}`;
   const days =
      project.daysSinceHealthAssessment !== null ? `/${project.daysSinceHealthAssessment}d` : '';
   return `health:${project.health}(declared:${project.declaredHealth}${days})`;
}

export function formatCounts(counts: Record<string, number>): string {
   return Object.entries(counts)
      .filter(([, count]) => count > 0)
      .map(([status, count]) => `${status}:${count}`)
      .join(' ');
}

export function formatProjectViewText(view: AgentProjectView): string {
   const lines: string[] = [];
   const p = view.project;
   const parts = [
      `# ${sanitizeInline(p.name)} (${p.slug}, ${p.key})`,
      p.status,
      p.priority,
      p.attention,
      formatHealthTag(p),
   ];
   if (p.targetDate) parts.push(`target:${shortDate(p.targetDate)}`);
   lines.push(parts.join(' | '));
   if (view.areas.length > 0) {
      lines.push(`areas: ${view.areas.map(sanitizeInline).join(', ')}`);
   }
   lines.push(`counts: ${formatCounts(view.counts)}`);
   if (p.latestUpdate) {
      lines.push(
         `update (${shortDate(p.latestUpdate.createdAt)}, ${p.latestUpdate.health}): ${sanitizeInline(p.latestUpdate.body)}`
      );
   }

   const awaitingHuman = view.issues.filter((issue) => Boolean(issue.humanAction));
   if (awaitingHuman.length > 0) {
      lines.push(`## Te toca (${awaitingHuman.length})`);
      for (const issue of awaitingHuman) {
         lines.push(formatIssueLine(issue, { includeStatus: true }));
      }
   }

   const others = view.issues.filter((issue) => !issue.humanAction);
   const byStatus = new Map<string, CompactIssueRow[]>();
   for (const issue of others) {
      const bucket = byStatus.get(issue.status) ?? [];
      bucket.push(issue);
      byStatus.set(issue.status, bucket);
   }
   for (const [status, bucket] of byStatus.entries()) {
      lines.push(`## ${status} (${bucket.length})`);
      for (const issue of bucket) {
         lines.push(formatIssueLine(issue));
      }
   }

   const omitted: string[] = [];
   if (view.omittedBacklog > 0) {
      omitted.push(`${view.omittedBacklog} backlog (includeBacklog:true)`);
   }
   if (view.omittedClosed > 0) {
      omitted.push(`${view.omittedClosed} cerradas (includeClosed:true)`);
   }
   if (omitted.length > 0) {
      lines.push(`omitidas: ${omitted.join(', ')}`);
   }
   return lines.join('\n');
}

export function formatOneLineIssueConfirmation(issue: {
   identifier: string;
   title: string;
   status: string;
   humanAction: string | null;
}): string {
   const human = issue.humanAction ? `. Te toca: ${sanitizeInline(issue.humanAction)}` : '';
   return `${issue.identifier}: ${issue.status} — ${sanitizeInline(issue.title)}${human}`;
}

export function formatDocumentListText(
   documents: Array<{
      id: string;
      title: string;
      source: 'triangle' | 'repository';
      path: string | null;
      project: { slug: string; name: string } | null;
      updatedAt: number;
      excerpt?: string;
   }>
): string {
   if (documents.length === 0) return '0 documents.';
   const grouped = new Map<string, typeof documents>();
   for (const doc of documents) {
      const group = doc.project ? doc.project.slug : 'sin-proyecto';
      const bucket = grouped.get(group) ?? [];
      bucket.push(doc);
      grouped.set(group, bucket);
   }
   const lines: string[] = [];
   for (const [group, bucket] of grouped.entries()) {
      lines.push(`## ${group} (${bucket.length})`);
      for (const doc of bucket) {
         const source = doc.source === 'repository' ? 'repo' : 'tri';
         const path = doc.path ? ` (${doc.path})` : '';
         const excerpt = doc.excerpt ? ` — ${sanitizeInline(doc.excerpt)}` : '';
         lines.push(`${doc.id}\t[${source}] ${sanitizeInline(doc.title)}${path}${excerpt}`);
      }
   }
   return lines.join('\n');
}

export function formatWorkspaceText(snapshot: WorkspaceSnapshotView): string {
   const lines: string[] = [
      `issueStatuses: ${snapshot.issueStatuses.map((s) => `${s.id}(${s.type[0]})`).join(', ')}`,
      `projectStatuses: ${snapshot.projectStatuses.join(', ')}`,
      `priorities: ${snapshot.projectPriorities.join(', ')}`,
      `attentions: ${snapshot.projectAttentions.map((a) => (a.updateCadenceDays ? `${a.id}(${a.updateCadenceDays}d)` : a.id)).join(', ')}`,
      `labels: ${snapshot.labels.map((label) => sanitizeInline(label.name)).join(', ')}`,
      `## Projects (${snapshot.projects.length})`,
   ];
   for (const project of snapshot.projects) {
      const meta = [
         project.status,
         project.priority !== 'no-priority' ? project.priority : '',
         project.attention,
         formatHealthTag(project),
      ]
         .filter(Boolean)
         .join(' | ');
      const areas =
         project.areas.length > 0
            ? ` | areas:${project.areas.map((area) => sanitizeInline(area.name)).join(',')}`
            : '';
      const update = project.latestUpdate
         ? ` | update(${shortDate(project.latestUpdate.createdAt)}): ${sanitizeInline(project.latestUpdate.body).slice(0, 140)}${sanitizeInline(project.latestUpdate.body).length > 140 ? '…' : ''}`
         : '';
      lines.push(
         `${project.slug} (${project.key}, ${sanitizeInline(project.name)}) [${meta}]${areas}${update}`
      );
   }
   return lines.join('\n');
}

export function formatIssueListText(issues: CompactIssueRow[], includeProject = true): string {
   if (issues.length === 0) return '0 issues.';
   const byStatus = new Map<string, CompactIssueRow[]>();
   for (const issue of issues) {
      const bucket = byStatus.get(issue.status) ?? [];
      bucket.push(issue);
      byStatus.set(issue.status, bucket);
   }
   const lines: string[] = [];
   for (const [status, bucket] of byStatus.entries()) {
      lines.push(`## ${status} (${bucket.length})`);
      for (const issue of bucket) {
         lines.push(formatIssueLine(issue, { includeProject }));
      }
   }
   return lines.join('\n');
}

// Excludes closed rows by default only on unfiltered browses; text search (`query`), explicit
// `statuses`, or date windows include closed issues so duplicate checks never miss them.
export function shouldDefaultExcludeClosed(input: {
   excludeClosed?: boolean;
   query?: string;
   statuses?: string[];
   updatedAfter?: string;
   updatedBefore?: string;
}): boolean {
   return (
      input.excludeClosed ??
      (input.query === undefined &&
         input.statuses === undefined &&
         input.updatedAfter === undefined &&
         input.updatedBefore === undefined)
   );
}

// Keeps content[0] a pure JSON array for scripts (e.g. morning-brief.py) while surfacing
// any omitted closed count visibly in content[1] (or as the last line in text mode).
export function buildIssueListContent(
   rows: CompactIssueRow[],
   options: { format?: 'text' | 'json'; includeProject: boolean; omittedClosed: number }
): Array<{ type: 'text'; text: string }> {
   const note =
      options.omittedClosed > 0
         ? `omitidas: ${options.omittedClosed} cerradas (excludeClosed:false)`
         : null;
   if (options.format === 'text') {
      const body = formatIssueListText(rows, options.includeProject);
      return [{ type: 'text', text: note ? `${body}\n${note}` : body }];
   }
   const blocks: Array<{ type: 'text'; text: string }> = [
      { type: 'text', text: JSON.stringify(toSparseIssueJson(rows)) },
   ];
   if (note) blocks.push({ type: 'text', text: note });
   return blocks;
}

// Sparse JSON preserving every key read by morning-brief.py (identifier, title, status, priority, blockedBy)
// and dropping opaque Convex IDs, null fields, and empty arrays.
export function toSparseIssueJson(issues: CompactIssueRow[]) {
   return issues.map((issue) => {
      const row: Record<string, unknown> = {
         identifier: issue.identifier,
         title: issue.title,
         status: issue.status,
         priority: issue.priority,
         updatedAt: shortDate(issue.updatedAt),
      };
      if (issue.project) row.project = issue.project;
      if (issue.area) row.area = issue.area;
      if (issue.labels.length > 0) row.labels = issue.labels;
      if (issue.parent) row.parent = issue.parent;
      if (issue.blockedBy.length > 0) row.blockedBy = issue.blockedBy;
      if (issue.humanAction) row.humanAction = issue.humanAction;
      if (issue.dueDate) row.dueDate = shortDate(issue.dueDate);
      return row;
   });
}

// Preserves the exact shape read by morning-brief.py (`projects[].id`, `name`, `attention`,
// `status`, `latestUpdate.body`) while dropping UI-only fields and option catalogs.
export function toCompactListProjectsJson(projects: CompactProjectMeta[]) {
   return {
      projects: projects.map((project) => {
         const entry: Record<string, unknown> = {
            id: project.id,
            slug: project.slug,
            key: project.key,
            name: project.name,
            status: project.status,
            priority: project.priority,
            attention: project.attention,
            health: project.health,
         };
         if (project.healthIsStale) {
            entry.declaredHealth = project.declaredHealth;
            entry.daysSinceHealthAssessment = project.daysSinceHealthAssessment;
            entry.healthIsStale = true;
         }
         if (project.targetDate) entry.targetDate = shortDate(project.targetDate);
         if (project.latestUpdate) {
            entry.latestUpdate = {
               health: project.latestUpdate.health,
               createdAt: shortDate(project.latestUpdate.createdAt),
               body: project.latestUpdate.body,
            };
         }
         return entry;
      }),
   };
}

export function formatIssueDetailText(
   issue: {
      identifier: string;
      title: string;
      description: string | null;
      status: string;
      priority: string;
      environment?: string;
      humanAction: string | null;
      resolution?: string | null;
      estimatedHours?: string | null;
      dueDate?: string | null;
      updatedAt: string;
      project: { slug: string; name: string } | null;
      area: { name: string } | null;
      labels: Array<{ name: string }>;
      parentIssue: { identifier: string; title: string } | null;
      subissues: Array<{ identifier: string; status: string; title: string }>;
      blockedBy: Array<{ identifier: string; status: string; title: string }>;
      blocks: Array<{ identifier: string; status: string; title: string }>;
      comments: ExecutionPathComment[];
      artifacts: Array<{ kind: string; title: string; url: string; description: string | null }>;
      documents: Array<{ id: string; title: string; path: string | null }>;
      attachments: Array<{ fileName: string; url: string | null }>;
      activity: Array<{
         actorId: string;
         source?: AgentSource | null;
         message: string;
         fromValue: string | null;
         toValue: string | null;
         createdAt: string;
      }>;
   },
   includeActivity = false
): string {
   const header = [
      `# ${issue.identifier}: ${sanitizeInline(issue.title)}`,
      issue.status,
      issue.priority,
      issue.project ? issue.project.slug : '',
      issue.area ? `@${sanitizeInline(issue.area.name)}` : '',
      `updated:${shortDate(issue.updatedAt)}`,
   ]
      .filter(Boolean)
      .join(' | ');
   const lines: string[] = [header];

   const meta: string[] = [];
   if (issue.labels.length > 0)
      meta.push(`labels: ${issue.labels.map((l) => sanitizeInline(l.name)).join(', ')}`);
   if (issue.dueDate) meta.push(`due: ${shortDate(issue.dueDate)}`);
   if (issue.estimatedHours) meta.push(`est: ${issue.estimatedHours}h`);
   if (issue.parentIssue)
      meta.push(
         `parent: ${issue.parentIssue.identifier} (${sanitizeInline(issue.parentIssue.title)})`
      );
   if (meta.length > 0) lines.push(meta.join(' | '));
   if (issue.humanAction) lines.push(`TE TOCA: ${sanitizeInline(issue.humanAction)}`);
   if (issue.blockedBy.length > 0) {
      lines.push(
         `blockedBy: ${issue.blockedBy.map((b) => `${b.identifier}(${b.status}) ${sanitizeInline(b.title)}`).join('; ')}`
      );
   }
   if (issue.blocks.length > 0) {
      lines.push(
         `blocks: ${issue.blocks.map((b) => `${b.identifier}(${b.status}) ${sanitizeInline(b.title)}`).join('; ')}`
      );
   }
   if (issue.subissues.length > 0) {
      lines.push(`## Subissues (${issue.subissues.length})`);
      for (const sub of issue.subissues) {
         lines.push(`${sub.identifier} [${sub.status}] ${sanitizeInline(sub.title)}`);
      }
   }
   if (issue.description) {
      lines.push('## Description', issue.description.trim());
   }
   if (issue.resolution) {
      lines.push('## Resolution', issue.resolution.trim());
   }
   if (issue.comments.length > 0) {
      lines.push(`## Comments (${issue.comments.length})`);
      lines.push(...formatComments(issue.comments));
   }
   if (issue.artifacts.length > 0) {
      lines.push(`## Artifacts (${issue.artifacts.length})`);
      for (const artifact of issue.artifacts) {
         const desc = artifact.description ? ` — ${sanitizeInline(artifact.description)}` : '';
         lines.push(
            `- [${artifact.kind}] ${sanitizeInline(artifact.title)}: ${artifact.url}${desc}`
         );
      }
   }
   if (issue.documents.length > 0) {
      lines.push(`## Documents (${issue.documents.length})`);
      for (const doc of issue.documents) {
         lines.push(`- ${doc.id}: ${sanitizeInline(doc.title)}${doc.path ? ` (${doc.path})` : ''}`);
      }
   }
   if (issue.attachments.length > 0) {
      lines.push(
         `attachments: ${issue.attachments.map((a) => `${sanitizeInline(a.fileName)}${a.url ? ` (${a.url})` : ''}`).join(', ')}`
      );
   }
   if (includeActivity && issue.activity.length > 0) {
      lines.push(`## Activity (${issue.activity.length})`);
      for (const event of issue.activity) {
         const change =
            event.fromValue || event.toValue
               ? ` (${event.fromValue ?? '-'} -> ${event.toValue ?? '-'})`
               : '';
         lines.push(
            `- ${shortDate(event.createdAt)} ${formatAuthor(event.actorId, event.source)} ${event.message}${change}`
         );
      }
   }
   return lines.join('\n');
}

export function formatExecutionPathText(path: {
   objectives: Array<{ identifier: string; title: string; status: string }>;
   summary: string;
   readyNow: Array<{ identifier: string; title: string; priority: string }>;
   recommendedStages: string[][];
   issues: Array<{
      identifier: string;
      title: string;
      description: string | null;
      status: string;
      priority: string;
      humanAction?: string | null;
      resolution?: string | null;
      state: string;
      objective: boolean;
      reason: string;
      project: { slug: string } | null;
      area: { name: string } | null;
      labels: Array<{ name: string }>;
      parentIssue: { identifier: string } | null;
      subissues: Array<{ identifier: string; status: string }>;
      pendingBlockers: Array<{ identifier: string; status: string }>;
      unlocks: Array<{ identifier: string }>;
      comments?: ExecutionPathComment[];
      artifacts?: Array<{ kind: string; title: string; url: string; description: string | null }>;
      documents?: Array<{ id: string; title: string; path: string | null }>;
   }>;
   diagnostics: { warning: string; issueIds: string[] } | null;
}): string {
   const lines: string[] = [
      `objectives: ${path.objectives.map((o) => `${o.identifier}(${o.status})`).join(', ')}`,
      `summary: ${path.summary}`,
   ];
   if (path.readyNow.length > 0) {
      lines.push(
         `readyNow: ${path.readyNow.map((r) => `${r.identifier}[${r.priority}] ${sanitizeInline(r.title)}`).join(' ; ')}`
      );
   }
   if (path.recommendedStages.length > 0) {
      lines.push(`stages: ${path.recommendedStages.map((stage) => stage.join(',')).join(' -> ')}`);
   }
   if (path.diagnostics) {
      lines.push(`warning: ${path.diagnostics.warning} (${path.diagnostics.issueIds.join(', ')})`);
   }
   for (const issue of path.issues) {
      const tags = [
         issue.state,
         issue.objective ? 'objective' : '',
         issue.status,
         issue.priority !== 'no-priority' ? issue.priority : '',
         issue.project ? issue.project.slug : '',
         issue.area ? `@${sanitizeInline(issue.area.name)}` : '',
         issue.labels.length > 0 ? issue.labels.map((l) => sanitizeInline(l.name)).join(',') : '',
         issue.parentIssue ? `^${issue.parentIssue.identifier}` : '',
         issue.pendingBlockers.length > 0
            ? `blocked:${issue.pendingBlockers.map((b) => `${b.identifier}(${b.status})`).join(',')}`
            : '',
         issue.unlocks.length > 0
            ? `unlocks:${issue.unlocks.map((u) => u.identifier).join(',')}`
            : '',
      ].filter(Boolean);
      lines.push(`## ${issue.identifier} [${tags.join(' | ')}] ${sanitizeInline(issue.title)}`);
      if (issue.humanAction) {
         lines.push(`TE TOCA: ${sanitizeInline(issue.humanAction)}`);
      }
      if (issue.subissues.length > 0) {
         lines.push(
            `subissues: ${issue.subissues.map((s) => `${s.identifier}(${s.status})`).join(', ')}`
         );
      }
      if (issue.description) {
         lines.push(issue.description.trim());
      }
      if (issue.resolution) {
         lines.push(`### Resolution`, issue.resolution.trim());
      }
      if (issue.comments && issue.comments.length > 0) {
         lines.push(`### Comments (${issue.comments.length})`);
         lines.push(...formatComments(issue.comments));
      }
      if (issue.artifacts && issue.artifacts.length > 0) {
         lines.push(`### Artifacts (${issue.artifacts.length})`);
         for (const artifact of issue.artifacts) {
            const desc = artifact.description ? ` — ${sanitizeInline(artifact.description)}` : '';
            lines.push(
               `- [${artifact.kind}] ${sanitizeInline(artifact.title)}: ${artifact.url}${desc}`
            );
         }
      }
      if (issue.documents && issue.documents.length > 0) {
         lines.push(`### Documents (${issue.documents.length})`);
         for (const doc of issue.documents) {
            lines.push(
               `- ${doc.id}: ${sanitizeInline(doc.title)}${doc.path ? ` (${doc.path})` : ''}`
            );
         }
      }
   }
   return lines.join('\n');
}
