import { useCallback, useMemo } from 'react';
import { useUpdatePreferences, useViewerPreferences } from '@/src/data/viewer';
import {
   defaultIssueDisplay,
   type IssueDisplayConfig,
   type IssueDisplayProperty,
   type IssueGroupBy,
   type IssueListMode,
   type IssueOrderBy,
   type IssueOrderDirection,
   type IssueViewType,
} from '@/lib/issue-view';

export type ViewType = IssueViewType;
export type {
   IssueDisplayConfig,
   IssueDisplayProperty,
   IssueGroupBy,
   IssueListMode,
   IssueOrderBy,
   IssueOrderDirection,
};

const emptyObjectiveIssueIds: string[] = [];

export function useViewStore() {
   const preferences = useViewerPreferences();
   const updatePreferences = useUpdatePreferences();
   const storedIssueView = preferences?.issueView;
   const storedVisibleProperties = storedIssueView?.visibleProperties;

   // Mantiene referencias estables para que IssuesDisplayContext y memo(IssueLine) no se invaliden en cada render.
   const visibleProperties = useMemo(
      () => ({
         ...defaultIssueDisplay.visibleProperties,
         ...storedVisibleProperties,
      }),
      [storedVisibleProperties]
   );

   const objectiveIssueIds = storedIssueView?.objectiveIssueIds ?? emptyObjectiveIssueIds;
   const viewType = storedIssueView?.viewType ?? defaultIssueDisplay.viewType;
   const listMode = storedIssueView?.listMode ?? defaultIssueDisplay.listMode;
   const groupBy = storedIssueView?.groupBy ?? defaultIssueDisplay.groupBy;
   const orderBy = storedIssueView?.orderBy ?? defaultIssueDisplay.orderBy;
   const orderDirection = storedIssueView?.orderDirection ?? defaultIssueDisplay.orderDirection;
   const showEmptyGroups = storedIssueView?.showEmptyGroups ?? defaultIssueDisplay.showEmptyGroups;
   const hideCompletedIssues =
      storedIssueView?.hideCompletedIssues ?? defaultIssueDisplay.hideCompletedIssues;
   const showSubissues = storedIssueView?.showSubissues ?? defaultIssueDisplay.showSubissues;
   const showEmptyStatuses = storedIssueView?.showEmptyStatuses ?? showEmptyGroups;

   const setViewType = useCallback(
      (nextViewType: ViewType) => {
         void updatePreferences({ issueView: { viewType: nextViewType } });
      },
      [updatePreferences]
   );
   const setListMode = useCallback(
      (nextListMode: IssueListMode) => {
         void updatePreferences({ issueView: { listMode: nextListMode } });
      },
      [updatePreferences]
   );
   const setGroupBy = useCallback(
      (nextGroupBy: IssueGroupBy) => {
         void updatePreferences({ issueView: { groupBy: nextGroupBy } });
      },
      [updatePreferences]
   );
   const setOrderBy = useCallback(
      (nextOrderBy: IssueOrderBy) => {
         void updatePreferences({ issueView: { orderBy: nextOrderBy } });
      },
      [updatePreferences]
   );
   const setOrderDirection = useCallback(
      (nextOrderDirection: IssueOrderDirection) => {
         void updatePreferences({ issueView: { orderDirection: nextOrderDirection } });
      },
      [updatePreferences]
   );
   const setObjectiveIssueIds = useCallback(
      (nextObjectiveIssueIds: string[]) => {
         void updatePreferences({ issueView: { objectiveIssueIds: nextObjectiveIssueIds } });
      },
      [updatePreferences]
   );
   const setShowEmptyStatuses = useCallback(
      (nextShowEmptyStatuses: boolean) => {
         void updatePreferences({
            issueView: {
               showEmptyStatuses: nextShowEmptyStatuses,
               showEmptyGroups: nextShowEmptyStatuses,
            },
         });
      },
      [updatePreferences]
   );
   const setShowEmptyGroups = useCallback(
      (nextShowEmptyGroups: boolean) => {
         void updatePreferences({
            issueView: {
               showEmptyGroups: nextShowEmptyGroups,
               showEmptyStatuses: nextShowEmptyGroups,
            },
         });
      },
      [updatePreferences]
   );
   const setHideCompletedIssues = useCallback(
      (nextHideCompletedIssues: boolean) => {
         void updatePreferences({ issueView: { hideCompletedIssues: nextHideCompletedIssues } });
      },
      [updatePreferences]
   );
   const setShowSubissues = useCallback(
      (nextShowSubissues: boolean) => {
         void updatePreferences({ issueView: { showSubissues: nextShowSubissues } });
      },
      [updatePreferences]
   );
   const toggleProperty = useCallback(
      (property: IssueDisplayProperty) => {
         void updatePreferences({
            issueView: {
               visibleProperties: {
                  [property]: !visibleProperties[property],
               },
            },
         });
      },
      [updatePreferences, visibleProperties]
   );

   const setDisplay = useCallback(
      (display: Partial<IssueDisplayConfig>) => {
         void updatePreferences({
            issueView: {
               ...display,
               visibleProperties: display.visibleProperties,
            },
         });
      },
      [updatePreferences]
   );

   return {
      viewType,
      listMode,
      groupBy,
      orderBy,
      orderDirection,
      showEmptyGroups,
      hideCompletedIssues,
      showSubissues,
      visibleProperties,
      showEmptyStatuses,
      objectiveIssueIds,
      setViewType,
      setListMode,
      setGroupBy,
      setOrderBy,
      setOrderDirection,
      setObjectiveIssueIds,
      setShowEmptyStatuses,
      setShowEmptyGroups,
      setHideCompletedIssues,
      setShowSubissues,
      toggleProperty,
      setDisplay,
   };
}
