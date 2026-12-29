'use client';

import { ArrowUpRight, PanelRight } from 'lucide-react';
import { CommentThreads } from '@/components/common/comment-threads';
import { DocumentOutline } from '@/components/common/projects/document-outline';
import { Button } from '@/components/ui/button';
import { VersionList } from '@/components/common/version-history';
import type { MarkdownHeading } from '@/lib/markdown-outline';
import { cn } from '@/lib/utils';
import { useCommentCommands } from '@/src/data/comments';
import { useDocumentCommands } from '@/src/data/documents';
import type { DocumentDetail } from './document-view';

// Next to the text when it fits, where it starts open; over it otherwise, where it starts closed.
export interface PanelState {
   isShownBeside: boolean;
   isShownOver: boolean;
}

export const initialPanelState: PanelState = { isShownBeside: true, isShownOver: false };

export function DocumentPanelToggle({
   state,
   onChange,
}: {
   state: PanelState;
   onChange: (state: PanelState) => void;
}) {
   const label = 'Contents, history and comments';
   return (
      <>
         <Button
            size="icon"
            variant="ghost"
            className="size-7 @4xl/main:hidden"
            aria-label={label}
            aria-expanded={state.isShownOver}
            title={label}
            onClick={() => onChange({ ...state, isShownOver: !state.isShownOver })}
         >
            <PanelRight className="size-4 text-muted-foreground" />
         </Button>
         <Button
            size="icon"
            variant="ghost"
            className="hidden size-7 @4xl/main:inline-flex"
            aria-label={label}
            aria-expanded={state.isShownBeside}
            title={label}
            onClick={() => onChange({ ...state, isShownBeside: !state.isShownBeside })}
         >
            <PanelRight className="size-4 text-muted-foreground" />
         </Button>
      </>
   );
}

export function DocumentPanel({
   document,
   headings,
   state,
}: {
   document: DocumentDetail;
   headings: MarkdownHeading[];
   state: PanelState;
}) {
   const { updateDocument } = useDocumentCommands();
   const { addDocumentComment } = useCommentCommands();

   return (
      <aside
         aria-label="Document panel"
         className={cn(
            'absolute inset-y-0 right-0 z-10 w-full flex-col border-l bg-container @xl/main:w-88 @xl/main:shadow-xl @4xl/main:static @4xl/main:w-82 @4xl/main:shrink-0 @4xl/main:shadow-none',
            state.isShownOver ? 'flex' : 'hidden',
            state.isShownBeside ? '@4xl/main:flex' : '@4xl/main:hidden'
         )}
      >
         {/* The outline gives way first, down to half the panel; then history and comments scroll. */}
         {headings.length > 1 ? (
            <div
               className="hidden shrink-[9999] flex-col px-3 pt-4 @4xl/main:flex"
               style={{ minHeight: `min(50%, ${headings.length * 1.75 + 4.5}rem)` }}
            >
               <DocumentOutline headings={headings} trackUrl />
            </div>
         ) : null}
         <div className="min-h-0 flex-auto space-y-7 overflow-y-auto overscroll-contain px-3 pt-4 pb-6">
            <section>
               <h2 className="px-2 pb-1.5 text-xs font-medium text-muted-foreground">History</h2>
               {document.source === 'triangle' ? (
                  <VersionList
                     target={document.id}
                     onRestore={(text) =>
                        updateDocument({
                           documentId: document.id,
                           ...text,
                           expectedUpdatedAt: document.updatedAt,
                        })
                     }
                  />
               ) : document.url ? (
                  <a
                     href={document.url.replace('/blob/', '/commits/')}
                     target="_blank"
                     rel="noreferrer"
                     className="mx-2 inline-flex items-center gap-1 rounded-sm text-[13px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                     View commits on GitHub <ArrowUpRight className="size-3" />
                  </a>
               ) : null}
            </section>
            <div className="px-2">
               <CommentThreads
                  comments={document.comments}
                  revision={document.revision}
                  onAdd={(input) => addDocumentComment({ documentId: document.id, ...input })}
               />
            </div>
         </div>
      </aside>
   );
}
