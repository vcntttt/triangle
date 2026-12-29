'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
   hasOpenKeyboardBlockingLayer,
   isEditableTarget,
} from '@/components/common/shortcuts/keyboard-utils';
import {
   AlertDialog,
   AlertDialogAction,
   AlertDialogCancel,
   AlertDialogContent,
   AlertDialogDescription,
   AlertDialogFooter,
   AlertDialogHeader,
   AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
   experimentCategoryOptions,
   experimentStatusOptions,
   type ExperimentCategory,
   type ExperimentItem,
} from '@/lib/experiments';
import { ExperimentDialog } from './experiment-dialog';
import { ExperimentListItem } from './experiment-list-item';
import { ExperimentReader } from './experiment-reader';
import { copyText, useExperimentActions } from './use-experiment-actions';

type Pending = { id: ExperimentItem['id']; mode: 'edit' | 'delete' };

// The list on the left, the selected prompt beside it. On phones they take turns.
export function ExperimentsBoard({
   experiments,
   query,
}: {
   experiments: ExperimentItem[];
   query: string;
}) {
   const [category, setCategory] = useState<ExperimentCategory | null>(null);
   const [selectedId, setSelectedId] = useState<ExperimentItem['id'] | null>(null);
   const [isReading, setIsReading] = useState(false);
   const [pending, setPending] = useState<Pending | null>(null);
   const readerRef = useRef<HTMLDivElement>(null);

   const needle = query.trim().toLowerCase();
   const matches = experiments.filter(
      (experiment) =>
         (!category || experiment.category === category) &&
         [experiment.title, experiment.description, experiment.prompt]
            .join('\n')
            .toLowerCase()
            .includes(needle)
   );
   const groups = experimentStatusOptions
      .map((option) => ({
         ...option,
         items: matches.filter((experiment) => experiment.status === option.id),
      }))
      .filter((group) => group.items.length > 0);
   const ordered = groups.flatMap((group) => group.items);
   const selected = ordered.find((experiment) => experiment.id === selectedId) ?? ordered[0];
   const pendingExperiment = experiments.find((experiment) => experiment.id === pending?.id);
   const categories = experimentCategoryOptions.filter(
      (option) =>
         option.id === category ||
         experiments.some((experiment) => experiment.category === option.id)
   );

   const select = (id: ExperimentItem['id']) => {
      setSelectedId(id);
      setIsReading(true);
      readerRef.current?.scrollTo({ top: 0 });
   };

   useListShortcuts(ordered, selected, select);

   if (experiments.length === 0) {
      return (
         <div className="flex h-full flex-col items-center justify-center gap-1 p-8 text-center">
            <p className="text-sm font-medium">No experiments yet</p>
            <p className="text-sm text-muted-foreground">
               Save a prompt or an idea here to try it later, without creating an issue.
            </p>
         </div>
      );
   }

   return (
      <div className="flex h-full min-h-0">
         <nav
            aria-label="Experiments"
            className={cn(
               'w-full shrink-0 flex-col gap-3 overflow-y-auto p-2 md:flex md:w-80',
               isReading ? 'hidden' : 'flex'
            )}
         >
            {categories.length > 1 ? (
               <div className="flex gap-1">
                  {categories.map((option) => (
                     <FilterButton
                        key={option.id}
                        active={category === option.id}
                        onClick={() => setCategory(category === option.id ? null : option.id)}
                     >
                        {option.label}
                     </FilterButton>
                  ))}
               </div>
            ) : null}
            {groups.map((group) => (
               <section key={group.id}>
                  <h2 className="px-2.5 py-1.5 text-xs text-muted-foreground">
                     {group.label} <span className="ml-1">{group.items.length}</span>
                  </h2>
                  <ul>
                     {group.items.map((experiment) => (
                        <ExperimentListItem
                           key={experiment.id}
                           experiment={experiment}
                           selected={experiment.id === selected?.id}
                           onSelect={() => select(experiment.id)}
                           onEdit={() => setPending({ id: experiment.id, mode: 'edit' })}
                           onDelete={() => setPending({ id: experiment.id, mode: 'delete' })}
                        />
                     ))}
                  </ul>
               </section>
            ))}
            {ordered.length === 0 ? (
               <p className="p-6 text-center text-sm text-muted-foreground">
                  No experiments match.
               </p>
            ) : null}
         </nav>

         <div
            ref={readerRef}
            className={cn(
               'min-w-0 flex-1 overflow-y-auto bg-background md:block',
               isReading ? 'block' : 'hidden'
            )}
         >
            {selected ? (
               <ExperimentReader
                  experiment={selected}
                  onBack={() => setIsReading(false)}
                  onEdit={() => setPending({ id: selected.id, mode: 'edit' })}
                  onDelete={() => setPending({ id: selected.id, mode: 'delete' })}
               />
            ) : null}
         </div>

         {pendingExperiment && pending?.mode === 'edit' ? (
            <ExperimentDialog
               open
               onOpenChange={() => setPending(null)}
               experiment={pendingExperiment}
            />
         ) : null}
         {pendingExperiment && pending?.mode === 'delete' ? (
            <DeleteExperimentDialog
               experiment={pendingExperiment}
               onClose={() => setPending(null)}
            />
         ) : null}
      </div>
   );
}

// j/k walk the list; Ctrl/Cmd+C copies the prompt when no text is selected (plain c creates issues).
function useListShortcuts(
   ordered: ExperimentItem[],
   selected: ExperimentItem | undefined,
   select: (id: ExperimentItem['id']) => void
) {
   const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
      if (isEditableTarget(event.target) || hasOpenKeyboardBlockingLayer()) return;

      const key = event.key.toLowerCase();
      if ((event.metaKey || event.ctrlKey) && key === 'c') {
         if (!selected?.prompt || !window.getSelection()?.isCollapsed) return;
         event.preventDefault();
         void copyText(selected.prompt);
         return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey || (key !== 'j' && key !== 'k')) return;

      const index = ordered.findIndex((experiment) => experiment.id === selected?.id);
      const next = ordered[index + (key === 'j' ? 1 : -1)];
      if (!next) return;
      event.preventDefault();
      select(next.id);
      document
         .querySelector(`[data-experiment="${next.id}"]`)
         ?.scrollIntoView({ block: 'nearest' });
   });

   useEffect(() => {
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
   }, []);
}

function FilterButton({ active, ...props }: React.ComponentProps<'button'> & { active: boolean }) {
   return (
      <Button
         variant={active ? 'secondary' : 'ghost'}
         size="xs"
         className="gap-1.5"
         aria-pressed={active}
         {...props}
      />
   );
}

function DeleteExperimentDialog({
   experiment,
   onClose,
}: {
   experiment: ExperimentItem;
   onClose: () => void;
}) {
   const { remove } = useExperimentActions(experiment);

   return (
      <AlertDialog open onOpenChange={(open) => !open && onClose()}>
         <AlertDialogContent>
            <AlertDialogHeader>
               <AlertDialogTitle>Delete experiment?</AlertDialogTitle>
               <AlertDialogDescription>
                  “{experiment.title}” will be deleted permanently.
               </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
               <AlertDialogCancel>Cancel</AlertDialogCancel>
               <AlertDialogAction onClick={remove}>Delete</AlertDialogAction>
            </AlertDialogFooter>
         </AlertDialogContent>
      </AlertDialog>
   );
}
