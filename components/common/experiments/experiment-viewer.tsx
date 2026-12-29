import { Link } from '@tanstack/react-router';
import { Copy, Pencil, Trash2 } from 'lucide-react';
import { MarkdownContent } from '@/components/common/issues/markdown-content';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import type { ExperimentItem } from '@/lib/experiments';
import { ExperimentStatusMenu } from './experiment-status';
import { useExperimentActions } from './use-experiment-actions';

// Read-first view of one experiment; editing and promoting live in the form dialog.
export function ExperimentViewer({
   experiment,
   onClose,
   onEdit,
   onDelete,
}: {
   experiment: ExperimentItem;
   onClose: () => void;
   onEdit: () => void;
   onDelete: () => void;
}) {
   const { changeStatus, copyPrompt } = useExperimentActions(experiment);

   return (
      <Dialog open onOpenChange={(open) => !open && onClose()}>
         <DialogContent className="flex max-h-[88dvh] flex-col gap-0 p-0 sm:max-w-3xl">
            <div className="flex items-center gap-1 py-3 pr-13 pl-4">
               <ExperimentStatusMenu status={experiment.status} onChange={changeStatus} />
               {experiment.issueIdentifier ? (
                  <Link
                     to="/issues/$issueIdentifier"
                     params={{ issueIdentifier: experiment.issueIdentifier }}
                     className="ml-1 text-xs text-muted-foreground hover:underline"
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
            <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-6 pt-2 pb-8 sm:px-8">
               <DialogTitle className="text-xl leading-snug">{experiment.title}</DialogTitle>
               <DialogDescription className="sr-only">Experiment details</DialogDescription>
               {experiment.prompt ? (
                  <p className="leading-relaxed wrap-anywhere whitespace-pre-wrap">
                     {experiment.prompt}
                  </p>
               ) : null}
               {experiment.description ? (
                  <div className="opacity-60">
                     <MarkdownContent content={experiment.description} variant="compact" />
                  </div>
               ) : null}
            </div>
         </DialogContent>
      </Dialog>
   );
}
