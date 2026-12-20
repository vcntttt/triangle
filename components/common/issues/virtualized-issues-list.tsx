'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Issue, Status } from '@/lib/models';
import type { ProjectOptionLike } from '@/lib/projects-presentation';
import { useCreateIssueStore } from '@/store/create-issue-store';
import { useIssueDisplay } from './issues-display-context';
import { getIssueListRows } from './group-issue-rows';
import { IssueGroupHeader } from './group-issues';
import { IssueLine } from './issue-line';

export interface VirtualizedIssueGroup {
   status: Status;
   issues: Issue[];
   isCollapsed: boolean;
   allowCreate: boolean;
}

interface VirtualizedIssuesListProps {
   groups: VirtualizedIssueGroup[];
   priorities: ProjectOptionLike[];
   selectedIssueIdentifier?: string;
   selectedIssueIds: Set<string>;
   collapsedParentIds: ReadonlySet<string>;
   onSelectIssue?: (issue: Issue) => void;
   onToggleIssueSelection?: (issue: Issue) => void;
   onToggleParentCollapse?: (issueId: string) => void;
   onToggleStatusCollapse?: (statusId: string) => void;
   completedSummary?: { color: string; count: number } | null;
}

type VirtualRow =
   | {
        kind: 'header';
        key: string;
        height: number;
        offset: number;
        groupIndex: number;
        status: Status;
        count: number;
        isCollapsed: boolean;
        allowCreate: boolean;
     }
   | {
        kind: 'issue';
        key: string;
        height: number;
        offset: number;
        groupIndex: number;
        issue: Issue;
        nestingLevel: number;
        childrenCount: number;
        completedChildrenCount: number;
     }
   | {
        kind: 'completed-summary';
        key: string;
        height: number;
        offset: number;
        color: string;
        count: number;
     };

const HEADER_HEIGHT = 36;
const ISSUE_ROW_HEIGHT = 41;
const GROUP_END_PADDING = 6;
const COMPLETED_SUMMARY_HEIGHT = 40;
const OVERSCAN_ROWS = 8;
const INITIAL_RENDER_COUNT = 32;

function findRowIndexAtOffset(rows: VirtualRow[], targetOffset: number): number {
   let low = 0;
   let high = rows.length - 1;
   let result = 0;

   while (low <= high) {
      const mid = (low + high) >>> 1;
      if (rows[mid].offset <= targetOffset) {
         result = mid;
         low = mid + 1;
      } else {
         high = mid - 1;
      }
   }

   return result;
}

function GroupHeaderRow({
   status,
   count,
   isCollapsed,
   allowCreate,
   onToggleCollapse,
   onCreate,
}: {
   status: Status;
   count: number;
   isCollapsed: boolean;
   allowCreate: boolean;
   onToggleCollapse?: (statusId: string) => void;
   onCreate: (status: Status) => void;
}) {
   return (
      <div className="h-9 w-full bg-card">
         <IssueGroupHeader
            status={status}
            count={count}
            isCollapsed={isCollapsed}
            allowCreate={allowCreate}
            onToggleCollapse={onToggleCollapse}
            onCreate={onCreate}
         />
      </div>
   );
}

