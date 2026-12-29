'use client';

import { useMemo, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import type { FunctionReturnType } from 'convex/server';
import {
   Copy,
   Download,
   ExternalLink,
   FilePlus2,
   History,
   MoreHorizontal,
   Pencil,
   Trash2,
   X,
} from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { toast } from 'sonner';
import { AuthorSource, resolveAuthor } from '@/components/common/author';
import { CommentThreads } from '@/components/common/comment-threads';
import { getErrorMessage } from '@/lib/error-message';
import type { api } from '@convex/_generated/api';
import { MarkdownContent } from '@/components/common/issues/markdown-content';
import { DocumentOutline } from '@/components/common/projects/document-outline';
import { ProjectSelector } from '@/components/layout/sidebar/create-new-issue/project-selector';
import { Button } from '@/components/ui/button';
import {
   DropdownMenu,
   DropdownMenuContent,
   DropdownMenuItem,
   DropdownMenuSeparator,
   DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { VersionHistory } from '@/components/common/version-history';
import { useProjectOptions } from '@/hooks/use-project-options';
import { useViewerUser } from '@/hooks/use-viewer-user';
import { splitLeadingTitle, toMarkdownFile, toMarkdownFileName } from '@/lib/document-markdown';
import { copyIssueText } from '@/lib/issue-clipboard';
import { extractMarkdownHeadings } from '@/lib/markdown-outline';
import { cn } from '@/lib/utils';
import { useCommentCommands } from '@/src/data/comments';
import { useDocumentCommands } from '@/src/data/documents';

export type DocumentDetail = NonNullable<FunctionReturnType<typeof api.documents.get>>;

export function DocumentActions({
   document,
   onEdit,
}: {
   document: DocumentDetail;
   onEdit: () => void;
}) {
   const navigate = useNavigate();
   const { deleteDocument } = useDocumentCommands();
   const isWritten = document.source === 'triangle';
   const markdown = isWritten ? toMarkdownFile(document.title, document.body) : document.body;
   const fileName = document.path?.split('/').at(-1) ?? toMarkdownFileName(document.title);

   const download = () => {
      const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown' }));
      const link = window.document.createElement('a');
      link.href = url;
      link.download = fileName;
      link.click();
      URL.revokeObjectURL(url);
   };

   const remove = async () => {
      if (!window.confirm(`Delete “${document.title}”? This cannot be undone.`)) return;
      try {
         await deleteDocument({ documentId: document.id });
         toast.success('Document deleted');
         await navigate({ to: '/docs' });
      } catch (error) {
         toast.error(getErrorMessage(error, 'Could not delete the document.'));
      }
   };

   return (
      <div className="flex shrink-0 items-center gap-1">
         {isWritten ? (
            <Button size="xs" variant="ghost" onClick={onEdit}>
               <Pencil className="size-3.5" /> Edit
            </Button>
         ) : document.url ? (
            <Button size="xs" variant="ghost" asChild>
               <a href={document.url} target="_blank" rel="noreferrer">
                  <ExternalLink className="size-3.5" /> Open in GitHub
               </a>
            </Button>
         ) : null}
         <DropdownMenu>
            <DropdownMenuTrigger asChild>
               <Button
                  size="icon"
                  variant="ghost"
                  className="size-7"
                  aria-label="Document actions"
                  title="More actions"
               >
                  <MoreHorizontal className="size-4 text-muted-foreground" />
               </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
               <DropdownMenuItem onSelect={() => void copyIssueText(markdown, 'Markdown')}>
                  <Copy className="size-4" /> Copy Markdown
               </DropdownMenuItem>
               <DropdownMenuItem onSelect={download}>
                  <Download className="size-4" /> Download .md
               </DropdownMenuItem>
               {isWritten ? (
                  <>
                     <DropdownMenuSeparator />
                     <DropdownMenuItem variant="destructive" onSelect={() => void remove()}>
                        <Trash2 className="size-4" /> Delete document
                     </DropdownMenuItem>
                  </>
               ) : null}
            </DropdownMenuContent>
         </DropdownMenu>
      </div>
   );
}

export function DocumentView({ document }: { document: DocumentDetail }) {
   const { updateDocument, setDocumentIssueLink } = useDocumentCommands();
   const { addDocumentComment } = useCommentCommands();
   const viewer = useViewerUser();
   const [isHistoryOpen, setIsHistoryOpen] = useState(false);
   const { latestVersion, origin } = document;
   const projects = useProjectOptions();
   // A repository file carries its title as a heading, which the page already shows.
   const body = useMemo(() => {
      if (document.source === 'triangle') return document.body;
      const leading = splitLeadingTitle(document.body);
      return leading.title === document.title ? leading.body : document.body;
   }, [document.body, document.source, document.title]);
   const headings = useMemo(() => extractMarkdownHeadings(body), [body]);

   const run = async (action: Promise<unknown>) => {
      try {
         await action;
      } catch (error) {
         toast.error(getErrorMessage(error, 'Could not update the document.'));
      }
   };

   return (
      <div
         className={cn(
            'mx-auto grid w-full max-w-3xl gap-10 px-5 py-8',
            headings.length > 1 && 'xl:max-w-6xl xl:grid-cols-[minmax(0,1fr)_240px]'
         )}
      >
         <article className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight text-balance break-words">
               {document.title}
            </h1>
            <div className="mt-2 mb-8 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
               {document.source === 'triangle' ? (
                  <ProjectSelector
                     project={projects.find(({ id }) => id === document.project?.id)}
                     onChange={(project) =>
                        void run(
                           updateDocument({
                              documentId: document.id,
                              projectId: project?.id ?? null,
                           })
                        )
                     }
                     showShortcut={false}
                     variant="ghost"
                     size="sm"
                     triggerClassName="-ml-2 h-7 px-2 text-xs"
                  />
               ) : (
                  <span className="break-all">{document.path}</span>
               )}
               {document.issues.map((issue) => (
                  <span key={issue.id} className="group inline-flex items-center gap-0.5">
                     <Link
                        to="/issues/$issueIdentifier"
                        params={{ issueIdentifier: issue.identifier }}
                        title={issue.title}
                        className="hover:text-foreground hover:underline"
                     >
                        {issue.identifier}
                     </Link>
                     <button
                        type="button"
                        aria-label={`Unlink ${issue.identifier}`}
                        title="Unlink"
                        onClick={() =>
                           void run(
                              setDocumentIssueLink({
                                 documentId: document.id,
                                 issue: issue.id,
                                 linked: false,
                              })
                           )
                        }
                        className="inline-flex size-5 items-center justify-center rounded-sm hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                     >
                        <X className="size-3" />
                     </button>
                  </span>
               ))}
               {origin ? (
                  <span className="flex w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                     <span className="inline-flex items-center gap-1">
                        <FilePlus2 className="size-3.5" />
                        <span suppressHydrationWarning>
                           {resolveAuthor(origin.actorId, viewer).name} created{' '}
                           {formatDistanceToNow(origin.createdAt, { addSuffix: true })}
                        </span>
                     </span>
                     <AuthorSource source={origin.source} />
                  </span>
               ) : null}
               {latestVersion && latestVersion.number !== origin?.number ? (
                  <span className="flex w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                     <button
                        type="button"
                        title="Version history"
                        onClick={() => setIsHistoryOpen(true)}
                        className="inline-flex items-center gap-1 rounded-sm hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                     >
                        <History className="size-3.5" />
                        <span suppressHydrationWarning>
                           {resolveAuthor(latestVersion.actorId, viewer).name} edited{' '}
                           {formatDistanceToNow(latestVersion.createdAt, { addSuffix: true })}
                        </span>
                     </button>
                     <AuthorSource source={latestVersion.source} />
                  </span>
               ) : null}
            </div>
            {body.trim() ? (
               <MarkdownContent
                  content={body}
                  variant="document"
                  baseUrl={document.url ?? undefined}
               />
            ) : (
               <p className="text-sm text-muted-foreground">This document is empty.</p>
            )}
            <div className="mt-12">
               <CommentThreads
                  key={document.id}
                  comments={document.comments}
                  revision={document.revision}
                  onAdd={(input) => addDocumentComment({ documentId: document.id, ...input })}
               />
            </div>
         </article>
         {headings.length > 1 ? (
            <aside className="hidden min-w-0 xl:block">
               <div className="sticky top-8 max-h-[calc(100svh-8rem)] overflow-y-auto">
                  <DocumentOutline headings={headings} />
               </div>
            </aside>
         ) : null}
         {isHistoryOpen ? (
            <VersionHistory
               target={document.id}
               onRestore={(text) =>
                  updateDocument({
                     documentId: document.id,
                     ...text,
                     expectedUpdatedAt: document.updatedAt,
                  })
               }
               onClose={() => setIsHistoryOpen(false)}
            />
         ) : null}
      </div>
   );
}
