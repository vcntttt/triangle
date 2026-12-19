'use client';

import type { Issue } from '@/lib/models';
import { format } from 'date-fns';
import { ChevronDown, ChevronRight, GitBranchPlus } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { AssigneeUser } from './assignee-user';
import { LabelBadge } from './label-badge';
import { PrioritySelector } from './priority-selector';
import { ProjectBadge } from './project-badge';
import { ProjectAreaBadge } from '@/components/common/projects/project-area-badge';
import { StatusSelector } from './status-selector';
import { LazyMotion, domAnimation } from 'motion/react';
import * as m from 'motion/react-m';
import { cn } from '@/lib/utils';
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu';
import { IssueContextMenu } from './issue-context-menu';
import { Clock3 } from 'lucide-react';
import { IssueChip, issueChipIconClassName } from './issue-chip';
import { IssueDependencyIndicator } from './issue-dependencies';
import { memo } from 'react';
import { useIssueDisplay } from './issues-display-context';
import { ProductionEnvironmentBadge } from './issue-environment';

const formatEstimatedHours = (estimatedHours?: number) => {
   if (estimatedHours === undefined) {
      return null;
   }

   const normalized = Number(estimatedHours.toFixed(2));
   return `${Number(normalized.toFixed(2)).toString()}h`;
};

