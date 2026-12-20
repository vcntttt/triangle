import type { ComponentType, SVGProps } from 'react';
import { CircleDashed } from 'lucide-react';
import type { Project } from '@/lib/models';
import type { ProjectOptionLike } from '@/lib/projects-presentation';
import { health as allHealth, priorities, status as allStatuses } from '@/lib/ui-catalog';
import type { ProjectBoardGroupBy } from '@/store/projects-view-store';
import { NoUpdateIcon, projectHealthIconMap } from './project-health-icon';

export interface ProjectGroup {
   id: string;
   name: string;
   color: string;
   icon: ComponentType<SVGProps<SVGSVGElement>>;
}

export interface ProjectGroupOptions {
   statusOptions: ProjectOptionLike[];
   priorityOptions: ProjectOptionLike[];
   attentionOptions: ProjectOptionLike[];
}

const statusIconMap = Object.fromEntries(allStatuses.map((item) => [item.id, item.icon]));
const priorityIconMap = Object.fromEntries(priorities.map((item) => [item.id, item.icon]));

export function getProjectGroupId(project: Project, groupBy: ProjectBoardGroupBy) {
   if (groupBy === 'status') return project.status.id;
   if (groupBy === 'priority') return project.priority.id;
   if (groupBy === 'attention') return project.attention.id;
   return project.health.id;
}

function toOrderedGroups(
   options: ProjectOptionLike[],
   position: 'listPosition' | 'boardPosition',
   iconFor: (id: string) => ProjectGroup['icon']
): ProjectGroup[] {
   return options
      .toSorted((a, b) => (a[position] ?? 0) - (b[position] ?? 0))
      .map((option) => ({
         id: option.id,
         name: option.name,
         color: option.color,
         icon: iconFor(option.id),
      }));
}

// The list orders groups by each option's list position and the board by its board position.
export function getProjectGroupDefinitions(
   groupBy: ProjectBoardGroupBy,
   { statusOptions, priorityOptions, attentionOptions }: ProjectGroupOptions,
   position: 'listPosition' | 'boardPosition'
): ProjectGroup[] {
   if (groupBy === 'status') {
      return toOrderedGroups(
         statusOptions,
         position,
         (id) => statusIconMap[id] ?? allStatuses[0].icon
      );
   }
   if (groupBy === 'priority') {
      return toOrderedGroups(
         priorityOptions,
         position,
         (id) => priorityIconMap[id] ?? priorities[0].icon
      );
   }
   if (groupBy === 'attention') {
      return toOrderedGroups(attentionOptions, position, () => CircleDashed);
   }
   return allHealth.map((option) => ({
      id: option.id,
      name: option.name,
      color: option.color,
      icon: projectHealthIconMap[option.id] ?? NoUpdateIcon,
   }));
}

// Splits projects into their groups, keeping each group's input order. Projects whose value
// has no option get a group of their own at the end, so none disappear from the view.
export function groupProjects(
   projects: Project[],
   groupBy: ProjectBoardGroupBy,
   options: ProjectGroupOptions,
   {
      position,
      showEmptyGroups,
   }: { position: 'listPosition' | 'boardPosition'; showEmptyGroups: boolean }
) {
   const definitions = getProjectGroupDefinitions(groupBy, options, position);
   const grouped = new Map<string, Project[]>(definitions.map((group) => [group.id, []]));

   for (const project of projects) {
      const groupId = getProjectGroupId(project, groupBy);
      const group = grouped.get(groupId);
      if (group) group.push(project);
      else grouped.set(groupId, [project]);
   }

   const knownIds = new Set(definitions.map((group) => group.id));
   const orphanGroups: ProjectGroup[] = [...grouped.keys()]
      .filter((id) => !knownIds.has(id))
      .map((id) => ({ id, name: id, color: '#94a3b8', icon: CircleDashed }));

   return [...definitions, ...orphanGroups].flatMap((group) => {
      const groupProjects = grouped.get(group.id) ?? [];
      return showEmptyGroups || groupProjects.length > 0
         ? [{ ...group, projects: groupProjects }]
         : [];
   });
}
