'use client';

import { useMemo, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { Activity, Hand, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { IssueRowContextMenu } from '@/components/common/issues/issue-context-menu';
import { IssuesDataProvider } from '@/components/common/issues/issues-data-context';
import { IssuesPriorityProvider } from '@/components/common/issues/issues-priority-context';
import { IssuesStatusProvider } from '@/components/common/issues/issues-status-context';
import { CreateProjectUpdateDialog } from '@/components/common/projects/create-project-update-dialog';
import { DeleteProjectDialog } from '@/components/common/projects/delete-project-dialog';
import { ProjectContextMenu } from '@/components/common/projects/project-context-menu';
import { ProjectHealthIcon } from '@/components/common/projects/project-health-icon';
import { ProjectIconGlyph } from '@/components/common/projects/project-icon';
import { ProjectUpdateContextMenu } from '@/components/common/projects/project-update-context-menu';
import { ProjectUpdateMentionText } from '@/components/common/projects/project-update-mention-text';
import type { FunctionReturnType } from 'convex/server';
import { api } from '@convex/_generated/api';
import { viewerProfileToUser } from '@/lib/current-user';
import type { IssueListItem } from '@/lib/db/issues';
import { isResolvedIssueStatus } from '@/lib/issue-status';
import { toPresentationIssue } from '@/lib/issues-presentation';
import type { Health, ProjectTimelineUpdate } from '@/lib/models';
import { toPresentationProject, type ProjectOptionLike } from '@/lib/projects-presentation';
import { priorities, status as statusCatalog } from '@/lib/ui-catalog';
import { cn } from '@/lib/utils';
import { useProjectCommands } from '@/src/data/projects';
import { useViewerCommands, useViewerPreferences, useViewerProfile } from '@/src/data/viewer';
import { useCreateIssueStore } from '@/store/create-issue-store';

const statusOrder: Record<string, number> = {
   'in-progress': 0,
   'technical-review': 1,
   'to-do': 2,
   'paused': 3,
   'backlog': 4,
};

const priorityOrder: Record<string, number> = {
   'urgent': 0,
   'high': 1,
   'medium': 2,
   'low': 3,
   'no-priority': 4,
};

const healthLabel: Record<Health['id'], string> = {
   'no-update': 'No update',
   'off-track': 'Off track',
   'on-track': 'On track',
   'at-risk': 'At risk',
};

const healthColor: Record<Health['id'], string> = {
   'no-update': 'text-muted-foreground',
   'off-track': 'text-red-500',
   'on-track': 'text-green-500',
   'at-risk': 'text-amber-500',
};

const shortDateFormatter = new Intl.DateTimeFormat('es-CL', {
   timeZone: 'America/Santiago',
   month: 'short',
   day: 'numeric',
});

function formatShortDate(iso: string): string {
   return shortDateFormatter.format(new Date(iso));
}

function HealthBadge({ health }: { health: Health['id'] }) {
   return (
      <span className={cn('inline-flex items-center gap-1.5 text-xs', healthColor[health])}>
         <ProjectHealthIcon health={health} />
         <span>{healthLabel[health]}</span>
      </span>
   );
}

type HomeProjectItem = FunctionReturnType<typeof api.projects.page>['projects'][number];

interface WorkspaceHomeProps {
   issues: IssueListItem[];
   issueStatuses: ProjectOptionLike[];
   issuePriorities: ProjectOptionLike[];
   projects: HomeProjectItem[];
   projectStatuses: ProjectOptionLike[];
   projectPriorities: ProjectOptionLike[];
   projectAttentions: ProjectOptionLike[];
   updates: ProjectTimelineUpdate[];
}

export function WorkspaceHome({
   issues,
   issueStatuses,
   issuePriorities,
   projects,
   projectStatuses,
   projectPriorities,
   projectAttentions,
   updates,
}: WorkspaceHomeProps) {
   const openCreateIssue = useCreateIssueStore((state) => state.openModal);
   const viewer = viewerProfileToUser(useViewerProfile());

   const hydratedIssues = useMemo(
      () =>
         issues.map((issue) => toPresentationIssue(issue, issueStatuses, viewer, issuePriorities)),
      [issuePriorities, issueStatuses, issues, viewer]
   );

   const openIssues = useMemo(
      () => issues.filter((issue) => !isResolvedIssueStatus(issue.status)),
      [issues]
   );

   const humanActionIssues = useMemo(
      () =>
         openIssues
            .filter((issue) => issue.humanAction)
            .toSorted(
               (left, right) =>
                  (priorityOrder[left.priority] ?? 99) - (priorityOrder[right.priority] ?? 99) ||
                  right.updatedAt.localeCompare(left.updatedAt)
            ),
      [openIssues]
   );

   const inProgressCount = useMemo(
      () =>
         openIssues.filter(
            (issue) => issue.status === 'in-progress' || issue.status === 'technical-review'
         ).length,
      [openIssues]
   );

   const focusIssues = useMemo(() => {
      const remaining = openIssues.filter((issue) => !issue.humanAction);
      const candidates = remaining.filter(
         (issue) =>
            issue.status === 'in-progress' ||
            issue.status === 'technical-review' ||
            issue.priority === 'urgent' ||
            issue.priority === 'high'
      );
      const source = candidates.length > 0 ? candidates : remaining;
      return source
         .slice()
         .sort((left, right) => {
            const statusDiff = (statusOrder[left.status] ?? 99) - (statusOrder[right.status] ?? 99);
            if (statusDiff !== 0) return statusDiff;
            const priorityDiff =
               (priorityOrder[left.priority] ?? 99) - (priorityOrder[right.priority] ?? 99);
            if (priorityDiff !== 0) return priorityDiff;
            return right.updatedAt.localeCompare(left.updatedAt);
         })
         .slice(0, 8);
   }, [openIssues]);

   const internalProjects = useMemo(
      () => projects.filter((project) => project.source !== 'external'),
      [projects]
   );

   const focusedProjectsCount = useMemo(
      () => internalProjects.filter((project) => project.attention === 'en-foco').length,
      [internalProjects]
   );

   const activeProjects = useMemo(() => {
      const focused = internalProjects.filter((project) => project.attention === 'en-foco');
      const source = focused.length > 0 ? focused : internalProjects;
      return source
         .slice()
         .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
         .slice(0, 6);
   }, [internalProjects]);

   const openCountByProject = useMemo(() => {
      const map = new Map<string, number>();
      for (const issue of openIssues) {
         if (!issue.project?.id) continue;
         map.set(issue.project.id, (map.get(issue.project.id) ?? 0) + 1);
      }
      return map;
   }, [openIssues]);

   const recentUpdates = useMemo(() => updates.slice(0, 3), [updates]);

   return (
      <IssuesDataProvider issues={hydratedIssues}>
         <IssuesPriorityProvider priorities={issuePriorities}>
            <IssuesStatusProvider statuses={issueStatuses}>
               <div className="min-h-full w-full bg-container">
                  <header className="sticky top-0 z-10 flex h-10 items-center justify-between border-b bg-container px-4">
                     <div className="flex items-center gap-2">
                        <SidebarTrigger className="inline-flex lg:hidden" />
                        <h1 className="text-sm font-medium">Home</h1>
                     </div>
                     <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        className="h-7 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                        onClick={() => openCreateIssue()}
                     >
                        <Plus className="size-3.5" />
                        New issue
                     </Button>
                  </header>

                  <div className="mx-auto max-w-5xl space-y-10 px-6 py-8">
                     <section className="flex flex-wrap items-baseline justify-between gap-6">
                        <div>
                           <h2 className="text-xl font-semibold tracking-tight text-foreground">
                              Workspace overview
                           </h2>
                           <p className="mt-1 text-sm text-muted-foreground">
                              Active work, focused projects, and recent updates across Triangle.
                           </p>
                        </div>
                        <div className="flex items-center gap-6">
                           <div>
                              <p className="text-xs text-muted-foreground">In progress</p>
                              <p className="mt-0.5 text-lg font-semibold tabular-nums">
                                 {inProgressCount}
                              </p>
                           </div>
                           <div>
                              <p className="text-xs text-muted-foreground">Open issues</p>
                              <p className="mt-0.5 text-lg font-semibold tabular-nums">
                                 {openIssues.length}
                              </p>
                           </div>
                           {focusedProjectsCount > 0 ? (
                              <div>
                                 <p className="text-xs text-muted-foreground">Focused projects</p>
                                 <p className="mt-0.5 text-lg font-semibold tabular-nums">
                                    {focusedProjectsCount}
                                 </p>
                              </div>
                           ) : null}
                        </div>
                     </section>

                     {humanActionIssues.length > 0 ? (
                        <HomeHumanActionsSection issues={humanActionIssues} />
                     ) : null}

                     <HomeFocusIssuesSection issues={focusIssues} />

                     <HomeProjectsSection
                        projects={activeProjects}
                        openCountByProject={openCountByProject}
                        statusOptions={projectStatuses}
                        priorityOptions={projectPriorities}
                        attentionOptions={projectAttentions}
                     />

                     <HomePulseSection updates={recentUpdates} />
                  </div>
               </div>
            </IssuesStatusProvider>
         </IssuesPriorityProvider>
      </IssuesDataProvider>
   );
}

// What only the human can do, written by the agent that needs it. The action leads; the issue is context.
function HomeHumanActionsSection({ issues }: { issues: IssueListItem[] }) {
   return (
      <section className="space-y-3" aria-labelledby="home-human-actions-heading">
         <h3
            id="home-human-actions-heading"
            className="flex items-center gap-1.5 text-xs font-medium text-amber-800 dark:text-amber-300"
         >
            <Hand className="size-3.5" aria-hidden="true" />
            Te toca
         </h3>
         <div className="-mx-2 space-y-0.5">
            {issues.map((issue) => (
               <IssueRowContextMenu key={issue.id} issueId={issue.id}>
                  <Link
                     to="/issues/$issueIdentifier"
                     params={{ issueIdentifier: issue.identifier }}
                     className="block rounded-lg px-2 py-2 transition-colors duration-150 hover:bg-popover"
                  >
                     <p className="text-sm font-medium leading-5 text-foreground">
                        {issue.humanAction}
                     </p>
                     <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        <span className="tabular-nums">{issue.identifier}</span> · {issue.title}
                     </p>
                  </Link>
               </IssueRowContextMenu>
            ))}
         </div>
      </section>
   );
}

function HomeFocusIssuesSection({ issues }: { issues: IssueListItem[] }) {
   const statusIconMap = useMemo(() => new Map(statusCatalog.map((item) => [item.id, item])), []);
   const priorityIconMap = useMemo(() => new Map(priorities.map((item) => [item.id, item])), []);

   return (
      <section className="space-y-3" aria-labelledby="home-focus-heading">
         <div className="flex items-center justify-between">
            <h3 id="home-focus-heading" className="text-xs font-medium text-muted-foreground">
               Focus issues
            </h3>
            <Link
               to="/issues"
               className="text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
               All issues
            </Link>
         </div>

         {issues.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">No open issues right now.</p>
         ) : (
            <div className="-mx-2 space-y-0.5">
               {issues.map((issue) => {
                  const statusInfo = statusIconMap.get(issue.status);
                  const priorityInfo = priorityIconMap.get(issue.priority);
                  const StatusIcon = statusInfo?.icon;
                  const PriorityIcon = priorityInfo?.icon;

                  return (
                     <IssueRowContextMenu key={issue.id} issueId={issue.id}>
                        <Link
                           to="/issues/$issueIdentifier"
                           params={{ issueIdentifier: issue.identifier }}
                           className="flex h-10 items-center gap-3 rounded-lg px-2 text-sm transition-colors duration-150 hover:bg-popover"
                        >
                           <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
                              {PriorityIcon ? <PriorityIcon className="size-3.5" /> : null}
                              {StatusIcon ? <StatusIcon /> : null}
                           </span>
                           <span className="w-16 shrink-0 text-xs tabular-nums text-muted-foreground">
                              {issue.identifier}
                           </span>
                           <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                              {issue.title}
                           </span>
                           {issue.project ? (
                              <span className="hidden shrink-0 items-center gap-1.5 text-xs text-muted-foreground sm:inline-flex">
                                 <ProjectIconGlyph
                                    icon={{
                                       type: issue.project.iconType as 'lucide' | 'emoji',
                                       value: issue.project.iconValue,
                                    }}
                                    className="size-3.5"
                                 />
                                 <span className="max-w-32 truncate">{issue.project.name}</span>
                              </span>
                           ) : null}
                        </Link>
                     </IssueRowContextMenu>
                  );
               })}
            </div>
         )}
      </section>
   );
}

function HomeProjectsSection({
   projects,
   openCountByProject,
   statusOptions,
   priorityOptions,
   attentionOptions,
}: {
   projects: HomeProjectItem[];
   openCountByProject: Map<string, number>;
   statusOptions: ProjectOptionLike[];
   priorityOptions: ProjectOptionLike[];
   attentionOptions: ProjectOptionLike[];
}) {
   return (
      <section className="space-y-3" aria-labelledby="home-projects-heading">
         <div className="flex items-center justify-between">
            <h3 id="home-projects-heading" className="text-xs font-medium text-muted-foreground">
               Active projects
            </h3>
            <Link
               to="/projects"
               className="text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
               All projects
            </Link>
         </div>

         {projects.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">No projects yet.</p>
         ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
               {projects.map((project) => (
                  <HomeProjectCard
                     key={project.id}
                     project={project}
                     openCount={openCountByProject.get(project.id) ?? 0}
                     statusOptions={statusOptions}
                     priorityOptions={priorityOptions}
                     attentionOptions={attentionOptions}
                  />
               ))}
            </div>
         )}
      </section>
   );
}

