'use client';

import {
   lazy,
   Suspense,
   useCallback,
   useEffect,
   useLayoutEffect,
   useMemo,
   useRef,
   useState,
   useSyncExternalStore,
} from 'react';
import { useNavigate } from '@tanstack/react-router';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import type { ImperativePanelHandle } from 'react-resizable-panels';
import { Crosshair, Hash, X } from 'lucide-react';
import { toast } from 'sonner';
import { IssueListItem } from '@/lib/db/issues';
import { viewerProfileToUser } from '@/lib/current-user';
import { copyIssueText } from '@/lib/issue-clipboard';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { toPresentationIssue } from '@/lib/issues-presentation';
import { type Issue, archivedStatus } from '@/lib/ui-catalog';
import { cn } from '@/lib/utils';
import { useFilterStore } from '@/store/filter-store';
import {
   IssuesDataProvider,
   useIssuesData,
   type IssuesData,
} from '@/components/common/issues/issues-data-context';
import { useSearchStore } from '@/store/search-store';
import { useViewStore } from '@/store/view-store';
import { useViewerProfile } from '@/src/data/viewer';
import { useProjectOptions } from '@/hooks/use-project-options';
import { usePersistentStringSet } from '@/hooks/use-persistent-string-set';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable';
import { Button } from '@/components/ui/button';
import { CustomDragLayer } from './issue-grid';
import { GroupIssues } from './group-issues';
import { getIssueListRows } from './group-issue-rows';
import { VirtualizedIssuesList, type VirtualizedIssueGroup } from './virtualized-issues-list';
import { IssueActionCommand, type IssueActionKind } from './issue-action-command';
import { SearchIssues } from './search-issues';

const IssueDetail = lazy(() =>
   import('./issue-detail').then((module) => ({ default: module.IssueDetail }))
);
const IssueInsightsPanel = lazy(() =>
   import('./issue-insights-panel').then((module) => ({ default: module.IssueInsightsPanel }))
);
const IssueDependencyGraph = lazy(() =>
   import('./issue-dependency-graph').then((module) => ({ default: module.IssueDependencyGraph }))
);
import { IssuesStatusProvider, useIssuesStatuses } from './issues-status-context';
import { IssuesPriorityProvider } from './issues-priority-context';
import { IssuesDisplayProvider } from './issues-display-context';
import { useIssueInsightsStore } from '@/store/issue-insights-store';
import type { ProjectOptionLike } from '@/lib/projects-presentation';
import {
   buildIssueDisplayGroups,
   filterIssuesForDisplay,
   matchesIssueInsightsFocus,
   sortIssuesByConfiguredPriority,
   type IssueInsightsFocus,
   type IssueDisplayConfig,
} from '@/lib/issue-view';
import {
   hasOpenKeyboardBlockingLayer,
   isEditableTarget,
} from '@/components/common/shortcuts/keyboard-utils';

interface IssuesWorkspaceProps {
   initialIssues: IssueListItem[];
   initialStatuses: ProjectOptionLike[];
   initialPriorities: ProjectOptionLike[];
   databaseError: string | null;
   selectedIssueIdentifier?: string;
   projectFilterId?: string;
   applyIssueFilters?: boolean;
   onSelectIssue?: (issue: Issue) => void | Promise<void>;
   onClearSelectedIssue?: () => void | Promise<void>;
   onSelectAdjacentIssue?: (issue: Issue) => void | Promise<void>;
   emptyCopy?: {
      title: string;
      description: string;
   };
}

const desktopWorkspaceQuery = '(min-width: 768px)';
const collapsedParentStorageKey = 'triangle:issues:collapsed-parent-ids';
const collapsedStatusStorageKey = 'triangle:issues:collapsed-status-ids';

function subscribeToDesktopWorkspace(callback: () => void) {
   const mediaQuery = window.matchMedia(desktopWorkspaceQuery);
   mediaQuery.addEventListener('change', callback);

   return () => mediaQuery.removeEventListener('change', callback);
}

function getDesktopWorkspaceSnapshot() {
   return window.matchMedia(desktopWorkspaceQuery).matches;
}

function useIsDesktopWorkspace() {
   return useSyncExternalStore(
      subscribeToDesktopWorkspace,
      getDesktopWorkspaceSnapshot,
      () => true
   );
}

