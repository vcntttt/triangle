'use client';

import { useMemo, useState, type ComponentProps } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Maximize2 } from 'lucide-react';
import { toast } from 'sonner';
import { AuthorSignature, RelativeTime } from '@/components/common/author';
import type { FunctionReturnType } from 'convex/server';
import type { api } from '@convex/_generated/api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { usePendingAction } from '@/hooks/use-pending-action';
import { getErrorMessage } from '@/lib/error-message';
import { diffTexts, type DiffLine } from '@/lib/text-diff';
import { cn } from '@/lib/utils';
import { textVersionQuery, textVersionsQuery } from '@/src/data/text-versions';

const lineStyles: Record<DiffLine['type'], { sign: string; line: string; word: string }> = {
   context: { sign: ' ', line: 'text-muted-foreground', word: '' },
   removed: {
      sign: '−',
      line: 'bg-red-500/10',
      word: 'rounded-xs bg-red-500/25 line-through decoration-red-500/60',
   },
   added: { sign: '+', line: 'bg-green-500/10', word: 'rounded-xs bg-green-500/25' },
};

const typeNames = { context: null, removed: 'Removed: ', added: 'Added: ' };

function DiffView({ before, after }: { before: string; after: string }) {
   const hunks = useMemo(() => diffTexts(before, after), [before, after]);
   if (!hunks) {
      return <pre className="font-sans text-sm leading-6 whitespace-pre-wrap">{after}</pre>;
   }
   if (hunks.length === 0) {
      return <p className="text-sm text-muted-foreground">The text did not change.</p>;
   }
   return (
      <div className="space-y-6 text-sm leading-6">
         {hunks.map((lines, hunkIndex) => (
            <div key={hunkIndex}>
               {lines.map(({ type, parts }, lineIndex) => {
                  const style = lineStyles[type];
                  return (
                     <div key={lineIndex} className={cn('flex gap-2 px-2', style.line)}>
                        <span aria-hidden="true" className="w-3 shrink-0 font-mono select-none">
                           {style.sign}
                        </span>
                        <span className="min-w-0 flex-1 break-words whitespace-pre-wrap">
                           {typeNames[type] ? (
                              <span className="sr-only">{typeNames[type]}</span>
                           ) : null}
                           {parts.map(({ text, changed }, partIndex) => (
                              <span key={partIndex} className={changed ? style.word : undefined}>
                                 {text}
                              </span>
                           ))}
                        </span>
                     </div>
                  );
               })}
            </div>
         ))}
      </div>
   );
}

function VersionChanges({ target, number }: { target: string; number: number }) {
   const { data: version } = useQuery(textVersionQuery(target, number));
   if (version === undefined) {
      return (
         <div className="space-y-3" aria-busy="true">
            <Skeleton className="h-4 w-3/4 animate-none" />
            <Skeleton className="h-4 w-full animate-none" />
            <Skeleton className="h-4 w-2/3 animate-none" />
         </div>
      );
   }
   if (!version) {
      return <p className="text-sm text-muted-foreground">This version no longer exists.</p>;
   }
   const { previous } = version;
   return (
      <div className="space-y-5">
         {previous && previous.title !== version.title ? (
            <p className="text-sm break-words">
               <span className="text-muted-foreground">Renamed from </span>
               {previous.title}
               <span className="text-muted-foreground"> to </span>
               {version.title}
            </p>
         ) : null}
         {previous ? (
            <DiffView before={previous.body} after={version.body} />
         ) : (
            <pre className="font-sans text-sm leading-6 break-words whitespace-pre-wrap">
               {version.body || 'Empty text.'}
            </pre>
         )}
      </div>
   );
}

type Version = FunctionReturnType<typeof api.textVersions.list>[number];

export interface RestoredText {
   title: string;
   body: string;
}

type Restore = (text: RestoredText) => Promise<unknown>;

// Restoring adds a version instead of dropping the later ones.
function RestoreButton({
   target,
   number,
   onRestore,
   onRestored,
   ...props
}: {
   target: string;
   number: number;
   onRestore: Restore;
   onRestored?: () => void;
} & Pick<ComponentProps<typeof Button>, 'variant' | 'className'>) {
   const { data: version } = useQuery(textVersionQuery(target, number));
   const [isRestoring, runRestore] = usePendingAction();

   const restore = () =>
      runRestore(async () => {
         if (!version) return;
         try {
            await onRestore({ title: version.title, body: version.body });
            toast.success(`Version ${number} restored`);
            onRestored?.();
         } catch (error) {
            toast.error(getErrorMessage(error, 'Could not restore this version.'));
         }
      });

   return (
      <Button
         size="xs"
         disabled={!version || isRestoring}
         onClick={() => void restore()}
         {...props}
      >
         Restore version {number}
      </Button>
   );
}

