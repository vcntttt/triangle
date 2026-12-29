'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { AuthorAvatar, AuthorSource, resolveAuthor } from '@/components/common/author';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { usePendingAction } from '@/hooks/use-pending-action';
import { useViewerUser } from '@/hooks/use-viewer-user';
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
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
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

export interface RestoredText {
   title: string;
   body: string;
}

// Who changed a document or an issue description, what each one changed, and a way back. Restoring
// adds a version instead of dropping the later ones.
export function VersionHistory({
   target,
   initialNumber,
   onRestore,
   onClose,
}: {
   target: string;
   initialNumber?: number;
   onRestore: (text: RestoredText) => Promise<unknown>;
   onClose: () => void;
}) {
   const viewer = useViewerUser();
   const { data: versions } = useQuery(textVersionsQuery(target));
   const [selected, setSelected] = useState(initialNumber);
   const latest = versions?.[0]?.number;
   const number = selected ?? latest;
   const { data: version } = useQuery({
      ...textVersionQuery(target, number ?? 0),
      enabled: number !== undefined,
   });
   const [isRestoring, runRestore] = usePendingAction();

   const restore = () =>
      runRestore(async () => {
         if (!version) return;
         try {
            await onRestore({ title: version.title, body: version.body });
            toast.success(`Version ${version.number} restored`);
            onClose();
         } catch (error) {
            toast.error(getErrorMessage(error, 'Could not restore this version.'));
         }
      });

   return (
      <Dialog open onOpenChange={(open) => !open && onClose()}>
         <DialogContent className="flex h-[min(44rem,calc(100svh-2rem))] flex-col gap-0 p-0 sm:max-w-5xl">
            <div className="flex min-h-14 shrink-0 items-center gap-3 pr-14 pl-5">
               <DialogTitle className="text-base">Version history</DialogTitle>
               <DialogDescription className="sr-only">
                  Choose a version to see who wrote it and what it changed.
               </DialogDescription>
               {version && number !== latest ? (
                  <Button
                     size="xs"
                     variant="secondary"
                     className="ml-auto"
                     disabled={isRestoring}
                     onClick={() => void restore()}
                  >
                     Restore version {number}
                  </Button>
               ) : null}
            </div>
            <div className="flex min-h-0 flex-1 flex-col md:flex-row">
               <ol
                  aria-label="Versions"
                  className="max-h-[38%] shrink-0 space-y-0.5 overflow-y-auto px-3 pb-3 md:max-h-none md:w-72"
               >
                  {versions === undefined
                     ? [0, 1, 2].map((item) => (
                          <li key={item} className="space-y-2 px-2 py-2">
                             <Skeleton className="h-4 w-32" />
                             <Skeleton className="h-3 w-48" />
                          </li>
                       ))
                     : versions.map((item) => {
                          const author = resolveAuthor(item.actorId, viewer);
                          const isSelected = item.number === number;
                          return (
                             <li
                                key={item.number}
                                className={cn(
                                   'relative flex gap-2.5 rounded-md px-2 py-2 transition-colors hover:bg-accent/60',
                                   isSelected && 'bg-accent hover:bg-accent'
                                )}
                             >
                                <AuthorAvatar author={author} className="size-6" />
                                <div className="min-w-0 flex-1 text-xs leading-5">
                                   {/* Stretched over the row; the thread link stays above it. */}
                                   <button
                                      type="button"
                                      aria-current={isSelected}
                                      onClick={() => setSelected(item.number)}
                                      className="block w-full text-left after:absolute after:inset-0 after:rounded-md focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
                                   >
                                      <span className="text-sm font-medium">{author.name}</span>
                                      <span className="float-right text-muted-foreground tabular-nums">
                                         v{item.number}
                                      </span>
                                   </button>
                                   <div className="text-muted-foreground">
                                      {format(new Date(item.createdAt), 'MMM dd, yyyy h:mm a')}
                                   </div>
                                   <div className="[&_a]:relative [&_a]:z-10">
                                      <AuthorSource source={item.source} />
                                   </div>
                                </div>
                             </li>
                          );
                       })}
               </ol>
               <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-5 pt-1 pb-6">
                  {number !== undefined ? (
                     <VersionChanges target={target} number={number} />
                  ) : versions ? (
                     <p className="text-sm text-muted-foreground">
                        Versions appear here from the next edit.
                     </p>
                  ) : null}
               </div>
            </div>
         </DialogContent>
      </Dialog>
   );
}