function useIssueWorkspaceShortcuts({
   selectedIssue,
   visibleNavigationIssues,
   selectedIssueCount,
   actionTargetIssuesCount,
   onSelectIssue,
   onToggleIssueSelection,
   onClearIssueSelection,
   onOpenIssueActionPicker,
   onCopyIds,
   onMarkAsObjectives,
}: {
   selectedIssue?: Issue;
   visibleNavigationIssues: Issue[];
   selectedIssueCount: number;
   actionTargetIssuesCount: number;
   onSelectIssue: (issue: Issue) => void;
   onToggleIssueSelection: (issueId: string) => void;
   onClearIssueSelection: () => void;
   onOpenIssueActionPicker: (action: IssueActionKind) => void;
   onCopyIds: () => void;
   onMarkAsObjectives: () => void;
}) {
   useEffect(() => {
      const handleKeyDown = (event: KeyboardEvent) => {
         const isCopy =
            (event.metaKey || event.ctrlKey) &&
            !event.altKey &&
            !event.shiftKey &&
            event.key.toLowerCase() === 'c';

         if (isCopy) {
            // Highlighted text keeps the native copy.
            if (
               actionTargetIssuesCount > 0 &&
               !window.getSelection()?.toString() &&
               !isEditableTarget(event.target) &&
               !hasOpenKeyboardBlockingLayer()
            ) {
               event.preventDefault();
               onCopyIds();
            }
            return;
         }

         if (event.metaKey || event.ctrlKey || event.altKey) {
            return;
         }

         if (isEditableTarget(event.target) || hasOpenKeyboardBlockingLayer()) {
            return;
         }

         const normalizedKey = event.key.toLowerCase();
         const isMoveDown = event.key === 'ArrowDown' || normalizedKey === 'j';
         const isMoveUp = event.key === 'ArrowUp' || normalizedKey === 'k';

         if (isMoveDown || isMoveUp) {
            event.preventDefault();

            if (visibleNavigationIssues.length === 0) {
               return;
            }

            const direction = isMoveDown ? 1 : -1;
            const currentIndex = selectedIssue
               ? visibleNavigationIssues.findIndex((issue) => issue.id === selectedIssue.id)
               : -1;
            const nextIndex =
               currentIndex === -1
                  ? direction === 1
                     ? 0
                     : visibleNavigationIssues.length - 1
                  : Math.min(
                       Math.max(currentIndex + direction, 0),
                       visibleNavigationIssues.length - 1
                    );
            const nextIssue = visibleNavigationIssues[nextIndex];

            if (nextIssue) {
               onSelectIssue(nextIssue);
            }

            return;
         }

         if (event.repeat) {
            return;
         }

         if (event.key === 'Escape') {
            if (selectedIssueCount === 0) {
               return;
            }

            event.preventDefault();
            onClearIssueSelection();
            return;
         }

         if (!event.shiftKey && normalizedKey === 'x') {
            if (!selectedIssue) {
               return;
            }

            event.preventDefault();
            onToggleIssueSelection(selectedIssue.id);
            return;
         }

         if (!event.shiftKey && normalizedKey === 'o') {
            if (actionTargetIssuesCount === 0) {
               return;
            }

            event.preventDefault();
            onMarkAsObjectives();
            return;
         }

         if (!event.shiftKey && normalizedKey === 's') {
            if (actionTargetIssuesCount === 0) {
               return;
            }

            event.preventDefault();
            onOpenIssueActionPicker('status');
            return;
         }

         if (!event.shiftKey && normalizedKey === 'l') {
            if (actionTargetIssuesCount === 0) {
               return;
            }

            event.preventDefault();
            onOpenIssueActionPicker('label');
            return;
         }

         if (!event.shiftKey && normalizedKey === 'p') {
            if (actionTargetIssuesCount === 0) {
               return;
            }

            event.preventDefault();
            onOpenIssueActionPicker('priority');
            return;
         }

         if (event.shiftKey && normalizedKey === 'p') {
            if (actionTargetIssuesCount === 0) {
               return;
            }

            event.preventDefault();
            onOpenIssueActionPicker('project');
         }
      };

      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
   }, [
      actionTargetIssuesCount,
      onClearIssueSelection,
      onCopyIds,
      onMarkAsObjectives,
      onOpenIssueActionPicker,
      onSelectIssue,
      onToggleIssueSelection,
      selectedIssue,
      selectedIssueCount,
      visibleNavigationIssues,
   ]);
}

export function IssuesWorkspace({
   initialIssues,
   initialStatuses,
   initialPriorities,
   databaseError,
   selectedIssueIdentifier,
   projectFilterId,
   applyIssueFilters,
   onSelectIssue,
   onClearSelectedIssue,
   onSelectAdjacentIssue,
   emptyCopy,
}: IssuesWorkspaceProps) {
   const viewerProfile = useViewerProfile();
   const viewer = useMemo(() => viewerProfileToUser(viewerProfile), [viewerProfile]);
   const hydratedIssues = useMemo(
      () =>
         initialIssues.map((issue) =>
            toPresentationIssue(issue, initialStatuses, viewer, initialPriorities)
         ),
      [initialIssues, initialPriorities, initialStatuses, viewer]
   );

   return (
      <IssuesDataProvider issues={hydratedIssues}>
         <IssuesPriorityProvider priorities={initialPriorities}>
            <IssuesWorkspaceContent
               initialStatuses={initialStatuses}
               initialPriorities={initialPriorities}
               databaseError={databaseError}
               selectedIssueIdentifier={selectedIssueIdentifier}
               projectFilterId={projectFilterId}
               applyIssueFilters={applyIssueFilters}
               onSelectIssue={onSelectIssue}
               onClearSelectedIssue={onClearSelectedIssue}
               onSelectAdjacentIssue={onSelectAdjacentIssue}
               emptyCopy={emptyCopy}
            />
         </IssuesPriorityProvider>
      </IssuesDataProvider>
   );
}

