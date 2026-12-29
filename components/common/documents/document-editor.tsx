'use client';

import { useRef, useState } from 'react';
import { useBlocker } from '@tanstack/react-router';
import { toast } from 'sonner';
import { getErrorMessage } from '@/lib/error-message';
import { MarkdownContent } from '@/components/common/issues/markdown-content';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { usePendingAction } from '@/hooks/use-pending-action';

export interface DocumentDraft {
   title: string;
   body: string;
}

// Saves on demand instead of while typing: agents edit these documents too, and `onSave` rejects
// a version that is no longer current. The draft stays on screen when that happens.
export function DocumentEditor({
   documentId,
   initial,
   onSave,
   onCancel,
}: {
   documentId?: string;
   initial: DocumentDraft;
   onSave: (draft: DocumentDraft) => Promise<void>;
   onCancel: () => void;
}) {
   const [draft, setDraft] = useState(initial);
   const [isPreviewing, setIsPreviewing] = useState(false);
   const [isSaving, runSave] = usePendingAction();
   const isDirty = draft.title !== initial.title || draft.body !== initial.body;
   // Saving navigates before React renders the clean state.
   const isLeavingRef = useRef(false);
   const hasUnsavedChanges = () => isDirty && !isLeavingRef.current;

   useBlocker({
      shouldBlockFn: () =>
         hasUnsavedChanges() && !window.confirm('Leave without saving your changes?'),
      enableBeforeUnload: hasUnsavedChanges,
   });

   const save = () =>
      runSave(async () => {
         isLeavingRef.current = true;
         try {
            await onSave(draft);
         } catch (error) {
            isLeavingRef.current = false;
            toast.error(getErrorMessage(error, 'Could not save the document.'));
         }
      });

   const canSave = draft.title.trim().length > 0 && !isSaving;

   return (
      <form
         className="mx-auto w-full max-w-3xl space-y-4 px-5 py-8"
         onSubmit={(event) => {
            event.preventDefault();
            void save();
         }}
         onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && ['s', 'Enter'].includes(event.key)) {
               event.preventDefault();
               if (canSave) void save();
            }
         }}
      >
         <Input
            autoFocus={!initial.title}
            value={draft.title}
            onChange={(event) => setDraft({ ...draft, title: event.target.value })}
            placeholder="Document title"
            aria-label="Document title"
            className="h-auto border-none bg-transparent px-0 text-2xl font-semibold tracking-tight shadow-none focus-visible:ring-0 md:text-2xl dark:bg-transparent"
         />
         {isPreviewing ? (
            <div className="min-h-[50vh]">
               <MarkdownContent content={draft.body} variant="document" documentId={documentId} />
            </div>
         ) : (
            <Textarea
               autoFocus={Boolean(initial.title)}
               value={draft.body}
               onChange={(event) => setDraft({ ...draft, body: event.target.value })}
               placeholder="Write in Markdown…"
               aria-label="Document body"
               className="min-h-[50vh] resize-none font-mono text-sm leading-6"
            />
         )}
         <div className="sticky bottom-0 flex items-center gap-2 bg-container py-3">
            <Button type="submit" size="sm" disabled={!canSave}>
               {isSaving ? 'Saving…' : 'Save'}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
               Cancel
            </Button>
            <Button
               type="button"
               size="sm"
               variant="ghost"
               className="ml-auto"
               aria-pressed={isPreviewing}
               onClick={() => setIsPreviewing(!isPreviewing)}
            >
               {isPreviewing ? 'Write' : 'Preview'}
            </Button>
         </div>
      </form>
   );
}
