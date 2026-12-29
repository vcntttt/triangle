'use client';

import { useState } from 'react';
import { format } from 'date-fns';
import { ArrowUp, Check, MessageSquare } from 'lucide-react';
import { toast } from 'sonner';
import { AuthorAvatar, AuthorSource, resolveAuthor } from '@/components/common/author';
import { MarkdownContent } from '@/components/common/issues/markdown-content';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { usePendingAction } from '@/hooks/use-pending-action';
import { useViewerUser } from '@/hooks/use-viewer-user';
import { groupThreads, type AgentSource } from '@/lib/authorship';
import { getErrorMessage } from '@/lib/error-message';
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
      <div className="min-w-0 flex-1 space-y-2">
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
            rows={onCancel ? 2 : 3}
            className="min-h-0 resize-none rounded-lg border bg-card px-3.5 py-3 text-sm leading-relaxed"
         />
         <div className="flex items-center justify-end gap-1">
            {onCancel ? (
               <Button type="button" variant="ghost" size="xs" onClick={onCancel}>
                  Cancel
               </Button>
            ) : null}
            <Button
               variant="secondary"
               size="icon"
               className="size-7"
               disabled={!body.trim() || isSending}
               onClick={() => void send()}
               aria-label="Send comment"
               title="Send comment (⌘/Ctrl+Enter)"
            >
               <ArrowUp className="size-4" />
            </Button>
         </div>
      </div>
   );
}

function CommentItem({ comment, isOutdated }: { comment: Comment; isOutdated: boolean }) {
   const author = resolveAuthor(comment.authorId, useViewerUser());
   return (
      <div className="flex gap-3">
         <AuthorAvatar author={author} />
         <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
               <span className="font-medium">{author.name}</span>
               <span className="text-xs text-muted-foreground" suppressHydrationWarning>
                  {format(new Date(comment.createdAt), 'MMM dd, yyyy h:mm a')}
                  {isOutdated ? (
                     <span title="The document changed after this comment"> · earlier version</span>
                  ) : null}
               </span>
            </div>
            <AuthorSource source={comment.source} />
            <div className="mt-1">
               <MarkdownContent content={comment.body} variant="comment" />
            </div>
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
            className="flex w-full min-w-0 items-center gap-3 rounded-md text-left text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
         >
            <span className="flex size-8 shrink-0 items-center justify-center">
               <Check className="size-4" />
            </span>
            <span className="shrink-0">
               Resolved by {resolveAuthor(root.resolved.actorId, viewer).name}
            </span>
            <span className="truncate">{root.body}</span>
         </button>
      );
   }

   const isOutdated = (comment: Comment) =>
      revision !== undefined && comment.revision !== undefined && comment.revision !== revision;

   return (
      <div className="group/thread space-y-3">
         <CommentItem comment={root} isOutdated={isOutdated(root)} />
         <div className="space-y-3 pl-11">
            {replies.map((reply) => (
               <CommentItem key={reply.id} comment={reply} isOutdated={isOutdated(reply)} />
            ))}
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
                  <Button
                     variant="ghost"
                     size="xs"
                     onClick={() => void setResolved(!root.resolved)}
                  >
                     {root.resolved ? 'Reopen' : 'Resolve'}
                  </Button>
               </div>
            )}
         </div>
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
   const viewer = useViewerUser();
   return (
      <section className="space-y-3 pt-4">
         <h2 className="text-xs font-medium text-muted-foreground">
            <MessageSquare className="-mt-0.5 inline-block size-3.5" /> Comments{' '}
            {comments.length > 0 && <span>({comments.length})</span>}
         </h2>
         <div className="flex gap-3">
            <AuthorAvatar author={viewer} />
            <CommentComposer
               placeholder="Write a comment..."
               onSubmit={(body) => onAdd({ body })}
            />
         </div>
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