function IssuesWorkspaceContent({
   initialStatuses,
   initialPriorities,
   databaseError,
   selectedIssueIdentifier,
   projectFilterId,
   applyIssueFilters = true,
   onSelectIssue,
   onClearSelectedIssue,
   onSelectAdjacentIssue,
   emptyCopy,
}: Omit<IssuesWorkspaceProps, 'initialIssues'>) {
   const { issues, filterIssues } = useIssuesData();
   const { isSearchOpen, searchQuery } = useSearchStore();
   const { filters, hasActiveFilters, clearFilters } = useFilterStore();
   const {
      hideCompletedIssues,
      showEmptyStatuses,
      showEmptyGroups,
      viewType,
      listMode,
      groupBy,
      orderBy,
      orderDirection,
      showSubissues,
      visibleProperties,
      objectiveIssueIds,
      setObjectiveIssueIds,
   } = useViewStore();
   const isDesktopWorkspace = useIsDesktopWorkspace();
   const navigate = useNavigate();
   const [selectedIssueIds, setSelectedIssueIds] = useState<Set<string>>(() => new Set());
   const [collapsedParentIds, setCollapsedParentIds, parentCollapseStateReady] =
      usePersistentStringSet(collapsedParentStorageKey);
   const [collapsedStatusIds, setCollapsedStatusIds, statusCollapseStateReady] =
      usePersistentStringSet(collapsedStatusStorageKey);
   const [issueAction, setIssueAction] = useState<IssueActionKind | null>(null);
   const [insightsFocusChoice, setInsightsFocus] = useState<IssueInsightsFocus | null>(null);
   const isInsightsOpen = useIssueInsightsStore((state) => state.isOpen);
   const [wasInsightsOpen, setWasInsightsOpen] = useState(isInsightsOpen);
   // Closing the panel drops its focus, so reopening it starts from the full list.
   if (wasInsightsOpen !== isInsightsOpen) {
      setWasInsightsOpen(isInsightsOpen);
      if (!isInsightsOpen) setInsightsFocus(null);
   }
   // The focus only exists while its panel is visible, so it can never narrow the list unseen.
   const insightsFocus = isDesktopWorkspace && isInsightsOpen ? insightsFocusChoice : null;
   const [selectionOverride, setSelectionOverride] = useState<{
      identifier?: string;
   } | null>(null);
   const selectionChangeIdRef = useRef(0);
   const clearIssueSelection = useCallback(() => setSelectedIssueIds(new Set()), []);
   const toggleIssueSelection = useCallback((issueId: string) => {
      setSelectedIssueIds((current) => {
         const next = new Set(current);

         if (next.has(issueId)) {
            next.delete(issueId);
         } else {
            next.add(issueId);
         }

         return next;
      });
   }, []);
   const toggleParentCollapse = useCallback(
      (issueId: string) => {
         setCollapsedParentIds((current) => {
            const next = new Set(current);

            if (next.has(issueId)) {
               next.delete(issueId);
            } else {
               next.add(issueId);
            }

            return next;
         });
      },
      [setCollapsedParentIds]
   );
   const toggleStatusCollapse = useCallback(
      (statusId: string) => {
         setCollapsedStatusIds((current) => {
            const next = new Set(current);

            if (next.has(statusId)) {
               next.delete(statusId);
            } else {
               next.add(statusId);
            }

            return next;
         });
      },
      [setCollapsedStatusIds]
   );
   const selectIssueHandlerRef = useRef(handleSelectIssue);
   useEffect(() => {
      selectIssueHandlerRef.current = handleSelectIssue;
   });
   const handleListSelectIssue = useCallback(
      (issue: Issue) => selectIssueHandlerRef.current(issue),
      []
   );
   const handleListToggleIssueSelection = useCallback(
      (issue: Issue) => toggleIssueSelection(issue.id),
      [toggleIssueSelection]
   );
   const activeSelectedIssueIdentifier = selectionOverride
      ? selectionOverride.identifier
      : selectedIssueIdentifier;

   const selectedIssue = useMemo(
      () => issues.find((issue) => issue.identifier === activeSelectedIssueIdentifier),
      [activeSelectedIssueIdentifier, issues]
   );

   const isSearching = isSearchOpen && searchQuery.trim() !== '';
   const activeDisplay = useMemo<IssueDisplayConfig>(
      () => ({
         viewType,
         listMode,
         groupBy,
         orderBy,
         orderDirection,
         showEmptyGroups,
         hideCompletedIssues,
         showSubissues,
         visibleProperties,
      }),
      [
         groupBy,
         hideCompletedIssues,
         listMode,
         orderBy,
         orderDirection,
         showEmptyGroups,
         showSubissues,
         viewType,
         visibleProperties,
      ]
   );
   const isFiltering = applyIssueFilters && hasActiveFilters();
   const visibleIssues = useMemo(
      () => issues.filter((issue) => issue.status.id !== archivedStatus.id),
      [issues]
   );
   const visibleIssueIds = useMemo(
      () => new Set(visibleIssues.map((issue) => issue.id)),
      [visibleIssues]
   );
   const storeFilteredIssues = useMemo(
      () =>
         isFiltering
            ? filterIssues(filters).filter((issue) => visibleIssueIds.has(issue.id))
            : visibleIssues,
      [filterIssues, filters, isFiltering, visibleIssueIds, visibleIssues]
   );
   const insightsIssues = useMemo(
      () =>
         projectFilterId
            ? storeFilteredIssues.filter((issue) => issue.project?.id === projectFilterId)
            : storeFilteredIssues,
      [projectFilterId, storeFilteredIssues]
   );
   const filteredIssues = useMemo(
      () =>
         insightsFocus
            ? insightsIssues.filter((issue) => matchesIssueInsightsFocus(issue, insightsFocus))
            : insightsIssues,
      [insightsFocus, insightsIssues]
   );
   const displayIssues = useMemo(
      () => filterIssuesForDisplay(filteredIssues, activeDisplay),
      [activeDisplay, filteredIssues]
   );
   const unfilteredIssues = useMemo(
      () =>
         projectFilterId
            ? visibleIssues.filter((issue) => issue.project?.id === projectFilterId)
            : visibleIssues,
      [projectFilterId, visibleIssues]
   );
   const hiddenByFiltersCount = useMemo(
      () => filterIssuesForDisplay(unfilteredIssues, activeDisplay).length - displayIssues.length,
      [activeDisplay, displayIssues.length, unfilteredIssues]
   );
   const canClearStoredFilters = applyIssueFilters && hasActiveFilters();
   const clearVisibleFilters =
      insightsFocus || canClearStoredFilters
         ? () => {
              setInsightsFocus(null);
              if (canClearStoredFilters) clearFilters();
           }
         : undefined;
   const searchResults = useMemo(() => {
      const normalizedQuery = searchQuery.trim().toLowerCase();

      if (!normalizedQuery) {
         return [];
      }

      return displayIssues.filter(
         (issue) =>
            issue.title.toLowerCase().includes(normalizedQuery) ||
            issue.identifier.toLowerCase().includes(normalizedQuery)
      );
   }, [displayIssues, searchQuery]);
   const projects = useProjectOptions();
   // Keyboard navigation walks the same groups and rows the list renders, in the same order.
   const visibleNavigationIssues = useMemo(() => {
      if (isSearching) {
         return searchResults;
      }

      return buildWorkspaceIssueGroups(displayIssues, activeDisplay, showEmptyStatuses, {
         statuses: initialStatuses,
         priorities: initialPriorities,
         projects,
      }).flatMap((group) => {
         if (activeDisplay.viewType === 'graph') {
            return sortIssuesByConfiguredPriority(group.issues, initialPriorities);
         }
         if (collapsedStatusIds.has(group.id)) {
            return [];
         }
         if (activeDisplay.viewType === 'grid') {
            return sortIssuesByConfiguredPriority(group.issues, initialPriorities);
         }

         return getIssueListRows(group.issues, activeDisplay.listMode, collapsedParentIds, {
            kind: 'display',
            display: activeDisplay,
            priorities: initialPriorities,
         }).map((row) => row.issue);
      });
   }, [
      activeDisplay,
      collapsedParentIds,
      collapsedStatusIds,
      displayIssues,
      initialStatuses,
      initialPriorities,
      isSearching,
      projects,
      searchResults,
      showEmptyStatuses,
   ]);
   // Bulk actions only touch selected issues the list still shows; filters can hide the rest.
   const visibleSelectedIssues = useMemo(
      () => displayIssues.filter((issue) => selectedIssueIds.has(issue.id)),
      [displayIssues, selectedIssueIds]
   );
   const hiddenSelectedCount = selectedIssueIds.size - visibleSelectedIssues.length;
   const actionTargetIssues = useMemo(() => {
      if (selectedIssueIds.size > 0) {
         return visibleSelectedIssues;
      }

      return selectedIssue ? [selectedIssue] : [];
   }, [selectedIssue, selectedIssueIds.size, visibleSelectedIssues]);
   // Copies in on-screen order; selected issues inside collapsed groups go last.
   const copyTargetIds = useCallback(() => {
      const targetIds = new Set(actionTargetIssues.map((issue) => issue.id));
      const identifiers = new Set(
         [
            ...visibleNavigationIssues.filter((issue) => targetIds.has(issue.id)),
            ...actionTargetIssues,
         ].map((issue) => issue.identifier)
      );
      if (identifiers.size === 0) {
         return;
      }

      void copyIssueText(
         [...identifiers].join(', '),
         identifiers.size === 1 ? 'ID' : `${identifiers.size} IDs`
      );
   }, [actionTargetIssues, visibleNavigationIssues]);
   const markTargetsAsObjectives = useCallback(() => {
      if (actionTargetIssues.length === 0) {
         return;
      }

      const count = actionTargetIssues.length;
      setObjectiveIssueIds(
         Array.from(new Set([...objectiveIssueIds, ...actionTargetIssues.map((issue) => issue.id)]))
      );
      toast.success(
         `${count} ${count === 1 ? 'issue added' : 'issues added'} as graph ${count === 1 ? 'objective' : 'objectives'}`
      );
   }, [objectiveIssueIds, setObjectiveIssueIds, actionTargetIssues]);

   useEffect(() => {
      setSelectedIssueIds((current) => {
         const validIssueIds = new Set(issues.map((issue) => issue.id));
         const next = new Set([...current].filter((issueId) => validIssueIds.has(issueId)));

         return next.size === current.size ? current : next;
      });
   }, [issues]);

   useIssueWorkspaceShortcuts({
      selectedIssue,
      visibleNavigationIssues,
      selectedIssueCount: selectedIssueIds.size,
      actionTargetIssuesCount: actionTargetIssues.length,
      onSelectIssue: handleListSelectIssue,
      onToggleIssueSelection: toggleIssueSelection,
      onClearIssueSelection: clearIssueSelection,
      onOpenIssueActionPicker: openIssueActionPicker,
      onCopyIds: copyTargetIds,
      onMarkAsObjectives: markTargetsAsObjectives,
   });

   if (databaseError) {
      return (
         <div className="w-full p-6">
            <div className="rounded-lg border bg-container p-6 max-w-2xl">
               <h2 className="text-sm font-semibold">Database unavailable</h2>
               <p className="mt-2 text-sm text-muted-foreground">{databaseError}</p>
            </div>
         </div>
      );
   }

   if (issues.length === 0) {
      return (
         <div className="w-full p-6">
            <div className="rounded-lg border bg-container p-6 max-w-2xl">
               <h2 className="text-sm font-semibold">{emptyCopy?.title ?? 'No issues yet'}</h2>
               <p className="mt-2 text-sm text-muted-foreground">
                  {emptyCopy?.description ??
                     'There are no issues yet. Create your first issue from the sidebar composer.'}
               </p>
            </div>
         </div>
      );
   }

   if (!parentCollapseStateReady || !statusCollapseStateReady) {
      return <div className="h-full w-full bg-container" aria-busy="true" />;
   }

   const workspaceContent = (
      <div className="h-full w-full">
         {isDesktopWorkspace ? (
            <DesktopIssuesWorkspace
               selectedIssue={selectedIssue}
               listPanelProps={{
                  issues: filteredIssues,
                  showEmptyStatuses,
                  initialStatuses,
                  initialPriorities,
                  display: activeDisplay,
                  isSearching,
                  searchIssues: displayIssues,
                  selectedIssueIdentifier: activeSelectedIssueIdentifier,
                  selectedIssueIds,
                  onSelectIssue: handleListSelectIssue,
                  onToggleIssueSelection: handleListToggleIssueSelection,
                  onMarkSelectedAsObjectives: markTargetsAsObjectives,
                  onCopySelectedIds: copyTargetIds,
                  onClearIssueSelection: clearIssueSelection,
                  collapsedParentIds,
                  collapsedStatusIds,
                  onToggleParentCollapse: toggleParentCollapse,
                  onToggleStatusCollapse: toggleStatusCollapse,
                  hiddenByFiltersCount,
                  hiddenSelectedCount,
                  onClearFilters: clearVisibleFilters,
               }}
               onDeleteOrArchive={navigateToAdjacentIssue}
               onClearSelectedIssue={handleClearSelectedIssue}
               insightsIssues={insightsIssues}
               insightsStatuses={initialStatuses}
               insightsPriorities={initialPriorities}
               insightsFocus={insightsFocus}
               onInsightsFocusChange={setInsightsFocus}
            />
         ) : selectedIssue ? (
            <div className="h-full">
               <Suspense fallback={<div className="h-full w-full bg-container" aria-busy="true" />}>
                  <IssueDetail
                     issueId={selectedIssue.id}
                     initialIssue={selectedIssue}
                     onDelete={navigateToAdjacentIssue}
                     onArchive={navigateToAdjacentIssue}
                     onMobileBack={handleClearSelectedIssue}
                     mobileBack
                     onClose={handleClearSelectedIssue}
                  />
               </Suspense>
            </div>
         ) : (
            <IssuesListPanel
               issues={filteredIssues}
               showEmptyStatuses={showEmptyStatuses}
               initialStatuses={initialStatuses}
               initialPriorities={initialPriorities}
               display={activeDisplay}
               isSearching={isSearching}
               searchIssues={displayIssues}
               selectedIssueIdentifier={activeSelectedIssueIdentifier}
               selectedIssueIds={selectedIssueIds}
               onSelectIssue={handleListSelectIssue}
               onToggleIssueSelection={handleListToggleIssueSelection}
               onMarkSelectedAsObjectives={markTargetsAsObjectives}
               onCopySelectedIds={copyTargetIds}
               onClearIssueSelection={clearIssueSelection}
               collapsedParentIds={collapsedParentIds}
               collapsedStatusIds={collapsedStatusIds}
               onToggleParentCollapse={toggleParentCollapse}
               onToggleStatusCollapse={toggleStatusCollapse}
               hiddenByFiltersCount={hiddenByFiltersCount}
               hiddenSelectedCount={hiddenSelectedCount}
               onClearFilters={clearVisibleFilters}
            />
         )}
      </div>
   );

   return (
      <IssuesDisplayProvider display={activeDisplay}>
         <IssuesStatusProvider statuses={initialStatuses}>
            {issueAction !== null ? (
               <IssueActionCommand
                  open
                  action={issueAction}
                  targetIssues={actionTargetIssues}
                  onOpenChange={(open) => {
                     if (!open) {
                        setIssueAction(null);
                     }
                  }}
               />
            ) : null}
            {viewType === 'grid' ? (
               <DndProvider backend={HTML5Backend}>
                  <CustomDragLayer />
                  {workspaceContent}
               </DndProvider>
            ) : (
               workspaceContent
            )}
         </IssuesStatusProvider>
      </IssuesDisplayProvider>
   );

   function openIssueActionPicker(action: IssueActionKind) {
      if (actionTargetIssues.length === 0) {
         return;
      }

      setIssueAction(action);
   }

   function navigateToAdjacentIssue(issueId: string) {
      const currentIndex = visibleNavigationIssues.findIndex((issue) => issue.id === issueId);
      if (currentIndex === -1) {
         return;
      }
      const nextIssue =
         visibleNavigationIssues[currentIndex + 1] ?? visibleNavigationIssues[currentIndex - 1];

      if (nextIssue) {
         if (onSelectAdjacentIssue) {
            runSelectionChange(nextIssue.identifier, () => onSelectAdjacentIssue(nextIssue));
            return;
         }

         runSelectionChange(nextIssue.identifier, () =>
            navigate({
               to: '/issues/$issueIdentifier',
               params: { issueIdentifier: nextIssue.identifier },
               search: projectFilterId ? { projectId: projectFilterId } : {},
               replace: true,
            })
         );
         return;
      }

      if (onClearSelectedIssue) {
         runSelectionChange(undefined, onClearSelectedIssue);
         return;
      }

      runSelectionChange(undefined, () =>
         navigate({
            to: '/issues',
            search: projectFilterId ? { projectId: projectFilterId } : {},
         })
      );
   }

   function handleSelectIssue(issue: Issue) {
      if (onSelectIssue) {
         runSelectionChange(issue.identifier, () => onSelectIssue(issue));
         return;
      }

      runSelectionChange(issue.identifier, () =>
         navigate({
            to: '/issues/$issueIdentifier',
            params: { issueIdentifier: issue.identifier },
            search: projectFilterId ? { projectId: projectFilterId } : {},
         })
      );
   }

   function handleClearSelectedIssue() {
      if (onClearSelectedIssue) {
         runSelectionChange(undefined, onClearSelectedIssue);
         return;
      }

      runSelectionChange(undefined, () =>
         navigate({
            to: '/issues',
            search: projectFilterId ? { projectId: projectFilterId } : {},
         })
      );
   }

   function runSelectionChange(identifier: string | undefined, change: () => void | Promise<void>) {
      const selectionChangeId = ++selectionChangeIdRef.current;
      setSelectionOverride({ identifier });

      try {
         void Promise.resolve(change())
            .catch((error) => {
               console.error('Issue selection navigation failed.', error);
            })
            .finally(() => {
               if (selectionChangeIdRef.current === selectionChangeId) {
                  setSelectionOverride(null);
               }
            });
      } catch (error) {
         console.error('Issue selection navigation failed.', error);
         if (selectionChangeIdRef.current === selectionChangeId) {
            setSelectionOverride(null);
         }
      }
   }
}

