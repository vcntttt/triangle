import { Link } from '@tanstack/react-router';
import { ChevronLeft, Copy, Pencil, Trash2 } from 'lucide-react';
import { MarkdownContent } from '@/components/common/issues/markdown-content';
import { Button } from '@/components/ui/button';
import { experimentCategoryOptions, type ExperimentItem } from '@/lib/experiments';
import { ExperimentStatusMenu } from './experiment-status';
import { useExperimentActions } from './use-experiment-actions';

// The selected experiment, read in place; editing and promoting live in the form dialog.
export function ExperimentReader({
   experiment,
   onBack,
   onEdit,
   onDelete,
}: {
   experiment: ExperimentItem;
   onBack: () => void;
   onEdit: () => void;
   onDelete: () => void;
}) {
   const { changeStatus, copyPrompt } = useExperimentActions(experiment);
   const category = experimentCategoryOptions.find((item) => item.id === experiment.category);

   return (
      <article className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-5 py-4 pb-12 md:px-8 md:py-7">
         <div className="flex flex-wrap items-center gap-1.5">
            <Button
               variant="ghost"
               size="icon"
               className="size-8 md:hidden"
               onClick={onBack}
               aria-label="Back to list"
            >
               <ChevronLeft className="size-4" />
            </Button>
            <ExperimentStatusMenu status={experiment.status} onChange={changeStatus} />
            <span className="hidden px-1 text-xs text-muted-foreground sm:inline">
               {[category?.label, experiment.projectName].filter(Boolean).join(' · ')}
            </span>
            {experiment.issueIdentifier ? (
               <Link
                  to="/issues/$issueIdentifier"
                  params={{ issueIdentifier: experiment.issueIdentifier }}
                  className="text-xs text-muted-foreground hover:underline"
               >
                  {experiment.issueIdentifier}
               </Link>
            ) : null}
            <span className="flex-1" />
            <Button
               variant="ghost"
               size="icon"
               className="size-8"
               onClick={onEdit}
               aria-label="Edit"
            >
               <Pencil className="size-4" />
            </Button>
            <Button
               variant="ghost"
               size="icon"
               className="size-8"
               onClick={onDelete}
               aria-label="Delete"
            >
               <Trash2 className="size-4" />
            </Button>
            {experiment.prompt ? (
               <Button size="xs" onClick={copyPrompt}>
                  <Copy className="mr-1 size-3.5" /> Copy prompt
               </Button>
            ) : null}
         </div>
         <h1 className="text-xl font-semibold leading-snug text-balance">{experiment.title}</h1>
         {experiment.prompt ? (
            <p className="leading-relaxed wrap-anywhere whitespace-pre-wrap">{experiment.prompt}</p>
         ) : null}
         {experiment.description ? (
            <div className="opacity-80">
               <MarkdownContent content={experiment.description} variant="compact" />
            </div>
         ) : null}
      </article>
   );
}
