'use client';

import { useMemo, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { DndProvider, useDragLayer } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { LazyMotion, domAnimation } from 'motion/react';
import * as m from 'motion/react-m';
import { toast } from 'sonner';
import type { Project } from '@/lib/models';
import type { ProjectOptionLike } from '@/lib/projects-presentation';
import type { ProjectDisplayProperty, ProjectBoardGroupBy } from '@/store/projects-view-store';
import { useProjectsViewStore } from '@/store/projects-view-store';
import { ProjectBoardCardPreview, ProjectDragType } from './project-board-card';
import { ProjectBoardColumn } from './project-board-column';
import { groupProjects } from './group-projects';
import { health as allHealth } from '@/lib/ui-catalog';
import { useProjectCommands } from '@/src/data/projects';

const prioritySortOrder: Record<string, number> = {
   'urgent': 0,
   'high': 1,
   'medium': 2,
   'low': 3,
   'no-priority': 4,
};

interface ProjectBoardProps {
   projects: Project[];
   statusOptions: ProjectOptionLike[];
   priorityOptions: ProjectOptionLike[];
   attentionOptions: ProjectOptionLike[];
}

export function ProjectBoard({
   projects,
   statusOptions,
   priorityOptions,
   attentionOptions,
}: ProjectBoardProps) {
   const { groupBy, showEmptyGroups, visibleProperties } = useProjectsViewStore();
   const navigate = useNavigate();
   const [projectOverrides, setProjectOverrides] = useState<Record<string, Partial<Project>>>({});
   const { updateProject } = useProjectCommands();
   const boardProjects = useMemo(
      () => projects.map((project) => ({ ...project, ...projectOverrides[project.id] })),
      [projectOverrides, projects]
   );

   const groups = useMemo(() => {
      // Within a board column, projects read best by priority unless priority is the column.
      const orderedProjects =
         groupBy === 'priority'
            ? boardProjects
            : boardProjects.toSorted(
                 (a, b) =>
                    (prioritySortOrder[a.priority.id] ?? 99) -
                    (prioritySortOrder[b.priority.id] ?? 99)
              );
      return groupProjects(
         orderedProjects,
         groupBy,
         { statusOptions, priorityOptions, attentionOptions },
         { position: 'boardPosition', showEmptyGroups }
      );
   }, [attentionOptions, boardProjects, groupBy, priorityOptions, showEmptyGroups, statusOptions]);

   const handleStatusChange = async (projectId: string, statusId: string) => {
      await updateLocalProjectField(projectId, 'status', statusId, 'Project status updated');
   };

   const handlePriorityChange = async (projectId: string, priorityId: string) => {
      await updateLocalProjectField(projectId, 'priority', priorityId, 'Project priority updated');
   };

   const handleAttentionChange = async (projectId: string, attentionId: string) => {
      await updateLocalProjectField(
         projectId,
         'attention',
         attentionId,
         'Project attention updated'
      );
   };

   const handleMoveProject = async (projectId: string, targetGroupId: string) => {
      const project = boardProjects.find((item) => item.id === projectId);
      if (!project) {
         return;
      }

      const field =
         groupBy === 'status'
            ? 'status'
            : groupBy === 'priority'
              ? 'priority'
              : groupBy === 'attention'
                ? 'attention'
                : 'health';
      const currentValue =
         field === 'status'
            ? project.status.id
            : field === 'priority'
              ? project.priority.id
              : field === 'attention'
                ? project.attention.id
                : project.health.id;

      if (currentValue === targetGroupId) {
         return;
      }

      await updateLocalProjectField(
         projectId,
         field,
         targetGroupId,
         field === 'status'
            ? 'Project status updated'
            : field === 'priority'
              ? 'Project priority updated'
              : field === 'attention'
                ? 'Project attention updated'
                : 'Project health updated'
      );
   };

   async function updateLocalProjectField(
      projectId: string,
      field: 'status' | 'priority' | 'health' | 'attention',
      value: string,
      successMessage: string
   ) {
      const project = boardProjects.find((item) => item.id === projectId);
      if (!project) {
         return;
      }

      const nextOverride: Partial<Project> =
         field === 'status'
            ? {
                 status: {
                    ...project.status,
                    id: value,
                    name:
                       statusOptions.find((option) => option.id === value)?.name ??
                       project.status.name,
                 },
              }
            : field === 'priority'
              ? {
                   priority: {
                      ...project.priority,
                      id: value,
                      name:
                         priorityOptions.find((option) => option.id === value)?.name ??
                         project.priority.name,
                   },
                }
              : field === 'health'
                ? {
                     health: allHealth.find((item) => item.id === value) ?? project.health,
                  }
                : {
                     attention: {
                        ...project.attention,
                        id: value,
                        name:
                           attentionOptions.find((option) => option.id === value)?.name ??
                           project.attention.name,
                        color:
                           attentionOptions.find((option) => option.id === value)?.color ??
                           project.attention.color,
                     },
                  };

      setProjectOverrides((overrides) => ({
         ...overrides,
         [projectId]: { ...overrides[projectId], ...nextOverride },
      }));

      try {
         await updateProject({
            projectId,
            ...(field === 'status'
               ? { status: value }
               : field === 'priority'
                 ? { priority: value }
                 : field === 'health'
                   ? { health: value }
                   : { attention: value }),
         });
         toast.success(successMessage);
      } catch (error) {
         console.error(`Failed to update project ${field}.`, error);
         toast.error(`Project ${field} could not be updated`);
      } finally {
         // The live query already reflects a successful write, so the optimistic copy can go.
         setProjectOverrides((overrides) =>
            Object.fromEntries(Object.entries(overrides).filter(([id]) => id !== projectId))
         );
      }
   }

   return (
      <LazyMotion features={domAnimation}>
         <DndProvider backend={HTML5Backend}>
            <ProjectBoardDragLayer groupBy={groupBy} visibleProperties={visibleProperties} />
            <div className="h-full w-full overflow-auto">
               <div className="flex h-full min-w-max gap-3 p-3">
                  {groups.map((group) => (
                     <ProjectBoardColumn
                        key={group.id}
                        group={group}
                        projects={group.projects}
                        groupBy={groupBy}
                        visibleProperties={visibleProperties}
                        statusOptions={statusOptions}
                        priorityOptions={priorityOptions}
                        attentionOptions={attentionOptions}
                        isReadOnly={false}
                        onOpenIssues={handleOpenIssues}
                        onStatusChange={handleStatusChange}
                        onPriorityChange={handlePriorityChange}
                        onAttentionChange={handleAttentionChange}
                        onMoveProject={handleMoveProject}
                     />
                  ))}
               </div>
            </div>
         </DndProvider>
      </LazyMotion>
   );

   function handleOpenIssues(project: Project) {
      void navigate({
         to: '/projects/$projectSlug',
         params: { projectSlug: project.slug ?? project.id },
      });
   }
}

function ProjectBoardDragLayer({
   groupBy,
   visibleProperties,
}: {
   groupBy: ProjectBoardGroupBy;
   visibleProperties: Record<ProjectDisplayProperty, boolean>;
}) {
   const { itemType, isDragging, item, currentOffset } = useDragLayer((monitor) => ({
      item: monitor.getItem() as Project,
      itemType: monitor.getItemType(),
      currentOffset: monitor.getSourceClientOffset(),
      isDragging: monitor.isDragging(),
   }));

   if (!isDragging || itemType !== ProjectDragType || !currentOffset) {
      return null;
   }

   return (
      <m.div
         className="fixed left-0 top-0 z-50 pointer-events-none"
         style={{
            transform: `translate(${currentOffset.x}px, ${currentOffset.y}px)`,
            width: '344px',
         }}
      >
         <ProjectBoardCardPreview
            project={item}
            groupBy={groupBy}
            visibleProperties={visibleProperties}
         />
      </m.div>
   );
}
