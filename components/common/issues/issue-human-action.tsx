import { Hand } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function HumanActionBadge({ action }: { action: string }) {
   return (
      <span
         role="img"
         title={action}
         aria-label={`Te toca: ${action}`}
         className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/12 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-300"
      >
         <Hand className="size-3" aria-hidden="true" />
         <span className="hidden sm:inline">Te toca</span>
      </span>
   );
}

// The action an agent left for the human. "Listo" clears it, so the next agent can close the issue.
export function IssueHumanAction({ action, onDone }: { action: string; onDone: () => void }) {
   return (
      <section
         aria-label="Te toca"
         className="flex items-start gap-3 rounded-lg bg-amber-500/10 px-3.5 py-3"
      >
         <Hand
            className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-300"
            aria-hidden="true"
         />
         <p className="min-w-0 flex-1 break-words text-sm leading-5 text-foreground">
            <span className="font-medium text-amber-800 dark:text-amber-300">Te toca:</span>{' '}
            {action}
         </p>
         <Button type="button" size="xs" variant="secondary" onClick={onDone}>
            Listo
         </Button>
      </section>
   );
}
