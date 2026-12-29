import { Button } from '@/components/ui/button';
import {
   DropdownMenu,
   DropdownMenuContent,
   DropdownMenuItem,
   DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { experimentStatusOptions, type ExperimentStatus } from '@/lib/experiments';
import { cn } from '@/lib/utils';

export function ExperimentStatusDot({ status }: { status: ExperimentStatus }) {
   const option = experimentStatusOptions.find((item) => item.id === status);
   return <span aria-hidden className={cn('size-3 shrink-0 rounded-full border-2', option?.dot)} />;
}

export function ExperimentStatusMenu({
   status,
   onChange,
}: {
   status: ExperimentStatus;
   onChange: (status: ExperimentStatus) => void;
}) {
   return (
      <DropdownMenu>
         <DropdownMenuTrigger asChild>
            <Button variant="secondary" size="xs" className="gap-1.5" aria-label="Change status">
               <ExperimentStatusDot status={status} />
               {experimentStatusOptions.find((item) => item.id === status)?.label}
            </Button>
         </DropdownMenuTrigger>
         <DropdownMenuContent align="start">
            {experimentStatusOptions.map((option) => (
               <DropdownMenuItem key={option.id} onSelect={() => onChange(option.id)}>
                  <ExperimentStatusDot status={option.id} />
                  {option.label}
               </DropdownMenuItem>
            ))}
         </DropdownMenuContent>
      </DropdownMenu>
   );
}