export const IssueLine = memo(function IssueLine({
   issue,
   layoutId = false,
   isActive = false,
   isBulkSelected = false,
   nestingLevel = 0,
   childrenCount = 0,
   completedChildrenCount = 0,
   isCollapsed = false,
   onSelect,
   onToggleSelection,
   onToggleCollapse,
}: {
   issue: Issue;
   layoutId?: boolean;
   isActive?: boolean;
   isBulkSelected?: boolean;
   nestingLevel?: number;
   childrenCount?: number;
   completedChildrenCount?: number;
   isCollapsed?: boolean;
   onSelect?: (issue: Issue) => void;
   onToggleSelection?: (issue: Issue) => void;
   onToggleCollapse?: (issueId: string) => void;
}) {
   const { visibleProperties } = useIssueDisplay();
   const activityLabel = format(new Date(issue.lastActivityAt ?? issue.createdAt), 'MMM dd');

   // Shift+clic y el checkbox comparten la misma alternancia de selección.
   const toggleSelection = () => onToggleSelection?.(issue);

   return (
      <LazyMotion features={domAnimation}>
         <ContextMenu>
            <ContextMenuTrigger asChild>
               <m.div
                  {...(layoutId && { layoutId: `issue-line-${issue.identifier}` })}
                  onClick={(event) => {
                     if (event.shiftKey) {
                        event.preventDefault();
                        toggleSelection();
                        return;
                     }

                     onSelect?.(issue);
                  }}
                  onKeyDown={(event) => {
                     if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        onSelect?.(issue);
                     }
                  }}
                  role="button"
                  aria-pressed={isBulkSelected}
                  tabIndex={0}
                  className={cn(
                     'group relative mx-2 flex min-h-11 w-[calc(100%-1rem)] cursor-pointer items-center justify-start rounded-lg px-4 py-1.5 transition-colors duration-150 hover:bg-popover',
                     isBulkSelected && 'bg-ring/12 ring-1 ring-inset ring-ring/40 hover:bg-ring/18',
                     isActive && 'bg-accent/80 hover:bg-accent/80',
                     isActive &&
                        isBulkSelected &&
                        'bg-ring/20 ring-1 ring-inset ring-ring/50 hover:bg-ring/20'
                  )}
                  style={{
                     paddingLeft: `${20 + nestingLevel * 22}px`,
                  }}
               >
                  <Checkbox
                     aria-label={`Select ${issue.identifier}`}
                     checked={isBulkSelected}
                     onCheckedChange={toggleSelection}
                     onClick={(event) => event.stopPropagation()}
                     onMouseDown={(event) => event.stopPropagation()}
                     onKeyDown={(event) => event.stopPropagation()}
                     className={cn(
                        'absolute left-2 top-1/2 -translate-y-1/2 transition-opacity focus-visible:opacity-100',
                        isBulkSelected
                           ? 'opacity-100'
                           : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 group-data-selecting/list:opacity-100'
                     )}
                  />
                  <div
                     className="flex items-center gap-0.5"
                     onMouseDownCapture={(event) => event.stopPropagation()}
                  >
                     <span className="flex size-5 shrink-0 items-center justify-center">
                        {childrenCount > 0 ? (
                           <button
                              type="button"
                              className="inline-flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                              aria-expanded={!isCollapsed}
                              aria-label={
                                 isCollapsed
                                    ? `Expand ${issue.identifier}`
                                    : `Collapse ${issue.identifier}`
                              }
                              title={isCollapsed ? 'Show sub-issues' : 'Hide sub-issues'}
                              onClick={(event) => {
                                 event.stopPropagation();
                                 onToggleCollapse?.(issue.id);
                              }}
                           >
                              {isCollapsed ? (
                                 <ChevronRight className="size-3.5" />
                              ) : (
                                 <ChevronDown className="size-3.5" />
                              )}
                           </button>
                        ) : null}
                     </span>
                     <PrioritySelector priority={issue.priority} issueId={issue.id} />
                     <StatusSelector status={issue.status} issueId={issue.id} />
                  </div>
                  <div className="min-w-0 flex-1 flex items-center justify-start mr-1 ml-0.5">
                     <div className="min-w-0 w-full">
                        <div className="flex items-center gap-2 min-w-0">
                           {visibleProperties.identifier && (
                              <span className="shrink-0 font-mono text-xs font-[450] leading-5 text-muted-foreground">
                                 {issue.identifier}
                              </span>
                           )}
                           <span className="min-w-0 truncate text-[13px] font-medium leading-5 text-foreground">
                              {issue.title}
                           </span>
                           {issue.environment === 'production' && <ProductionEnvironmentBadge />}
                           {childrenCount > 0 && (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[11px] text-muted-foreground">
                                 <GitBranchPlus className="size-3" />
                                 {completedChildrenCount}/{childrenCount}
                              </span>
                           )}
                        </div>
                     </div>
                  </div>
                  <div className="flex min-w-0 max-w-[50%] shrink items-center justify-end gap-2 ml-auto sm:w-fit">
                     <div className="w-3 shrink-0"></div>
                     {/* Wrapped chips fall onto a clipped second line; the dependency signal comes first so it never drops. */}
                     <div className="flex h-6 min-w-0 shrink flex-wrap items-center justify-end gap-1 overflow-hidden">
                        {visibleProperties.dependencies && (
                           <IssueDependencyIndicator issue={issue} />
                        )}
                        <div className="hidden sm:contents">
                           {visibleProperties.labels && <LabelBadge label={issue.labels} />}
                           {visibleProperties.project && issue.project && (
                              <ProjectBadge project={issue.project} />
                           )}
                           {visibleProperties.area && issue.area && (
                              <ProjectAreaBadge area={issue.area} />
                           )}
                        </div>
                     </div>
                     {issue.estimatedHours !== undefined && (
                        <IssueChip>
                           <Clock3 className={issueChipIconClassName} />
                           {formatEstimatedHours(issue.estimatedHours)}
                        </IssueChip>
                     )}
                     {visibleProperties.createdAt && (
                        <span
                           className="text-xs leading-none text-muted-foreground shrink-0 hidden sm:inline-block"
                           suppressHydrationWarning
                        >
                           {activityLabel}
                        </span>
                     )}
                     {visibleProperties.assignee && issue.assignee && (
                        <div onMouseDownCapture={(event) => event.stopPropagation()}>
                           <AssigneeUser
                              user={issue.assignee}
                              issueId={issue.id}
                              showPresence={false}
                           />
                        </div>
                     )}
                  </div>
               </m.div>
            </ContextMenuTrigger>
            <IssueContextMenu issueId={issue.id} />
         </ContextMenu>
      </LazyMotion>
   );
});
