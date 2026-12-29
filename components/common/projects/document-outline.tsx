'use client';

import { useEffect, useRef, useState } from 'react';
import type { MarkdownHeading } from '@/lib/markdown-outline';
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

// The sections of the text next to it, following the reading. Subsections show only under the
// section being read, so a long document keeps a short outline.
export function DocumentOutline({
   headings,
   trackUrl = false,
   onNavigate,
}: {
   headings: MarkdownHeading[];
   // Keeps the section in the address, to come back to it or share it.
   trackUrl?: boolean;
   onNavigate?: () => void;
}) {
   const activeId = useActiveHeading(headings, trackUrl);
   const listRef = useRef<HTMLDivElement>(null);

   useEffect(() => {
      const list = listRef.current;
      const active = list?.querySelector<HTMLElement>('[aria-current]');
      if (!list || !active) return;
      const top = active.offsetTop - list.offsetTop;
      if (top < list.scrollTop + 28 || top > list.scrollTop + list.clientHeight - 56) {
         list.scrollTop = top - list.clientHeight / 2;
      }
   }, [activeId]);

   if (headings.length === 0) return null;

   const topLevel = Math.min(...headings.map(({ level }) => level));
   const hasOneSection = headings.filter(({ level }) => level === topLevel).length === 1;
   const activeIndex = headings.findIndex(({ id }) => id === activeId);
   const activeSection = headings.findLast(
      ({ level }, index) => index <= activeIndex && level === topLevel
   )?.id;
   let section: string | undefined;

   return (
      <nav aria-label="On this page" className="flex min-h-0 flex-col">
         <h2 className="shrink-0 px-2 pb-1.5 text-xs font-medium text-muted-foreground">
            On this page
         </h2>
         <div ref={listRef} className="min-h-0 overflow-y-auto overscroll-contain">
            {headings.map((heading) => {
               const isSection = heading.level === topLevel;
               if (isSection) section = heading.id;
               const isShown =
                  isSection ||
                  (heading.level === topLevel + 1 && (hasOneSection || section === activeSection));
               if (!isShown) return null;
               const isActive = heading.id === activeId;
               return (
                  <a
                     key={heading.id}
                     href={`#${heading.id}`}
                     title={heading.text}
                     aria-current={isActive ? 'location' : undefined}
                     onClick={onNavigate}
                     className={cn(
                        'block truncate rounded-md px-2 py-1 text-[13px] leading-[1.125rem] text-muted-foreground transition-colors duration-100 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset',
                        !isSection && 'pl-5.5',
                        heading.id === activeSection && 'font-medium text-foreground',
                        isActive && 'bg-accent text-foreground'
                     )}
                  >
                     {heading.text}
                  </a>
               );
            })}
         </div>
      </nav>
   );
}