interface IssuesListPanelProps {
   issues: IssuesData['issues'];
   showEmptyStatuses: boolean;
   initialStatuses: ProjectOptionLike[];
   initialPriorities: ProjectOptionLike[];
   display: IssueDisplayConfig;
   isSearching: boolean;
   searchIssues: IssuesData['issues'];
   selectedIssueIdentifier?: string;
   selectedIssueIds: Set<string>;
   onSelectIssue: (issue: Issue) => void;
   onToggleIssueSelection: (issue: Issue) => void;
   onMarkSelectedAsObjectives: () => void;
   onCopySelectedIds: () => void;
   onClearIssueSelection: () => void;
   collapsedParentIds: ReadonlySet<string>;
   collapsedStatusIds: ReadonlySet<string>;
   onToggleParentCollapse: (issueId: string) => void;
   onToggleStatusCollapse: (statusId: string) => void;
   hiddenByFiltersCount: number;
   hiddenSelectedCount: number;
   onClearFilters?: () => void;
}

function DesktopIssuesWorkspace({
   selectedIssue,
   listPanelProps,
   onDeleteOrArchive,
   onClearSelectedIssue,
   insightsIssues,
   insightsStatuses,
   insightsPriorities,
   insightsFocus,
   onInsightsFocusChange,
}: {
   selectedIssue?: Issue;
   listPanelProps: IssuesListPanelProps;
   onDeleteOrArchive: (issueId: string) => void;
   onClearSelectedIssue: () => void;
   insightsIssues: Issue[];
   insightsStatuses: ProjectOptionLike[];
   insightsPriorities: ProjectOptionLike[];
   insightsFocus: IssueInsightsFocus | null;
   onInsightsFocusChange: (focus: IssueInsightsFocus | null) => void;
}) {
   const detailPanelRef = useRef<ImperativePanelHandle>(null);
   const isInsightsOpen = useIssueInsightsStore((state) => state.isOpen);

   useLayoutEffect(() => {
      const detailPanel = detailPanelRef.current;
      if (!detailPanel) return;

      if (selectedIssue) {
         detailPanel.expand(isInsightsOpen ? 28 : 40);
      } else {
         detailPanel.collapse();
      }
   }, [isInsightsOpen, selectedIssue]);

   return (
      <ResizablePanelGroup direction="horizontal" className="h-full w-full">
         <ResizablePanel
            defaultSize={selectedIssue ? (isInsightsOpen ? 52 : 60) : isInsightsOpen ? 76 : 100}
            minSize={30}
         >
            <IssuesListPanel {...listPanelProps} />
         </ResizablePanel>
         <ResizableHandle
            withHandle={Boolean(selectedIssue)}
            className={cn(!selectedIssue && 'pointer-events-none opacity-0')}
         />
         <ResizablePanel
            ref={detailPanelRef}
            defaultSize={selectedIssue ? (isInsightsOpen ? 28 : 40) : 0}
            minSize={28}
            collapsedSize={0}
            collapsible
         >
            {selectedIssue ? (
               <SelectedIssueDetail
                  key={selectedIssue.id}
                  selectedIssue={selectedIssue}
                  onDeleteOrArchive={onDeleteOrArchive}
                  onClearSelectedIssue={onClearSelectedIssue}
               />
            ) : null}
         </ResizablePanel>
         {isInsightsOpen ? (
            <>
               <ResizableHandle withHandle />
               <ResizablePanel
                  defaultSize={selectedIssue ? 20 : 24}
                  minSize={18}
                  className="min-w-0"
               >
                  <Suspense
                     fallback={<div className="h-full w-full bg-container" aria-busy="true" />}
                  >
                     <IssueInsightsPanel
                        issues={insightsIssues}
                        statuses={insightsStatuses}
                        priorities={insightsPriorities}
                        focus={insightsFocus}
                        onFocusChange={onInsightsFocusChange}
                     />
                  </Suspense>
               </ResizablePanel>
            </>
         ) : null}
      </ResizablePanelGroup>
   );
}

