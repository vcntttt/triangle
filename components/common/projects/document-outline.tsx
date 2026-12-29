'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
   DropdownMenu,
   DropdownMenuContent,
   DropdownMenuItem,
   DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { outlineSections, type MarkdownHeading, type OutlineSection } from '@/lib/markdown-outline';
import { cn } from '@/lib/utils';

// A section counts as being read once its heading gets this close to the top of the text.
const READING_LINE = 72;

function scrollParent(element: HTMLElement) {
   let parent = element.parentElement;
   while (parent && !/auto|scroll/.test(getComputedStyle(parent).overflowY)) {
      parent = parent.parentElement;
   }
   return parent;
}

// Skips the router, which would take the change for a navigation and scroll back to the section.
function rememberSection(id: string | null) {
   const { pathname, search } = window.location;
   const url = `${pathname}${search}${id ? `#${encodeURIComponent(id)}` : ''}`;
   History.prototype.replaceState.call(window.history, window.history.state, '', url);
}

function useActiveHeading(headings: MarkdownHeading[], trackUrl: boolean) {
   const [activeId, setActiveId] = useState<string | null>(null);

   useEffect(() => {
      const elements = headings.flatMap(({ id }) => document.getElementById(id) ?? []);
      const scroller = elements[0] && scrollParent(elements[0]);
      if (!scroller) return;

      let current: string | null = null;
      const update = () => {
         const line = scroller.getBoundingClientRect().top + READING_LINE;
         const isAtEnd =
            scroller.scrollTop > 0 &&
            scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
         const active = isAtEnd
            ? elements.at(-1)
            : elements.findLast((element) => element.getBoundingClientRect().top <= line);
         const next = active?.id ?? null;
         if (next === current) return false;
         current = next;
         setActiveId(next);
         return true;
      };
      // Only scrolling writes the address: on arrival it already says where to go.
      const onScroll = () => {
         if (update() && trackUrl) rememberSection(current);
      };

      update();
      scroller.addEventListener('scroll', onScroll, { passive: true });
      return () => scroller.removeEventListener('scroll', onScroll);
   }, [headings, trackUrl]);

   return activeId;
}

// The section being read, among the ones the outline lists.
function useOutline(headings: MarkdownHeading[], trackUrl = false) {
   const sections = useMemo(() => outlineSections(headings), [headings]);
   const activeId = useActiveHeading(headings, trackUrl);
   const read = headings.slice(0, headings.findIndex(({ id }) => id === activeId) + 1);
   const active = sections.findLast((section) => read.some(({ id }) => id === section.id));
   return { sections, active, hasNumbers: sections.some(({ number }) => number !== null) };
}

function SectionLabel({ section, hasNumbers }: { section: OutlineSection; hasNumbers: boolean }) {
   return (
      <>
         {hasNumbers ? (
            <span className="w-5.5 shrink-0 font-normal tabular-nums">{section.number}</span>
         ) : null}
         <span className="min-w-0 text-pretty break-words">{section.title}</span>
      </>
   );
}

// The sections of the text next to it, following the reading. The list ends in a fade, over its
// own bottom padding when there is nothing else below.
export function DocumentOutline({
   headings,
   trackUrl,
}: {
   headings: MarkdownHeading[];
   // Keeps the section in the address, to come back to it or share it.
   trackUrl?: boolean;
}) {
   const { sections, active, hasNumbers } = useOutline(headings, trackUrl);
   const listRef = useRef<HTMLDivElement>(null);

   useEffect(() => {
      const list = listRef.current;
      const current = list?.querySelector<HTMLElement>('[aria-current]');
      if (!list) return;
      const top = current ? current.offsetTop - list.offsetTop : 0;
      if (top < list.scrollTop + 28 || top > list.scrollTop + list.clientHeight - 72) {
         list.scrollTop = current ? top - list.clientHeight / 2 : 0;
      }
   }, [active]);

   if (sections.length === 0) return null;

   return (
      <nav aria-label="On this page" className="flex min-h-0 flex-col">
         <h2 className="shrink-0 px-2 pb-1.5 text-xs font-medium text-muted-foreground">
            On this page
         </h2>
         <div
            ref={listRef}
            className="min-h-0 [scrollbar-width:none] overflow-y-auto mask-b-from-[calc(100%-2rem)] pb-8"
         >
            {sections.map((section) => (
               <a
                  key={section.id}
                  href={`#${section.id}`}
                  aria-current={section === active ? 'location' : undefined}
                  className={cn(
                     'flex rounded-md px-2 py-[0.3125rem] text-[13px] leading-[1.125rem] text-muted-foreground transition-colors duration-100 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset',
                     section === active && 'font-medium text-foreground'
                  )}
               >
                  <SectionLabel section={section} hasNumbers={hasNumbers} />
               </a>
            ))}
         </div>
      </nav>
   );
}

// The same outline where there is no room for it next to the text.
export function DocumentOutlineMenu({
   headings,
   className,
}: {
   headings: MarkdownHeading[];
   className?: string;
}) {
   const { sections, active, hasNumbers } = useOutline(headings);

   return (
      <DropdownMenu>
         <DropdownMenuTrigger asChild>
            <Button
               size="xs"
               variant="ghost"
               aria-label={`On this page: ${active?.title ?? 'start'}`}
               className={cn(
                  'min-w-0 shrink justify-start font-normal @2xl/main:max-w-64 @2xl/main:shrink-0',
                  className
               )}
            >
               {active?.number ? (
                  <span className="text-muted-foreground tabular-nums">{active.number}</span>
               ) : null}
               <span className="truncate">{active?.title ?? 'On this page'}</span>
               <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
            </Button>
         </DropdownMenuTrigger>
         <DropdownMenuContent
            align="start"
            className="max-h-(--radix-dropdown-menu-content-available-height) w-96 max-w-[calc(100vw-1rem)] overflow-y-auto"
         >
            {sections.map((section) => (
               <DropdownMenuItem
                  key={section.id}
                  asChild
                  className={cn(
                     'items-start gap-0 py-1.5 leading-[1.125rem] text-muted-foreground',
                     section === active && 'font-medium text-foreground'
                  )}
               >
                  <a
                     href={`#${section.id}`}
                     aria-current={section === active ? 'location' : undefined}
                  >
                     <SectionLabel section={section} hasNumbers={hasNumbers} />
                  </a>
               </DropdownMenuItem>
            ))}
         </DropdownMenuContent>
      </DropdownMenu>
   );
}