// Muestra solo las filas visibles en el viewport para evitar montar listas largas.
export function VirtualizedIssuesList({
   groups,
   priorities,
   selectedIssueIdentifier,
   selectedIssueIds,
   collapsedParentIds,
   onSelectIssue,
   onToggleIssueSelection,
   onToggleParentCollapse,
   onToggleStatusCollapse,
   completedSummary,
}: VirtualizedIssuesListProps) {
   const display = useIssueDisplay();
   const { openModal } = useCreateIssueStore();
   const scrollRef = useRef<HTMLDivElement>(null);

   const handleCreateInStatus = useCallback(
      (status: Status) => {
         openModal(status, undefined, null);
      },
      [openModal]
   );

   const { rows, totalHeight, headerIndicesByGroup, issueIndexByIdentifier } = useMemo(() => {
      const nextRows: VirtualRow[] = [];
      const nextHeaderIndices: number[] = [];
      const nextIssueIndexByIdentifier = new Map<string, number>();
      let offset = 0;

      groups.forEach((group, groupIndex) => {
         nextHeaderIndices.push(nextRows.length);
         nextRows.push({
            kind: 'header',
            key: `group-header-${group.status.id}`,
            height: HEADER_HEIGHT,
            offset,
            groupIndex,
            status: group.status,
            count: group.issues.length,
            isCollapsed: group.isCollapsed,
            allowCreate: group.allowCreate,
         });
         offset += HEADER_HEIGHT;

         if (!group.isCollapsed) {
            offset += 4;
            const listRows = getIssueListRows(group.issues, display.listMode, collapsedParentIds, {
               kind: 'display',
               display,
               priorities,
            });

            for (const row of listRows) {
               nextIssueIndexByIdentifier.set(row.issue.identifier, nextRows.length);
               nextRows.push({
                  kind: 'issue',
                  key: row.issue.id,
                  height: ISSUE_ROW_HEIGHT,
                  offset,
                  groupIndex,
                  issue: row.issue,
                  nestingLevel: row.nestingLevel,
                  childrenCount: row.childrenCount,
                  completedChildrenCount: row.completedChildrenCount,
               });
               offset += ISSUE_ROW_HEIGHT;
            }

            offset += GROUP_END_PADDING;
         }
      });

      if (completedSummary) {
         nextRows.push({
            kind: 'completed-summary',
            key: 'completed-summary',
            height: COMPLETED_SUMMARY_HEIGHT,
            offset,
            color: completedSummary.color,
            count: completedSummary.count,
         });
         offset += COMPLETED_SUMMARY_HEIGHT;
      }

      return {
         rows: nextRows,
         totalHeight: offset,
         headerIndicesByGroup: nextHeaderIndices,
         issueIndexByIdentifier: nextIssueIndexByIdentifier,
      };
   }, [collapsedParentIds, completedSummary, display, groups, priorities]);

   const [viewportWindow, setViewportWindow] = useState<{
      start: number;
      end: number;
      stickyHeaderIndex: number | null;
   }>(() => ({
      start: 0,
      end: INITIAL_RENDER_COUNT,
      stickyHeaderIndex: null,
   }));

   const computeWindow = useCallback(
      (scrollTop: number, viewportHeight: number) => {
         if (rows.length === 0) {
            return { start: 0, end: 0, stickyHeaderIndex: null };
         }

         const effectiveHeight = viewportHeight > 0 ? viewportHeight : 900;
         const firstVisible = findRowIndexAtOffset(rows, scrollTop);
         const lastVisible = findRowIndexAtOffset(rows, scrollTop + effectiveHeight);
         const start = Math.max(0, firstVisible - OVERSCAN_ROWS);
         const end = Math.min(rows.length, lastVisible + OVERSCAN_ROWS + 1);

         let stickyHeaderIndex: number | null = null;
         if (scrollTop > 0) {
            const topRow = rows[firstVisible];
            if (topRow && topRow.kind !== 'completed-summary') {
               const headerIdx = headerIndicesByGroup[topRow.groupIndex];
               if (headerIdx !== undefined && rows[headerIdx].offset < scrollTop) {
                  stickyHeaderIndex = headerIdx;
               }
            }
         }

         return { start, end, stickyHeaderIndex };
      },
      [headerIndicesByGroup, rows]
   );

   const updateWindowFromDom = useCallback(() => {
      const container = scrollRef.current;
      if (!container) return;

      const next = computeWindow(container.scrollTop, container.clientHeight);
      setViewportWindow((current) =>
         current.start === next.start &&
         current.end === next.end &&
         current.stickyHeaderIndex === next.stickyHeaderIndex
            ? current
            : next
      );
   }, [computeWindow]);

   useEffect(() => {
      const container = scrollRef.current;
      if (!container) return;

      updateWindowFromDom();

      const observer = new ResizeObserver(() => {
         updateWindowFromDom();
      });
      observer.observe(container);

      return () => observer.disconnect();
   }, [updateWindowFromDom]);

   // Mantiene visible el issue seleccionado al navegar con atajos de teclado.
   useEffect(() => {
      if (!selectedIssueIdentifier) return;
      const container = scrollRef.current;
      if (!container) return;

      const rowIndex = issueIndexByIdentifier.get(selectedIssueIdentifier);
      if (rowIndex === undefined) return;

      const row = rows[rowIndex];
      const top = container.scrollTop + HEADER_HEIGHT;
      const bottom = container.scrollTop + container.clientHeight;

      if (row.offset < top) {
         container.scrollTop = Math.max(0, row.offset - HEADER_HEIGHT);
      } else if (row.offset + row.height > bottom) {
         container.scrollTop = row.offset + row.height - container.clientHeight;
      }
   }, [issueIndexByIdentifier, rows, selectedIssueIdentifier]);

   const clampedStart = Math.min(viewportWindow.start, rows.length);
   const clampedEnd = Math.min(viewportWindow.end, rows.length);
   const visibleRows = rows.slice(clampedStart, clampedEnd);
   const stickyHeaderRow =
      viewportWindow.stickyHeaderIndex !== null ? rows[viewportWindow.stickyHeaderIndex] : null;

   return (
      <div ref={scrollRef} onScroll={updateWindowFromDom} className="h-full overflow-auto">
         {stickyHeaderRow && stickyHeaderRow.kind === 'header' ? (
            <div className="sticky top-0 z-20 h-9 w-full shadow-[0_1px_0_0_var(--border)]">
               <GroupHeaderRow
                  status={stickyHeaderRow.status}
                  count={stickyHeaderRow.count}
                  isCollapsed={stickyHeaderRow.isCollapsed}
                  allowCreate={stickyHeaderRow.allowCreate}
                  onToggleCollapse={onToggleStatusCollapse}
                  onCreate={handleCreateInStatus}
               />
            </div>
         ) : null}
         <div
            className="relative w-full"
            style={{
               height: `${totalHeight}px`,
               marginTop: stickyHeaderRow ? `-${HEADER_HEIGHT}px` : undefined,
            }}
         >
            {visibleRows.map((row) => {
               if (row.kind === 'header') {
                  return (
                     <div
                        key={row.key}
                        className="absolute left-0 right-0 z-10"
                        style={{ top: `${row.offset}px`, height: `${row.height}px` }}
                     >
                        <GroupHeaderRow
                           status={row.status}
                           count={row.count}
                           isCollapsed={row.isCollapsed}
                           allowCreate={row.allowCreate}
                           onToggleCollapse={onToggleStatusCollapse}
                           onCreate={handleCreateInStatus}
                        />
                     </div>
                  );
               }

               if (row.kind === 'completed-summary') {
                  return (
                     <div
                        key={row.key}
                        className="absolute left-0 right-0 flex h-10 items-center border-t px-6 text-sm text-muted-foreground"
                        style={{
                           top: `${row.offset}px`,
                           backgroundColor: `${row.color}08`,
                           borderColor: `${row.color}24`,
                        }}
                     >
                        <span>
                           {row.count} {row.count === 1 ? 'issue completado' : 'issues completados'}
                        </span>
                     </div>
                  );
               }

               return (
                  <div
                     key={row.key}
                     className="absolute left-0 right-0"
                     style={{ top: `${row.offset}px`, height: `${row.height}px` }}
                  >
                     <IssueLine
                        issue={row.issue}
                        isActive={selectedIssueIdentifier === row.issue.identifier}
                        isBulkSelected={selectedIssueIds.has(row.issue.id)}
                        nestingLevel={row.nestingLevel}
                        childrenCount={row.childrenCount}
                        completedChildrenCount={row.completedChildrenCount}
                        isCollapsed={collapsedParentIds.has(row.issue.id)}
                        onSelect={onSelectIssue}
                        onToggleSelection={onToggleIssueSelection}
                        onToggleCollapse={onToggleParentCollapse}
                     />
                  </div>
               );
            })}
         </div>
      </div>
   );
}
