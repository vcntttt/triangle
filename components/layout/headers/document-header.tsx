'use client';

import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';

// Leads back to where the document is listed: its project's Docs tab, or the workspace.
export function DocumentHeader({
   project,
   title,
   outline,
   actions,
}: {
   project?: { name: string; slug: string } | null;
   title?: string;
   // Takes the place of the title where both do not fit.
   outline?: ReactNode;
   actions?: ReactNode;
}) {
   const linkClassName = 'shrink-0 text-muted-foreground hover:text-foreground';

   return (
      <div className="flex min-h-10 w-full items-center justify-between gap-3 border-b px-4 py-1.5">
         <div className="flex min-w-0 items-center gap-1.5 text-sm">
            <SidebarTrigger className="mr-0.5 shrink-0" />
            {!title ? (
               <h1 className="font-medium">Docs</h1>
            ) : (
               <div
                  className={cn(
                     'min-w-0 items-center gap-1.5',
                     outline ? 'hidden @2xl/main:flex' : 'flex'
                  )}
               >
                  {project ? (
                     <Link
                        to="/projects/$projectSlug"
                        params={{ projectSlug: project.slug }}
                        search={{ tab: 'docs' }}
                        className={linkClassName}
                     >
                        {project.name}
                     </Link>
                  ) : (
                     <Link to="/docs" className={linkClassName}>
                        Docs
                     </Link>
                  )}
                  <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate font-medium">{title}</span>
               </div>
            )}
            {outline}
         </div>
         {actions}
      </div>
   );
}