function HomeProjectCard({
   project,
   openCount,
   statusOptions,
   priorityOptions,
   attentionOptions,
}: {
   project: HomeProjectItem;
   openCount: number;
   statusOptions: ProjectOptionLike[];
   priorityOptions: ProjectOptionLike[];
   attentionOptions: ProjectOptionLike[];
}) {
   const navigate = useNavigate();
   const viewer = viewerProfileToUser(useViewerProfile());
   const preferences = useViewerPreferences();
   const { togglePinnedProject } = useViewerCommands();
   const { updateProject } = useProjectCommands();
   const [updateDialogOpen, setUpdateDialogOpen] = useState(false);
   const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

   const presentationProject = useMemo(
      () =>
         toPresentationProject(project, statusOptions, priorityOptions, attentionOptions, viewer),
      [attentionOptions, priorityOptions, project, statusOptions, viewer]
   );

   const isPinned = preferences?.pinnedProjectIds?.includes(project.id) ?? false;
   const healthId = (project.health ?? 'no-update') as Health['id'];

   const handleProjectPatch = async (
      patch: { status?: string; priority?: string; attention?: string },
      label: string
   ) => {
      try {
         await updateProject({ projectId: project.id, ...patch });
         toast.success(`Project ${label} updated`);
      } catch (error) {
         console.error(`Failed to update project ${label}.`, error);
         toast.error(`Project ${label} could not be updated`);
      }
   };

   const handleTogglePin = async () => {
      try {
         await togglePinnedProject({ projectId: project.id });
         toast.success(isPinned ? 'Project unpinned' : 'Project pinned');
      } catch (error) {
         console.error('Failed to toggle project pin.', error);
         toast.error('Could not update pinned projects');
      }
   };

   return (
      <>
         <ContextMenu>
            <ContextMenuTrigger asChild>
               <Link
                  to="/projects/$projectSlug"
                  params={{ projectSlug: project.slug }}
                  search={{ tab: 'issues' }}
                  className="flex flex-col justify-between gap-3 rounded-lg bg-muted/35 p-3.5 transition-colors hover:bg-muted/60"
               >
                  <div className="flex items-start justify-between gap-2">
                     <div className="flex min-w-0 items-center gap-2">
                        <ProjectIconGlyph
                           icon={{
                              type: project.iconType as 'lucide' | 'emoji',
                              value: project.iconValue,
                           }}
                           className="size-4 shrink-0"
                        />
                        <span className="truncate text-sm font-medium text-foreground">
                           {project.name}
                        </span>
                     </div>
                     <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                        {project.key}
                     </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                     <HealthBadge health={healthId} />
                     <span className="text-xs tabular-nums text-muted-foreground">
                        {openCount} open
                     </span>
                  </div>
               </Link>
            </ContextMenuTrigger>
            <ProjectContextMenu
               isPinned={isPinned}
               statusId={project.status}
               priorityId={project.priority}
               attentionId={project.attention ?? 'a-su-ritmo'}
               statusOptions={statusOptions}
               priorityOptions={priorityOptions}
               attentionOptions={attentionOptions}
               onOpenIssues={() =>
                  void navigate({
                     to: '/projects/$projectSlug',
                     params: { projectSlug: project.slug },
                     search: { tab: 'issues' },
                  })
               }
               onNewUpdate={() => setUpdateDialogOpen(true)}
               onTogglePin={() => void handleTogglePin()}
               onDelete={() => setDeleteDialogOpen(true)}
               onStatusChange={(status) => void handleProjectPatch({ status }, 'status')}
               onPriorityChange={(priority) => void handleProjectPatch({ priority }, 'priority')}
               onAttentionChange={(attention) =>
                  void handleProjectPatch({ attention }, 'attention')
               }
            />
         </ContextMenu>

         <CreateProjectUpdateDialog
            project={presentationProject}
            open={updateDialogOpen}
            onOpenChange={setUpdateDialogOpen}
         />
         <DeleteProjectDialog
            project={presentationProject}
            open={deleteDialogOpen}
            onOpenChange={setDeleteDialogOpen}
         />
      </>
   );
}

