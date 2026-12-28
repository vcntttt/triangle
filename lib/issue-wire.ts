import type { IssueListItem } from './db/issues';
import type { IssueEnvironment } from './issue-environment';

export interface NormalizedIssueProject {
   id: string;
   name: string;
   slug: string;
   key: string;
   iconType: string;
   iconValue: string;
   status: string;
   source?: 'internal' | 'external';
   externalUrl?: string | null;
   targetDate?: string | null;
   createdAt: string;
   updatedAt: string;
}

export interface NormalizedIssueArea {
   id: string;
   projectId: string;
   name: string;
   color: string;
   position: number;
   createdAt?: string;
   updatedAt?: string;
}

export interface NormalizedIssueLabel {
   id: string;
   name: string;
   color: string;
}

export interface NormalizedExternalIssue {
   id: string;
   identifier: string;
   title: string;
   status: string;
}

export interface NormalizedIssueRow {
   id: string;
   identifier: string;
   title: string;
   status: string;
   priority: string;
   environment?: IssueEnvironment;
   assigneeId?: string;
   humanAction?: string;
   rank: string;
   estimatedHours?: string;
   dueDate?: number;
   createdAt: number;
   updatedAt: number;
   lastActivityAt?: number;
   parentIssueId?: string;
   projectId?: string;
   areaId?: string;
   labelIds?: string[];
}

export interface NormalizedIssueBundle {
   defaultProjectId?: string;
   issues: NormalizedIssueRow[];
   projects: NormalizedIssueProject[];
   areas: NormalizedIssueArea[];
   labels: NormalizedIssueLabel[];
   // Each tuple is [blockerIssueId, blockedIssueId].
   relations: Array<[string, string]>;
   // Relation endpoints that live outside `issues` (e.g. cross-project blockers).
   externalIssues: NormalizedExternalIssue[];
}

const toIso = (ms: number) => new Date(ms).toISOString();

// Reconstructs the denormalized IssueListItem shape expected by web views from a
// compact normalized wire bundle (projects/areas/labels sent once, relations as ID pairs).
export function hydrateIssueList(bundle: NormalizedIssueBundle): IssueListItem[] {
   const projectById = new Map(
      bundle.projects.map((project) => [
         project.id,
         {
            id: project.id,
            name: project.name,
            slug: project.slug,
            key: project.key,
            iconType: project.iconType,
            iconValue: project.iconValue,
            status: project.status,
            subtitle: null,
            description: null,
            createdAt: project.createdAt,
            updatedAt: project.updatedAt,
         },
      ])
   );
   const areaById = new Map(bundle.areas.map((area) => [area.id, area]));
   const labelById = new Map(bundle.labels.map((label) => [label.id, label]));

   const itemMap = new Map<string, IssueListItem>();
   const summaryLookup = new Map<string, NormalizedExternalIssue>();

   for (const external of bundle.externalIssues) {
      summaryLookup.set(external.id, external);
   }

   for (const row of bundle.issues) {
      const resolvedProjectId = row.projectId ?? bundle.defaultProjectId;
      const item: IssueListItem = {
         id: row.id,
         identifier: row.identifier,
         title: row.title,
         description: null,
         status: row.status,
         priority: row.priority,
         environment: row.environment ?? 'development',
         assigneeId: row.assigneeId ?? null,
         humanAction: row.humanAction ?? null,
         rank: row.rank,
         estimatedHours: row.estimatedHours ?? null,
         dueDate: row.dueDate !== undefined ? toIso(row.dueDate) : null,
         createdAt: toIso(row.createdAt),
         updatedAt: toIso(row.updatedAt),
         ...(row.lastActivityAt !== undefined ? { lastActivityAt: toIso(row.lastActivityAt) } : {}),
         parentIssueId: row.parentIssueId ?? null,
         parentIssue: null,
         subissues: [],
         project: resolvedProjectId ? (projectById.get(resolvedProjectId) ?? null) : null,
         area: row.areaId ? (areaById.get(row.areaId) ?? null) : null,
         labels: (row.labelIds ?? []).flatMap((labelId) => {
            const label = labelById.get(labelId);
            return label ? [label] : [];
         }),
         blockedBy: [],
         blocks: [],
      };
      itemMap.set(row.id, item);
      summaryLookup.set(row.id, {
         id: row.id,
         identifier: row.identifier,
         title: row.title,
         status: row.status,
      });
   }

   for (const [blockerId, blockedId] of bundle.relations) {
      const blockedItem = itemMap.get(blockedId);
      const blockerSummary = summaryLookup.get(blockerId);
      if (blockedItem && blockerSummary) {
         blockedItem.blockedBy.push({ ...blockerSummary });
      }

      const blockerItem = itemMap.get(blockerId);
      const blockedSummary = summaryLookup.get(blockedId);
      if (blockerItem && blockedSummary) {
         blockerItem.blocks.push({ ...blockedSummary });
      }
   }

   for (const item of itemMap.values()) {
      if (!item.parentIssueId) continue;
      const parent = itemMap.get(item.parentIssueId);
      if (!parent) {
         item.parentIssueId = null;
         continue;
      }
      item.parentIssue = {
         id: parent.id,
         identifier: parent.identifier,
         title: parent.title,
      };
      parent.subissues.push({
         id: item.id,
         identifier: item.identifier,
         title: item.title,
         status: item.status,
         priority: item.priority,
         assigneeId: item.assigneeId,
         rank: item.rank,
      });
   }

   for (const item of itemMap.values()) {
      item.subissues.sort((left, right) => right.rank.localeCompare(left.rank));
   }

   return Array.from(itemMap.values());
}
