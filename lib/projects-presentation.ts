import { currentUser } from '@/lib/current-user';
import { getEffectiveProjectHealth } from '@/lib/project-health';
import type {
   ProjectAttention,
   ProjectIconType,
   ProjectSource,
   ProjectUpdateAreaMention,
   User,
} from '@/lib/models';
import {
   health,
   priorities,
   status,
   type Priority,
   type Project as PresentationProject,
   type Status,
} from '@/lib/ui-catalog';

export interface ProjectOptionLike {
   id: string;
   name: string;
   color: string;
   type?: 'unstarted' | 'started' | 'completed';
   position?: number;
   listPosition?: number;
   boardPosition?: number;
   updateCadenceDays?: number | null;
}

export interface ProjectLike {
   id: string;
   name: string;
   slug: string;
   key: string;
   source?: ProjectSource;
   externalUrl?: string | null;
   // Serialized projects store iconType as a plain schema string, so this
   // stays wide here and narrows to ProjectIconType at construction sites.
   iconType?: string;
   iconValue?: string;
   status: string;
   priority?: string;
   health?: PresentationProject['health']['id'];
   healthSetAt?: string | null;
   attention?: string;
   subtitle?: string | null;
   description?: string | null;
   targetDate?: string | null;
   latestUpdate?: {
      id: string;
      projectId: string;
      health: PresentationProject['health']['id'];
      attention: ProjectAttention;
      body: string;
      areaMentions: ProjectUpdateAreaMention[];
      createdAt: string;
      updatedAt: string;
   } | null;
   createdAt: string;
}

export type Project = PresentationProject;

const fallbackStatus = status.find((item) => item.id === 'backlog') ?? status[0];
const fallbackPriority = priorities.find((item) => item.id === 'no-priority') ?? priorities[0];
const fallbackAttention: ProjectAttention = {
   id: 'a-su-ritmo',
   name: 'A su ritmo',
   color: '#38bdf8',
};

const statusIconMap: Record<string, Status['icon']> = Object.fromEntries(
   status.map((item) => [item.id, item.icon])
);

const priorityIconMap: Record<string, Priority['icon']> = Object.fromEntries(
   priorities.map((item) => [item.id, item.icon])
);

const noUpdateHealth = health.find((item) => item.id === 'no-update') ?? health[0];

function resolveHealth(healthId: string) {
   return health.find((item) => item.id === healthId) ?? noUpdateHealth;
}

function resolveStatus(
   statusId: string,
   statusOptions?: ProjectOptionLike[]
): PresentationProject['status'] {
   const option = statusOptions?.find((item) => item.id === statusId);
   const fallback = status.find((item) => item.id === statusId) ?? fallbackStatus;

   return {
      id: statusId,
      name: option?.name ?? fallback.name,
      color: option?.color ?? fallback.color,
      icon: statusIconMap[statusId] ?? fallback.icon,
   };
}

function resolvePriority(
   priorityId: string | undefined,
   priorityOptions?: ProjectOptionLike[]
): PresentationProject['priority'] {
   const selectedPriorityId = priorityId ?? 'no-priority';
   const option = priorityOptions?.find((item) => item.id === selectedPriorityId);
   const fallback = priorities.find((item) => item.id === selectedPriorityId) ?? fallbackPriority;

   return {
      id: selectedPriorityId,
      name: option?.name ?? fallback.name,
      icon: priorityIconMap[selectedPriorityId] ?? fallback.icon,
   };
}

function resolveAttention(
   attentionId: string | undefined,
   attentionOptions?: ProjectOptionLike[]
): ProjectAttention {
   const selectedAttentionId = attentionId ?? fallbackAttention.id;
   const option = attentionOptions?.find((item) => item.id === selectedAttentionId);

   return {
      id: selectedAttentionId,
      name:
         option?.name ??
         (selectedAttentionId === fallbackAttention.id
            ? fallbackAttention.name
            : selectedAttentionId),
      color: option?.color ?? fallbackAttention.color,
   };
}

export const toPresentationProject = (
   project: ProjectLike,
   statusOptions?: ProjectOptionLike[],
   priorityOptions?: ProjectOptionLike[],
   attentionOptions?: ProjectOptionLike[],
   viewer: User = currentUser
): PresentationProject => {
   const resolvedStatus = resolveStatus(project.status, statusOptions);
   const attention = resolveAttention(project.attention, attentionOptions);
   const effectiveHealth = getEffectiveProjectHealth({
      declared: project.health ?? 'no-update',
      assessedAt: project.healthSetAt ?? project.latestUpdate?.createdAt ?? null,
      cadenceDays: attentionOptions?.find((option) => option.id === attention.id)
         ?.updateCadenceDays,
   });

   return {
      id: project.id,
      name: project.name,
      slug: project.slug,
      subtitle: project.subtitle ?? null,
      description: project.description ?? null,
      key: project.key,
      source: project.source ?? 'internal',
      externalUrl: project.externalUrl ?? null,
      iconConfig: {
         // Unknown serialized values render as the lucide glyph downstream.
         type: (project.iconType ?? 'lucide') as ProjectIconType,
         value: project.iconValue ?? 'box',
      },
      status: resolvedStatus,
      percentComplete: 0,
      startDate: project.createdAt,
      targetDate: project.targetDate ?? null,
      lead: viewer,
      priority: resolvePriority(project.priority, priorityOptions),
      attention,
      health: resolveHealth(effectiveHealth.health),
      staleHealth:
         effectiveHealth.isStale && effectiveHealth.daysSinceAssessment !== null
            ? {
                 declared: resolveHealth(effectiveHealth.declared),
                 daysSinceAssessment: effectiveHealth.daysSinceAssessment,
              }
            : null,
      latestUpdate: project.latestUpdate ?? null,
   };
};

// Explains a decayed health in one line, for tooltips and the health popover.
export function getStaleHealthLabel(project: PresentationProject): string | null {
   const stale = project.staleHealth;
   if (!stale) return null;
   const days = stale.daysSinceAssessment === 1 ? '1 day' : `${stale.daysSinceAssessment} days`;
   return `No update in ${days} · last reported ${stale.declared.name}`;
}