function HomePulseSection({ updates }: { updates: ProjectTimelineUpdate[] }) {
   const navigate = useNavigate();
   const [editingUpdate, setEditingUpdate] = useState<ProjectTimelineUpdate | null>(null);

   return (
      <section className="space-y-3" aria-labelledby="home-pulse-heading">
         <div className="flex items-center justify-between">
            <h3 id="home-pulse-heading" className="text-xs font-medium text-muted-foreground">
               Recent Pulse
            </h3>
            <Link
               to="/pulse"
               className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
               <Activity className="size-3" />
               All updates
            </Link>
         </div>

         {updates.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">No project updates yet.</p>
         ) : (
            <div className="space-y-4">
               {updates.map((update) => (
                  <ContextMenu key={update.id}>
                     <ContextMenuTrigger asChild>
                        <Link
                           to="/projects/$projectSlug"
                           params={{ projectSlug: update.project.slug }}
                           className="block rounded-lg bg-muted/25 p-4 transition-colors hover:bg-muted/45"
                        >
                           <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2.5">
                                 <span className="text-sm font-semibold text-foreground">
                                    {update.project.name}
                                 </span>
                                 <HealthBadge health={update.health} />
                              </div>
                              <span className="text-xs text-muted-foreground">
                                 {formatShortDate(update.createdAt)}
                              </span>
                           </div>
                           <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-muted-foreground">
                              <ProjectUpdateMentionText
                                 body={update.body}
                                 mentions={update.areaMentions}
                              />
                           </p>
                        </Link>
                     </ContextMenuTrigger>
                     <ProjectUpdateContextMenu
                        body={update.body}
                        onOpenProject={() =>
                           void navigate({
                              to: '/projects/$projectSlug',
                              params: { projectSlug: update.project.slug },
                           })
                        }
                        onEditUpdate={() => setEditingUpdate(update)}
                        onOpenPulse={() => void navigate({ to: '/pulse' })}
                     />
                  </ContextMenu>
               ))}
            </div>
         )}

         {editingUpdate ? (
            <CreateProjectUpdateDialog
               project={{
                  id: editingUpdate.project.id,
                  name: editingUpdate.project.name,
                  health: { id: editingUpdate.health, name: '', color: '', description: '' },
                  attention: editingUpdate.attention,
               }}
               update={editingUpdate}
               open
               onOpenChange={(open) => {
                  if (!open) setEditingUpdate(null);
               }}
            />
         ) : null}
      </section>
   );
}
