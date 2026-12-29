'use client';

import { Plus, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SidebarTrigger } from '@/components/ui/sidebar';

export function ExperimentsHeader({
   count,
   query,
   onQueryChange,
   onCreate,
}: {
   count: number;
   query: string;
   onQueryChange: (query: string) => void;
   onCreate: () => void;
}) {
   return (
      <div className="flex min-h-10 w-full items-center justify-between gap-3 border-b px-4 py-1.5">
         <div className="flex min-w-0 flex-1 items-center gap-2">
            <SidebarTrigger />
            <span className="text-sm font-medium">Experiments</span>
            <span className="rounded-md bg-accent px-1.5 py-1 text-xs">{count}</span>
            <div className="relative ml-2 min-w-0 max-w-72 flex-1">
               <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
               <Input
                  type="search"
                  value={query}
                  onChange={(event) => onQueryChange(event.target.value)}
                  placeholder="Search experiments…"
                  aria-label="Search experiments"
                  className="h-7 pl-7 text-sm"
               />
            </div>
         </div>
         <Button size="xs" onClick={onCreate} aria-label="New experiment">
            <Plus className="size-3.5 sm:mr-1" />
            <span className="hidden sm:inline">New experiment</span>
         </Button>
      </div>
   );
}
