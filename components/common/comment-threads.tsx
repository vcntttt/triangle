'use client';

import { useState } from 'react';
import { ArrowUp, Check } from 'lucide-react';
import { toast } from 'sonner';
import { authorName, AuthorSignature, RelativeTime } from '@/components/common/author';
import { MarkdownContent } from '@/components/common/issues/markdown-content';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { usePendingAction } from '@/hooks/use-pending-action';
import { useViewerUser } from '@/hooks/use-viewer-user';
import { groupThreads, type AgentSource } from '@/lib/authorship';
import { getErrorMessage } from '@/lib/error-message';
import { parseMarkdown, plainText } from '@/lib/markdown-outline';
import { useCommentCommands } from '@/src/data/comments';

interface Comment {
   id: string;
   body: string;
   authorId: string;
   source: AgentSource | null;
   replyTo: string | null;
   resolved: { actorId: string } | null;
   revision?: string;
   createdAt: string | number;
}

type AddComment = (input: { body: string; replyTo?: string }) => Promise<unknown>;

function CommentComposer({
   placeholder,
   onSubmit,
   onCancel,
}: {
   placeholder: string;
   onSubmit: (body: string) => Promise<unknown>;
   onCancel?: () => void;
}) {
   const [body, setBody] = useState('');
   const [isSending, runSend] = usePendingAction();

   const send = () =>
      runSend(async () => {
         if (!body.trim()) return;
         try {
            await onSubmit(body);
            setBody('');
         } catch (error) {
            toast.error(getErrorMessage(error, 'Comment could not be added.'));
         }
      });

   return (
      <div className="space-y-1.5">
         <div className="flex items-end gap-1 rounded-lg bg-muted p-1 pl-3 transition-shadow focus-within:ring-2 focus-within:ring-ring">
            <Textarea
               autoFocus={Boolean(onCancel)}
               value={body}
               onChange={(event) => setBody(event.target.value)}
               onKeyDown={(event) => {
                  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                     event.preventDefault();
                     void send();
                  }
                  if (event.key === 'Escape' && onCancel && !body.trim()) onCancel();
               }}
               placeholder={placeholder}
               aria-label={placeholder}
               rows={1}
               className="field-sizing-content max-h-60 min-h-0 flex-1 resize-none rounded-none border-none bg-transparent px-0 py-1.5 text-sm leading-5 shadow-none focus-visible:ring-0 dark:bg-transparent"
            />
            <Button
               variant="ghost"
               size="icon"
               className="size-8 shrink-0"
               disabled={!body.trim() || isSending}
               onClick={() => void send()}
               aria-label="Send comment"
               title="Send comment (⌘/Ctrl+Enter)"
            >
               <ArrowUp className="size-4" />
            </Button>
         </div>
         {onCancel ? (
            <Button type="button" variant="ghost" size="xs" onClick={onCancel}>
               Cancel
            </Button>
         ) : null}
      </div>
   );
}

function CommentItem({ comment, isOutdated }: { comment: Comment; isOutdated: boolean }) {
   return (
      <div>
         <div className="flex flex-wrap items-center gap-x-2 text-[13px]">
            <AuthorSignature
               actorId={comment.authorId}
               source={comment.source}
               createdAt={comment.createdAt}
            />
            <span className="text-xs text-muted-foreground">
               <RelativeTime value={comment.createdAt} />
               {isOutdated ? (
                  <span title="The document changed after this comment"> · earlier version</span>
               ) : null}
            </span>
         </div>
         <div className="mt-1">
            <MarkdownContent content={comment.body} variant="comment" />
         </div>
      </div>
   );
}

function Thread({
   root,
   replies,
   revision,
   onAdd,
}: {
   root: Comment;
   replies: Comment[];
   revision?: string;
   onAdd: AddComment;
}) {
   const { setCommentResolved } = useCommentCommands();
   const viewer = useViewerUser();
   const [isReplying, setIsReplying] = useState(false);
   const [isExpanded, setIsExpanded] = useState(false);

   const setResolved = async (resolved: boolean) => {
      try {
         await setCommentResolved({ commentId: root.id, resolved });
         setIsExpanded(false);
      } catch (error) {
         toast.error(getErrorMessage(error, 'Could not update the comment.'));
      }
   };

   if (root.resolved && !isExpanded) {
      return (
         <button
            type="button"
            onClick={() => setIsExpanded(true)}
            aria-expanded={false}
            className="flex w-full min-w-0 items-center gap-2 rounded-md text-left text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
         >
            <Check className="size-3.5 shrink-0" />
            <span className="shrink-0">
               Resolved by {authorName(root.resolved.actorId, viewer)}
            </span>
            <span className="truncate">{plainText(parseMarkdown(root.body))}</span>
         </button>
      );
   }

   const isOutdated = (comment: Comment) =>
      revision !== undefined && comment.revision !== undefined && comment.revision !== revision;

   return (
      <div className="group/thread space-y-3">
         <CommentItem comment={root} isOutdated={isOutdated(root)} />
         <div className="space-y-3 pl-5">
            {replies.map((reply) => (
               <CommentItem key={reply.id} comment={reply} isOutdated={isOutdated(reply)} />
            ))}
         </div>
         {isReplying ? (
            <CommentComposer
               placeholder="Write a reply..."
               onCancel={() => setIsReplying(false)}
               onSubmit={async (body) => {
                  await onAdd({ body, replyTo: root.id });
                  setIsReplying(false);
               }}
            />
         ) : (
            <div className="-ml-2 flex gap-1 text-muted-foreground transition-opacity duration-150 focus-within:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover/thread:opacity-100 pointer-fine:focus-within:opacity-100">
               <Button variant="ghost" size="xs" onClick={() => setIsReplying(true)}>
                  Reply
               </Button>
               <Button variant="ghost" size="xs" onClick={() => void setResolved(!root.resolved)}>
                  {root.resolved ? 'Reopen' : 'Resolve'}
               </Button>
            </div>
         )}
      </div>
   );
}

// Comments of an issue or a document. `revision` is the current text of the document, to tell
// which comments were written about an earlier one.
export function CommentThreads({
   comments,
   revision,
   onAdd,
}: {
   comments: Comment[];
   revision?: string;
   onAdd: AddComment;
}) {
   return (
      <section className="space-y-3">
         <h2 className="text-xs font-medium text-muted-foreground">
            Comments
            {comments.length > 0 ? (
               <span className="ml-1 font-normal tabular-nums">{comments.length}</span>
            ) : null}
         </h2>
         <CommentComposer placeholder="Write a comment..." onSubmit={(body) => onAdd({ body })} />
         {comments.length > 0 && (
            <div className="space-y-5 pt-2">
               {groupThreads(comments).map(({ root, replies }) => (
                  <Thread
                     key={root.id}
                     root={root}
                     replies={replies}
                     revision={revision}
                     onAdd={onAdd}
                  />
               ))}
            </div>
         )}
      </section>
   );
}
