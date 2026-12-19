'use client';

import { useMemo } from 'react';
import { Link } from '@tanstack/react-router';
import { Activity, AlertCircle, CheckCircle2, CircleAlert, CircleHelp, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { ProjectIconGlyph } from '@/components/common/projects/project-icon';
import { ProjectUpdateMentionText } from '@/components/common/projects/project-update-mention-text';
import type { IssueListItem } from '@/lib/db/issues';
import type { ProjectListItem } from '@/lib/db/projects';
import type { Health, ProjectTimelineUpdate } from '@/lib/models';
import { isResolvedIssueStatus } from '@/lib/issue-status';
import { priorities, status as statusCatalog } from '@/lib/ui-catalog';
import { cn } from '@/lib/utils';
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
   const Icon =
      {
         'no-update': CircleHelp,
         'off-track': CircleAlert,
         'on-track': CheckCircle2,
         'at-risk': AlertCircle,
      }[health] ?? CircleHelp;

   return (
      <span className={cn('inline-flex items-center gap-1 text-xs', healthColor[health])}>
         <Icon className="size-3.5 shrink-0" />
         <span>{healthLabel[health]}</span>
      </span>
   );
}

export function WorkspaceHome({
   issues,
   projects,
   updates,
}: {
   issues: IssueListItem[];
   projects: ProjectListItem[];
   updates: ProjectTimelineUpdate[];
}) {
   const openCreateIssue = useCreateIssueStore((state) => state.openModal);

   const openIssues = useMemo(
      () => issues.filter((issue) => !isResolvedIssueStatus(issue.status)),
      [issues]
   );

   const inProgressCount = useMemo(
      () =>
         openIssues.filter(
            (issue) => issue.status === 'in-progress' || issue.status === 'technical-review'
         ).length,
      [openIssues]
   );

   const focusIssues = useMemo(() => {
      const candidates = openIssues.filter(
         (issue) =>
            issue.status === 'in-progress' ||
            issue.status === 'technical-review' ||
            issue.priority === 'urgent' ||
            issue.priority === 'high'
      );
      const source = candidates.length > 0 ? candidates : openIssues;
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

   const statusIconMap = useMemo(() => new Map(statusCatalog.map((item) => [item.id, item])), []);
   const priorityIconMap = useMemo(() => new Map(priorities.map((item) => [item.id, item])), []);

   return (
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
                     <p className="mt-0.5 text-lg font-semibold tabular-nums">{inProgressCount}</p>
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

               {focusIssues.length === 0 ? (
                  <p className="py-4 text-sm text-muted-foreground">No open issues right now.</p>
               ) : (
                  <div className="-mx-2 space-y-0.5">
                     {focusIssues.map((issue) => {
                        const statusInfo = statusIconMap.get(issue.status);
                        const priorityInfo = priorityIconMap.get(issue.priority);
                        const StatusIcon = statusInfo?.icon;
                        const PriorityIcon = priorityInfo?.icon;

                        return (
                           <Link
                              key={issue.id}
                              to="/issues/$issueIdentifier"
                              params={{ issueIdentifier: issue.identifier }}
                              className="flex items-center gap-3 rounded-md px-2 py-2 text-sm transition-colors hover:bg-accent/50"
                           >
                              <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
                                 {PriorityIcon ? <PriorityIcon className="size-3.5" /> : null}
                                 {StatusIcon ? <StatusIcon /> : null}
                              </span>
                              <span className="w-16 shrink-0 font-mono text-xs text-muted-foreground">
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
                        );
                     })}
                  </div>
               )}
            </section>

            <section className="space-y-3" aria-labelledby="home-projects-heading">
               <div className="flex items-center justify-between">
                  <h3
                     id="home-projects-heading"
                     className="text-xs font-medium text-muted-foreground"
                  >
                     Active projects
                  </h3>
                  <Link
                     to="/projects"
                     className="text-xs text-muted-foreground transition-colors hover:text-foreground"
                  >
                     All projects
                  </Link>
               </div>

               {activeProjects.length === 0 ? (
                  <p className="py-4 text-sm text-muted-foreground">No projects yet.</p>
               ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                     {activeProjects.map((project) => {
                        const openCount = openCountByProject.get(project.id) ?? 0;
                        const healthId = (project.health ?? 'no-update') as Health['id'];

                        return (
                           <Link
                              key={project.id}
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
                        );
                     })}
                  </div>
               )}
            </section>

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

               {recentUpdates.length === 0 ? (
                  <p className="py-4 text-sm text-muted-foreground">No project updates yet.</p>
               ) : (
                  <div className="space-y-4">
                     {recentUpdates.map((update) => (
                        <Link
                           key={update.id}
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
                     ))}
                  </div>
               )}
            </section>
         </div>
      </div>
   );
}
