'use client';

import { useState } from 'react';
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
import {
   experimentCategoryOptions,
   experimentStatusOptions,
   type ExperimentCategory,
   type ExperimentItem,
   type ExperimentStatus,
} from '@/lib/experiments';
import { ExperimentCard } from './experiment-card';
import { ExperimentDialog } from './experiment-dialog';
import { ExperimentStatusDot } from './experiment-status';
import { ExperimentViewer } from './experiment-viewer';
import { useExperimentActions } from './use-experiment-actions';

type Selection = { id: ExperimentItem['id']; mode: 'view' | 'edit' | 'delete' };

// A catalog of cards filtered by status and category; opening one reads it before editing.
export function ExperimentsBoard({
   experiments,
   query,
}: {
   experiments: ExperimentItem[];
   query: string;
}) {
   const [status, setStatus] = useState<ExperimentStatus | null>(null);
   const [category, setCategory] = useState<ExperimentCategory | null>(null);
   const [selection, setSelection] = useState<Selection | null>(null);
   // Read from the live list, so the open view follows changes made elsewhere.
   const selected = experiments.find((experiment) => experiment.id === selection?.id);
   const close = () => setSelection(null);

   if (experiments.length === 0) {
      return (
         <div className="flex flex-1 flex-col items-center justify-center gap-1 p-8 text-center">
            <p className="text-sm font-medium">No experiments yet</p>
            <p className="text-sm text-muted-foreground">
               Save a prompt or an idea here to try it later, without creating an issue.
            </p>
         </div>
      );
   }

   const needle = query.trim().toLowerCase();
   const matches = experiments.filter(
      (experiment) =>
         (!category || experiment.category === category) &&
         [experiment.title, experiment.description, experiment.prompt]
            .join('\n')
            .toLowerCase()
            .includes(needle)
   );
   const visible = matches.filter((experiment) => !status || experiment.status === status);
   const statusTabs = experimentStatusOptions
      .map((option) => ({
         ...option,
         count: matches.filter((experiment) => experiment.status === option.id).length,
      }))
      .filter((option) => option.count > 0 || option.id === status);
   const categories = experimentCategoryOptions.filter(
      (option) =>
         option.id === category ||
         experiments.some((experiment) => experiment.category === option.id)
   );

   return (
      <div className="flex flex-col gap-3 p-3 sm:p-4">
         <div className="flex flex-wrap items-center gap-1">
            <FilterButton active={!status} onClick={() => setStatus(null)}>
               All <span className="text-muted-foreground">{matches.length}</span>
            </FilterButton>
            {statusTabs.map((option) => (
               <FilterButton
                  key={option.id}
                  active={status === option.id}
                  onClick={() => setStatus(option.id)}
               >
                  <ExperimentStatusDot status={option.id} />
                  {option.label} <span className="text-muted-foreground">{option.count}</span>
               </FilterButton>
            ))}
            {categories.length > 1 ? (
               <div className="ml-auto flex gap-1">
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
         </div>

         {visible.length === 0 ? (
            <p className="p-12 text-center text-sm text-muted-foreground">No experiments match.</p>
         ) : (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(280px,100%),1fr))] gap-3">
               {visible.map((experiment) => (
                  <ExperimentCard
                     key={experiment.id}
                     experiment={experiment}
                     onOpen={() => setSelection({ id: experiment.id, mode: 'view' })}
                     onEdit={() => setSelection({ id: experiment.id, mode: 'edit' })}
                     onDelete={() => setSelection({ id: experiment.id, mode: 'delete' })}
                  />
               ))}
            </ul>
         )}

         {selected && selection?.mode === 'view' ? (
            <ExperimentViewer
               experiment={selected}
               onClose={close}
               onEdit={() => setSelection({ id: selected.id, mode: 'edit' })}
               onDelete={() => setSelection({ id: selected.id, mode: 'delete' })}
            />
         ) : null}
         {selected && selection?.mode === 'edit' ? (
            <ExperimentDialog open onOpenChange={close} experiment={selected} />
         ) : null}
         {selected && selection?.mode === 'delete' ? (
            <DeleteExperimentDialog experiment={selected} onClose={close} />
         ) : null}
      </div>
   );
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