function SelectedIssueDetail({
   selectedIssue,
   onDeleteOrArchive,
   onClearSelectedIssue,
}: {
   selectedIssue: Issue;
   onDeleteOrArchive: (issueId: string) => void;
   onClearSelectedIssue: () => void;
}) {
   const [isExpanded, setIsExpanded] = useState(false);

   return (
      <div className={cn('h-full', isExpanded && 'fixed inset-0 z-50')}>
         <Suspense fallback={<div className="h-full w-full bg-container" aria-busy="true" />}>
            <IssueDetail
               issueId={selectedIssue.id}
               initialIssue={selectedIssue}
               onDelete={onDeleteOrArchive}
               onArchive={onDeleteOrArchive}
               onClose={onClearSelectedIssue}
               expanded={isExpanded}
               onExpandedChange={setIsExpanded}
            />
         </Suspense>
      </div>
   );
}

function IssuesListPanel({
   issues,
   showEmptyStatuses,
   initialStatuses,
   initialPriorities,
   display,
   isSearching,
   searchIssues,
   selectedIssueIdentifier,
   selectedIssueIds,
   onSelectIssue,
   onToggleIssueSelection,
   onMarkSelectedAsObjectives,
   onCopySelectedIds,
   onClearIssueSelection,
   collapsedParentIds,
   collapsedStatusIds,
   onToggleParentCollapse,
   onToggleStatusCollapse,
   hiddenByFiltersCount,
   hiddenSelectedCount,
   onClearFilters,
}: IssuesListPanelProps) {
   const { objectiveIssueIds } = useViewStore();
   const { viewType, hideCompletedIssues, showSubissues } = display;
   const isViewTypeGrid = viewType === 'grid';
   const statuses = useIssuesStatuses();
   const projects = useProjectOptions();
   const completedStatus = statuses.find((status) => status.id === 'completed');
   const completedIssuesCount = useMemo(
      () => issues.filter((issue) => issue.status.id === 'completed').length,
      [issues]
   );
   const displayIssues = useMemo(
      () => filterIssuesForDisplay(issues, { hideCompletedIssues, showSubissues }),
      [hideCompletedIssues, issues, showSubissues]
   );
   const displayGroups = useMemo(
      () =>
         buildWorkspaceIssueGroups(displayIssues, display, showEmptyStatuses, {
            statuses: initialStatuses,
            priorities: initialPriorities,
            projects,
         }),
      [displayIssues, display, initialPriorities, initialStatuses, projects, showEmptyStatuses]
   );
   const showCompletedSummary = hideCompletedIssues && completedIssuesCount > 0 && completedStatus;
   const virtualizedGroups = useMemo<VirtualizedIssueGroup[]>(() => {
      if (viewType !== 'list') {
         return [];
      }

      const statusById = new Map(statuses.map((status) => [status.id, status]));
      return displayGroups.map((group) => ({
         status: statusById.get(group.id) ?? {
            id: group.id,
            name: group.name,
            color: group.color,
            icon: () => null,
         },
         issues: group.issues,
         isCollapsed: collapsedStatusIds.has(group.id),
         allowCreate: group.isStatusGroup,
      }));
   }, [collapsedStatusIds, displayGroups, statuses, viewType]);
   const completedSummary = useMemo(
      () =>
         showCompletedSummary
            ? { color: completedStatus.color, count: completedIssuesCount }
            : null,
      [completedIssuesCount, completedStatus, showCompletedSummary]
   );

   return (
      <div
         data-selecting={selectedIssueIds.size > 0 || undefined}
         className="group/list flex h-full w-full flex-col overflow-hidden border-r border-border/60 bg-container"
      >
         {viewType === 'list' && selectedIssueIds.size > 0 && (
            <div
               className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-primary/15 bg-primary/[0.04] px-6 py-2"
               role="status"
               aria-live="polite"
            >
               <span className="text-xs font-medium">
                  {selectedIssueIds.size - hiddenSelectedCount}{' '}
                  {selectedIssueIds.size - hiddenSelectedCount === 1
                     ? 'issue selected'
                     : 'issues selected'}
                  {hiddenSelectedCount > 0 && (
                     <span className="font-normal text-muted-foreground">
                        {' '}
                        · {hiddenSelectedCount} hidden by filters, unchanged
                     </span>
                  )}
               </span>
               {objectiveIssueIds.some((issueId) => selectedIssueIds.has(issueId)) && (
                  <span className="hidden text-[11px] text-muted-foreground sm:inline">
                     Some selected issues are already objectives
                  </span>
               )}
               <div className="ml-auto flex items-center gap-1.5">
                  <Tooltip>
                     <TooltipTrigger asChild>
                        <Button
                           type="button"
                           size="xs"
                           variant="secondary"
                           disabled={selectedIssueIds.size === hiddenSelectedCount}
                           onClick={onCopySelectedIds}
                        >
                           <Hash className="size-3.5" />
                           Copy IDs
                        </Button>
                     </TooltipTrigger>
                     <TooltipContent side="bottom">Ctrl+C</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                     <TooltipTrigger asChild>
                        <Button
                           type="button"
                           size="xs"
                           variant="secondary"
                           disabled={selectedIssueIds.size === hiddenSelectedCount}
                           onClick={onMarkSelectedAsObjectives}
                        >
                           <Crosshair className="size-3.5 text-orange-500" />
                           Mark as objectives
                        </Button>
                     </TooltipTrigger>
                     <TooltipContent side="bottom">O</TooltipContent>
                  </Tooltip>
                  <Button type="button" size="xs" variant="ghost" onClick={onClearIssueSelection}>
                     Clear
                  </Button>
               </div>
            </div>
         )}
         <div className="min-h-0 flex-1">
            {isSearching ? (
               <div className="h-full overflow-y-auto px-6 pb-6">
                  <SearchIssues
                     issues={searchIssues}
                     selectedIssueIdentifier={selectedIssueIdentifier}
                     selectedIssueIds={selectedIssueIds}
                     onSelectIssue={onSelectIssue}
                     onToggleIssueSelection={onToggleIssueSelection}
                  />
               </div>
            ) : viewType === 'graph' ? (
               <Suspense fallback={<div className="h-full w-full bg-container" aria-busy="true" />}>
                  <IssueDependencyGraph
                     issues={displayIssues}
                     selectedIssueIdentifier={selectedIssueIdentifier}
                     onSelectIssue={onSelectIssue}
                  />
               </Suspense>
            ) : viewType === 'list' ? (
               <VirtualizedIssuesList
                  groups={virtualizedGroups}
                  priorities={initialPriorities}
                  selectedIssueIdentifier={selectedIssueIdentifier}
                  selectedIssueIds={selectedIssueIds}
                  collapsedParentIds={collapsedParentIds}
                  onSelectIssue={onSelectIssue}
                  onToggleIssueSelection={onToggleIssueSelection}
                  onToggleParentCollapse={onToggleParentCollapse}
                  onToggleStatusCollapse={onToggleStatusCollapse}
                  completedSummary={completedSummary}
               />
            ) : (
               <div className={cn('h-full overflow-auto', isViewTypeGrid && 'overflow-x-auto')}>
                  <div className={cn(isViewTypeGrid && 'flex h-full gap-3 px-2 py-2 min-w-max')}>
                     {displayGroups.map((group) => {
                        const statusItem = statuses.find((status) => status.id === group.id) ?? {
                           id: group.id,
                           name: group.name,
                           color: group.color,
                           icon: () => null,
                        };
                        const statusIssues = group.issues;

                        return (
                           <GroupIssues
                              key={statusItem.id}
                              status={statusItem}
                              issues={statusIssues}
                              count={statusIssues.length}
                              selectedIssueIdentifier={selectedIssueIdentifier}
                              selectedIssueIds={selectedIssueIds}
                              onSelectIssue={onSelectIssue}
                              onToggleIssueSelection={onToggleIssueSelection}
                              collapsedParentIds={collapsedParentIds}
                              isCollapsed={collapsedStatusIds.has(statusItem.id)}
                              onToggleParentCollapse={onToggleParentCollapse}
                              onToggleStatusCollapse={onToggleStatusCollapse}
                              allowCreate={group.isStatusGroup}
                              priorities={initialPriorities}
                           />
                        );
                     })}
                     {showCompletedSummary && (
                        <CompletedIssuesSummary
                           color={completedStatus.color}
                           count={completedIssuesCount}
                           isGrid={isViewTypeGrid}
                        />
                     )}
                  </div>
               </div>
            )}
         </div>
         {!isSearching && hiddenByFiltersCount > 0 && (
            <HiddenByFiltersFooter count={hiddenByFiltersCount} onClear={onClearFilters} />
         )}
      </div>
   );
}

