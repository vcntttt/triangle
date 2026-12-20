'use client';

import { useMemo, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { Activity, MoreHorizontal, Pencil, Layers2 } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { viewerProfileToUser } from '@/lib/current-user';
import type { Health, ProjectTimelineArea, ProjectTimelineUpdate } from '@/lib/models';
import { cn } from '@/lib/utils';
import { useViewerProfile } from '@/src/data/viewer';
import { useProjectOptions } from '@/hooks/use-project-options';
import { CreateProjectUpdateButton } from './create-project-update-dialog';
import { ProjectHealthIcon } from './project-health-icon';
import { ProjectUpdateContextMenu } from './project-update-context-menu';
import { ProjectUpdateMentionText } from './project-update-mention-text';
import {
   DropdownMenu,
   DropdownMenuCheckboxItem,
   DropdownMenuContent,
   DropdownMenuTrigger,
   DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import { CreateProjectUpdateDialog } from './create-project-update-dialog';

interface ProjectUpdatesTimelineProps {
   updates: ProjectTimelineUpdate[];
   areas: ProjectTimelineArea[];
   databaseError: string | null;
   isConnected: boolean;
}

type TimelineFilter = 'for-me' | 'popular' | 'recent';

const filterLabels: Record<TimelineFilter, string> = {
   'for-me': 'For me',
   'popular': 'Popular',
   'recent': 'Recent',
};

const healthLabel: Record<Health['id'], string> = {
   'no-update': 'No update',
   'off-track': 'Project off track',
   'on-track': 'Project on track',
   'at-risk': 'Project at risk',
};

const healthClassName: Record<Health['id'], string> = {
   'no-update': 'text-muted-foreground',
   'off-track': 'text-red-500',
   'on-track': 'text-green-500',
   'at-risk': 'text-amber-500',
};

function HealthIcon({ health }: { health: Health['id'] }) {
   return <ProjectHealthIcon health={health} className="size-4" />;
}

const pulseDateFormatter = new Intl.DateTimeFormat('es-CL', {
   timeZone: 'America/Santiago',
   day: 'numeric',
   month: 'short',
   year: 'numeric',
});

function formatPulseDate(value: string): string {
   return pulseDateFormatter.format(new Date(value));
}

type UpdatePeriod = 'Last 7 days' | 'Last 30 days' | 'Earlier';

function getUpdatePeriod(value: string, nowMs: number): UpdatePeriod {
   const diffDays = (nowMs - new Date(value).getTime()) / (24 * 60 * 60 * 1000);
   if (diffDays <= 7) return 'Last 7 days';
   if (diffDays <= 30) return 'Last 30 days';
   return 'Earlier';
}

const periodOrder: UpdatePeriod[] = ['Last 7 days', 'Last 30 days', 'Earlier'];

export function ProjectUpdatesTimeline({
   updates,
   areas,
   databaseError,
   isConnected,
}: ProjectUpdatesTimelineProps) {
   const navigate = useNavigate();
   const viewer = viewerProfileToUser(useViewerProfile());
   const projectOptions = useProjectOptions();
   const projectKeys = useMemo(
      () =>
         projectOptions.map((project) => project.key).filter((key): key is string => Boolean(key)),
      [projectOptions]
   );
   const [activeFilter, setActiveFilter] = useState<TimelineFilter>('recent');
   const [selectedAreaIds, setSelectedAreaIds] = useState<string[]>([]);
   const [editingUpdate, setEditingUpdate] = useState<ProjectTimelineUpdate | null>(null);
   const [savedUpdates, setSavedUpdates] = useState<Record<string, ProjectTimelineUpdate>>({});
   const selectedAreaIdSet = useMemo(() => new Set(selectedAreaIds), [selectedAreaIds]);
   const availableAreas = useMemo(
      () =>
         areas.toSorted(
            (a, b) => a.projectName.localeCompare(b.projectName) || a.name.localeCompare(b.name)
         ),
      [areas]
   );

   const visibleUpdates = useMemo(() => {
      const currentUpdates = updates.map((update) => {
         const savedUpdate = savedUpdates[update.id];
         return savedUpdate && savedUpdate.updatedAt > update.updatedAt ? savedUpdate : update;
      });
      const filtered =
         selectedAreaIdSet.size === 0
            ? currentUpdates
            : currentUpdates.filter((update) =>
                 update.areaMentions.some((mention) => selectedAreaIdSet.has(mention.areaId))
              );
      return activeFilter === 'popular'
         ? filtered.toSorted((a, b) => a.project.name.localeCompare(b.project.name))
         : filtered;
   }, [activeFilter, savedUpdates, selectedAreaIdSet, updates]);

   const periodSections = useMemo(() => {
      if (visibleUpdates.length === 0) return [];
      const nowMs = Date.now();
      const buckets = new Map<UpdatePeriod, ProjectTimelineUpdate[]>();
      for (const update of visibleUpdates) {
         const period = getUpdatePeriod(update.createdAt, nowMs);
         buckets.set(period, [...(buckets.get(period) ?? []), update]);
      }
      return periodOrder
         .map((period) => ({ period, items: buckets.get(period) ?? [] }))
         .filter((section) => section.items.length > 0);
   }, [visibleUpdates]);

   if (databaseError) {
      return (
         <div className="w-full p-6">
            <div className="max-w-2xl rounded-lg border bg-container p-6">
               <h2 className="text-sm font-semibold">Database unavailable</h2>
               <p className="mt-2 text-sm text-muted-foreground">{databaseError}</p>
            </div>
         </div>
      );
   }

   return (
      <div className="min-h-full w-full bg-container">
         <header className="sticky top-0 z-10 flex h-10 items-center justify-between gap-3 border-b bg-container px-4">
            <div className="flex items-center gap-2">
               <SidebarTrigger className="inline-flex lg:hidden" />
               <h1 className="text-sm font-medium">Pulse</h1>
            </div>
            <CreateProjectUpdateButton disabled={!isConnected} />
         </header>

         <div className="mx-auto max-w-[920px] px-6 pt-5">
            <div className="flex flex-wrap items-center gap-1">
               {(Object.keys(filterLabels) as TimelineFilter[]).map((filter) => (
                  <Button
                     key={filter}
                     variant={activeFilter === filter ? 'secondary' : 'ghost'}
                     size="sm"
                     className="h-7 rounded-full px-3 text-sm"
                     onClick={() => setActiveFilter(filter)}
                  >
                     {filterLabels[filter]}
                  </Button>
               ))}
               <Activity className="ml-2 size-3.5 text-muted-foreground" />
               {availableAreas.length > 0 ? (
                  <DropdownMenu>
                     <DropdownMenuTrigger asChild>
                        <Button
                           variant={selectedAreaIds.length > 0 ? 'secondary' : 'ghost'}
                           size="sm"
                           className="ml-1 h-7 rounded-full px-3 text-sm"
                        >
                           <Layers2 className="size-3.5" />
                           Areas
                           {selectedAreaIds.length > 0 ? ` ${selectedAreaIds.length}` : null}
                        </Button>
                     </DropdownMenuTrigger>
                     <DropdownMenuContent className="w-64" align="start">
                        {availableAreas.map((area) => {
                           const selected = selectedAreaIdSet.has(area.id);
                           return (
                              <DropdownMenuCheckboxItem
                                 key={area.id}
                                 checked={selected}
                                 onCheckedChange={() =>
                                    setSelectedAreaIds((current) =>
                                       selected
                                          ? current.filter((id) => id !== area.id)
                                          : [...current, area.id]
                                    )
                                 }
                              >
                                 <span
                                    className="size-2.5 rounded-full"
                                    style={{ backgroundColor: area.color }}
                                 />
                                 <span className="min-w-0 flex-1 truncate">{area.name}</span>
                                 <span className="truncate text-xs text-muted-foreground">
                                    {area.projectName}
                                 </span>
                              </DropdownMenuCheckboxItem>
                           );
                        })}
                     </DropdownMenuContent>
                  </DropdownMenu>
               ) : null}
            </div>
         </div>

         {visibleUpdates.length === 0 ? (
            <div className="mx-auto flex min-h-96 max-w-3xl flex-col justify-center px-6">
               <h2 className="text-lg font-semibold">No updates yet</h2>
               <p className="mt-2 text-sm text-muted-foreground">
                  Publish an update from a project health popover and it will appear here.
               </p>
            </div>
         ) : (
            <div className="mx-auto max-w-[920px] space-y-12 px-6 py-8">
               {periodSections.map((section) => (
                  <section key={section.period} className="space-y-8">
                     <h2 className="text-xs font-medium text-muted-foreground">{section.period}</h2>

                     <div className="space-y-10">
                        {section.items.map((update) => (
                           <ContextMenu key={update.id}>
                              <ContextMenuTrigger asChild>
                                 <article className="group relative rounded-lg">
                                    <DropdownMenu>
                                       <DropdownMenuTrigger asChild>
                                          <Button
                                             variant="ghost"
                                             size="icon"
                                             className="absolute right-0 top-0 size-7 text-muted-foreground opacity-70 hover:opacity-100"
                                             aria-label="Update actions"
                                          >
                                             <MoreHorizontal className="size-4" />
                                          </Button>
                                       </DropdownMenuTrigger>
                                       <DropdownMenuContent align="end">
                                          <DropdownMenuItem
                                             onClick={() => setEditingUpdate(update)}
                                          >
                                             <Pencil className="size-4" />
                                             Edit update
                                          </DropdownMenuItem>
                                       </DropdownMenuContent>
                                    </DropdownMenu>

                                    <Link
                                       to="/projects/$projectSlug"
                                       params={{ projectSlug: update.project.slug }}
                                       className="inline-flex max-w-[calc(100%-36px)] text-xl font-semibold tracking-normal hover:underline"
                                    >
                                       <span className="truncate">{update.project.name}</span>
                                    </Link>

                                    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
                                       <span
                                          className={cn(
                                             'inline-flex items-center gap-1.5 font-medium',
                                             healthClassName[update.health]
                                          )}
                                       >
                                          <HealthIcon health={update.health} />
                                          {healthLabel[update.health]}
                                       </span>
                                       <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                                          <Avatar className="size-5">
                                             <AvatarImage
                                                src={viewer.avatarUrl}
                                                alt={viewer.name}
                                             />
                                             <AvatarFallback>
                                                {viewer.name.charAt(0)}
                                             </AvatarFallback>
                                          </Avatar>
                                          {viewer.name}
                                       </span>
                                       <span
                                          className="inline-flex items-center gap-1.5"
                                          style={{ color: update.attention.color }}
                                       >
                                          <span
                                             className="size-2 rounded-full"
                                             style={{ backgroundColor: update.attention.color }}
                                          />
                                          {update.attention.name}
                                       </span>
                                       <span className="text-muted-foreground">
                                          {formatPulseDate(update.createdAt)}
                                       </span>
                                    </div>

                                    <p className="mt-4 max-w-3xl whitespace-pre-wrap text-[15px] leading-6 text-foreground">
                                       <ProjectUpdateMentionText
                                          body={update.body}
                                          mentions={update.areaMentions}
                                          linkIssues
                                          projectKeys={projectKeys}
                                       />
                                    </p>
                                 </article>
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
                              />
                           </ContextMenu>
                        ))}
                     </div>
                  </section>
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
               onProjectUpdate={(_, savedUpdate) => {
                  setSavedUpdates((current) => ({
                     ...current,
                     [savedUpdate.id]: {
                        ...savedUpdate,
                        project: editingUpdate.project,
                     },
                  }));
               }}
               onOpenChange={(open) => {
                  if (!open) setEditingUpdate(null);
               }}
            />
         ) : null}
      </div>
   );
}
