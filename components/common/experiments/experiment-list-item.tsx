import { Copy, Pencil, Trash2 } from 'lucide-react';
import {
   ContextMenu,
   ContextMenuContent,
   ContextMenuItem,
   ContextMenuSeparator,
   ContextMenuTrigger,
} from '@/components/ui/context-menu';
import type { ExperimentItem } from '@/lib/experiments';
import { cn } from '@/lib/utils';
import { ExperimentStatusDot } from './experiment-status';
import { useExperimentActions } from './use-experiment-actions';

export function ExperimentListItem({
   experiment,
   selected,
   onSelect,
   onEdit,
   onDelete,
}: {
   experiment: ExperimentItem;
   selected: boolean;
   onSelect: () => void;
   onEdit: () => void;
   onDelete: () => void;
}) {
   const { copyPrompt } = useExperimentActions(experiment);

   return (
      <ContextMenu>
         <ContextMenuTrigger asChild>
            <li>
               <button
                  type="button"
                  onClick={onSelect}
                  aria-current={selected || undefined}
                  data-experiment={experiment.id}
                  className={cn(
                     'flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left',
                     selected ? 'bg-accent' : 'hover:bg-popover'
                  )}
               >
                  <span className="mt-1 flex">
                     <ExperimentStatusDot status={experiment.status} />
                  </span>
                  <span className="min-w-0 text-sm font-medium leading-snug wrap-anywhere">
                     {experiment.title}
                  </span>
               </button>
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
