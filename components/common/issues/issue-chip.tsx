import * as React from 'react';
import { cn } from '@/lib/utils';

export const issueChipClassName =
   'inline-flex h-7 max-w-full shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-input bg-secondary/70 px-2.5 text-xs font-medium text-secondary-foreground transition-colors duration-150 hover:bg-accent';

// Row metadata chips (labels, project): quiet outline; rows clip whole chips that don't fit instead of squeezing them.
export const issueMetaChipClassName =
   'h-[22px] max-w-40 shrink-0 rounded-full px-2 border-input bg-transparent text-xs font-[450] text-muted-foreground hover:bg-transparent';

export const issueChipIconClassName = 'size-3.5 shrink-0 text-muted-foreground';

export const issueChipDotClassName = 'size-2 shrink-0 rounded-full';

export function IssueChip({ className, children, ...props }: React.ComponentProps<'span'>) {
   return (
      <span className={cn(issueChipClassName, className)} {...props}>
         {children}
      </span>
   );
}