// The board always groups by status; the list follows the configured grouping.
function buildWorkspaceIssueGroups(
   issues: Issue[],
   display: IssueDisplayConfig,
   showEmptyStatuses: boolean,
   options: Parameters<typeof buildIssueDisplayGroups>[2]
) {
   return buildIssueDisplayGroups(
      issues,
      {
         ...display,
         showEmptyGroups: display.showEmptyGroups && showEmptyStatuses,
         ...(display.viewType === 'list' ? {} : { groupBy: 'status' as const }),
      },
      options
   );
}

function HiddenByFiltersFooter({ count, onClear }: { count: number; onClear?: () => void }) {
   return (
      <div
         className="flex h-9 shrink-0 items-center justify-center gap-3 border-t border-border/60 px-6 text-xs text-muted-foreground"
         role="status"
      >
         <span>
            <span className="font-medium text-foreground tabular-nums">
               {count} {count === 1 ? 'issue hidden' : 'issues hidden'}
            </span>{' '}
            by filters
         </span>
         {onClear ? (
            <button
               type="button"
               onClick={onClear}
               className="inline-flex items-center gap-1 rounded-sm transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
               Clear filters
               <X className="size-3" aria-hidden="true" />
            </button>
         ) : null}
      </div>
   );
}

function CompletedIssuesSummary({
   color,
   count,
   isGrid,
}: {
   color: string;
   count: number;
   isGrid: boolean;
}) {
   return (
      <div
         className={cn(
            'flex items-center text-sm text-muted-foreground',
            isGrid ? 'h-full w-[348px] shrink-0 rounded-md px-3' : 'h-10 border-t px-6'
         )}
         style={{
            backgroundColor: `${color}08`,
            borderColor: `${color}24`,
         }}
      >
         <span>
            {count} {count === 1 ? 'issue completado' : 'issues completados'}
         </span>
      </div>
   );
}