// Who, how much and when. The whole row opens the version; the signature stays above it.
function VersionRow({
   version,
   isSelected,
   ...props
}: { version: Version; isSelected: boolean } & Pick<
   ComponentProps<'button'>,
   'onClick' | 'aria-expanded' | 'aria-current'
>) {
   const { changes } = version;
   const hasChanges = Boolean(changes && (changes.added || changes.removed));
   return (
      <div
         className={cn(
            'relative flex min-h-9 items-center gap-2 rounded-md px-2 text-[13px] transition-colors duration-100 hover:bg-accent/60',
            isSelected && 'bg-accent hover:bg-accent'
         )}
      >
         <span className="relative z-10 flex min-w-0">
            <AuthorSignature {...version} />
         </span>
         <button
            type="button"
            className="ml-auto flex shrink-0 items-center gap-2.5 text-xs tabular-nums after:absolute after:inset-0 after:rounded-md focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
            {...props}
         >
            <span className="sr-only">Version {version.number}, </span>
            {hasChanges && changes ? (
               <span className="flex gap-1.5 font-medium">
                  {changes.added > 0 ? (
                     <span className="text-green-700 dark:text-green-400">+{changes.added}</span>
                  ) : null}
                  {changes.removed > 0 ? (
                     <span className="text-red-700 dark:text-red-400">−{changes.removed}</span>
                  ) : null}
               </span>
            ) : changes ? (
               <span className="text-muted-foreground">Renamed</span>
            ) : null}
            <RelativeTime value={version.createdAt} className="text-muted-foreground" />
         </button>
      </div>
   );
}

function VersionRowsSkeleton() {
   return [0, 1, 2].map((item) => (
      <div key={item} className="flex min-h-9 items-center justify-between px-2">
         <Skeleton className="h-4 w-24 animate-none" />
         <Skeleton className="h-3 w-16 animate-none" />
      </div>
   ));
}

const emptyHistory = 'Versions appear here from the next edit.';

// The history in a side panel: each version opens in place.
export function VersionList({ target, onRestore }: { target: string; onRestore: Restore }) {
   const { data: versions } = useQuery(textVersionsQuery(target));
   const [openNumber, setOpenNumber] = useState<number | null>(null);
   const [comparing, setComparing] = useState<number | null>(null);

   if (!versions) return <VersionRowsSkeleton />;
   if (versions.length === 0) {
      return <p className="px-2 text-[13px] text-muted-foreground">{emptyHistory}</p>;
   }
   return (
      <>
         <ol className="space-y-0.5">
            {versions.map((version) => {
               const isOpen = version.number === openNumber;
               return (
                  <li key={version.number}>
                     <VersionRow
                        version={version}
                        isSelected={isOpen}
                        aria-expanded={isOpen}
                        onClick={() => setOpenNumber(isOpen ? null : version.number)}
                     />
                     {isOpen ? (
                        <div className="pt-2 pb-4">
                           <div className="max-h-96 overflow-y-auto">
                              <VersionChanges target={target} number={version.number} />
                           </div>
                           <div className="mt-2 flex gap-1">
                              <Button
                                 size="xs"
                                 variant="ghost"
                                 className="text-muted-foreground"
                                 onClick={() => setComparing(version.number)}
                              >
                                 <Maximize2 className="size-3" /> Full view
                              </Button>
                              {version !== versions[0] ? (
                                 <RestoreButton
                                    target={target}
                                    number={version.number}
                                    onRestore={onRestore}
                                    onRestored={() => setOpenNumber(null)}
                                    variant="ghost"
                                    className="text-muted-foreground"
                                 />
                              ) : null}
                           </div>
                        </div>
                     ) : null}
                  </li>
               );
            })}
         </ol>
         {comparing !== null ? (
            <VersionHistory
               target={target}
               initialNumber={comparing}
               onRestore={onRestore}
               onClose={() => setComparing(null)}
            />
         ) : null}
      </>
   );
}

// Who changed a document or an issue description, what each one changed, and a way back.
export function VersionHistory({
   target,
   initialNumber,
   onRestore,
   onClose,
}: {
   target: string;
   initialNumber?: number;
   onRestore: Restore;
   onClose: () => void;
}) {
   const { data: versions } = useQuery(textVersionsQuery(target));
   const [selected, setSelected] = useState(initialNumber);
   const latest = versions?.[0]?.number;
   const number = selected ?? latest;

   return (
      <Dialog open onOpenChange={(open) => !open && onClose()}>
         <DialogContent className="flex h-[min(44rem,calc(100svh-2rem))] flex-col gap-0 p-0 sm:max-w-5xl">
            <div className="flex min-h-14 shrink-0 items-center gap-3 pr-14 pl-5">
               <DialogTitle className="text-base">Version history</DialogTitle>
               <DialogDescription className="sr-only">
                  Choose a version to see who wrote it and what it changed.
               </DialogDescription>
               {number !== undefined && latest !== undefined && number !== latest ? (
                  <RestoreButton
                     target={target}
                     number={number}
                     onRestore={onRestore}
                     onRestored={onClose}
                     variant="secondary"
                     className="ml-auto"
                  />
               ) : null}
            </div>
            <div className="flex min-h-0 flex-1 flex-col md:flex-row">
               <ol
                  aria-label="Versions"
                  className="max-h-[38%] shrink-0 space-y-0.5 overflow-y-auto px-3 pb-3 md:max-h-none md:w-80"
               >
                  {versions === undefined ? (
                     <li>
                        <VersionRowsSkeleton />
                     </li>
                  ) : (
                     versions.map((version) => (
                        <li key={version.number}>
                           <VersionRow
                              version={version}
                              isSelected={version.number === number}
                              aria-current={version.number === number}
                              onClick={() => setSelected(version.number)}
                           />
                        </li>
                     ))
                  )}
               </ol>
               <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-5 pt-1 pb-6">
                  {number !== undefined ? (
                     <VersionChanges target={target} number={number} />
                  ) : versions ? (
                     <p className="text-sm text-muted-foreground">{emptyHistory}</p>
                  ) : null}
               </div>
            </div>
         </DialogContent>
      </Dialog>
   );
}
