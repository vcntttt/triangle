import { Link } from '@tanstack/react-router';
import { Copy, Pencil, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
   ContextMenu,
   ContextMenuContent,
   ContextMenuItem,
   ContextMenuSeparator,
   ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { experimentCategoryOptions, type ExperimentItem } from '@/lib/experiments';
import { ExperimentStatusMenu } from './experiment-status';
import { useExperimentActions } from './use-experiment-actions';

export function ExperimentCard({
   experiment,
   onOpen,
   onEdit,
   onDelete,
}: {
   experiment: ExperimentItem;
   onOpen: () => void;
   onEdit: () => void;
   onDelete: () => void;
}) {
   const { changeStatus, copyPrompt } = useExperimentActions(experiment);
   const category = experimentCategoryOptions.find((item) => item.id === experiment.category);

   return (
      <ContextMenu>
         <ContextMenuTrigger asChild>
            <li className="relative flex min-w-0 flex-col gap-2 rounded-xl border p-4 transition-colors hover:bg-popover">
               {/* The title button stretches over the card; other controls sit above it. */}
               <button
                  type="button"
                  onClick={onOpen}
                  className="text-left font-semibold leading-snug after:absolute after:inset-0 after:rounded-xl focus-visible:outline-hidden focus-visible:after:ring-2 focus-visible:after:ring-ring"
               >
                  {experiment.title}
               </button>
               <p className="line-clamp-4 text-[13px] leading-relaxed wrap-anywhere text-muted-foreground">
                  {experiment.prompt ?? experiment.description}
               </p>
               <div className="mt-auto flex min-w-0 items-center gap-2 pt-1">
                  <div className="relative">
                     <ExperimentStatusMenu status={experiment.status} onChange={changeStatus} />
                  </div>
                  <span className="shrink-0 text-xs text-muted-foreground">{category?.label}</span>
                  {experiment.projectName ? (
                     <span className="truncate text-xs text-muted-foreground">
                        {experiment.projectName}
                     </span>
                  ) : null}
                  {experiment.issueIdentifier ? (
                     <Link
                        to="/issues/$issueIdentifier"
                        params={{ issueIdentifier: experiment.issueIdentifier }}
                        className="relative shrink-0 text-xs text-muted-foreground hover:text-foreground hover:underline"
                     >
                        {experiment.issueIdentifier}
                     </Link>
                  ) : null}
                  {experiment.prompt ? (
                     <Button
                        variant="ghost"
                        size="icon"
                        className="relative ml-auto size-8 shrink-0"
                        onClick={copyPrompt}
                        aria-label={`Copy prompt: ${experiment.title}`}
                        title="Copy prompt"
                     >
                        <Copy className="size-4" />
                     </Button>
                  ) : null}
               </div>
            </li>
         </ContextMenuTrigger>
         <ContextMenuContent className="w-56">
            {experiment.prompt ? (
               <ContextMenuItem onSelect={copyPrompt}>
                  <Copy className="size-4" />
                  Copy prompt
               </ContextMenuItem>
            ) : null}
            <ContextMenuItem onSelect={onEdit}>
               <Pencil className="size-4" />
               Edit experiment
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem variant="destructive" onSelect={onDelete}>
               <Trash2 className="size-4" />
               Delete
            </ContextMenuItem>
         </ContextMenuContent>
      </ContextMenu>
   );
}
