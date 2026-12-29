'use client';

import { useMemo } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import type { FunctionReturnType } from 'convex/server';
import { Copy, Download, ExternalLink, MoreHorizontal, Pencil, Trash2, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AuthorSignature, RelativeTime } from '@/components/common/author';
import { getErrorMessage } from '@/lib/error-message';
import type { api } from '@convex/_generated/api';
import { MarkdownContent } from '@/components/common/issues/markdown-content';
import { ProjectSelector } from '@/components/layout/sidebar/create-new-issue/project-selector';
import { Button } from '@/components/ui/button';
import {
   DropdownMenu,
   DropdownMenuContent,
   DropdownMenuItem,
   DropdownMenuSeparator,
   DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useProjectOptions } from '@/hooks/use-project-options';
import { splitLeadingTitle, toMarkdownFile, toMarkdownFileName } from '@/lib/document-markdown';
import { indexDocumentLinks } from '@/lib/document-links';
import { copyIssueText } from '@/lib/issue-clipboard';
import { extractMarkdownHeadings, stripFrontMatter } from '@/lib/markdown-outline';
import { documentListQuery, useDocumentCommands } from '@/src/data/documents';
import { DocumentPanel, DocumentPanelToggle, type PanelState } from './document-panel';

export type DocumentDetail = NonNullable<FunctionReturnType<typeof api.documents.get>>;

export function DocumentActions({
   document,
   onEdit,
   panel,
   onPanelChange,
}: {
   document: DocumentDetail;
   onEdit: () => void;
   panel: PanelState;
   onPanelChange: (panel: PanelState) => void;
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
         <DocumentPanelToggle state={panel} onChange={onPanelChange} />
      </div>
   );
}

// The text of a document as it is read, and its headings.
export function useDocumentText({ body: source, source: kind, title }: DocumentDetail) {
   return useMemo(() => {
      let body = source;
      // A repository file carries its title as a heading, which the page already shows.
      if (kind === 'repository') {
         const text = stripFrontMatter(source);
         const leading = splitLeadingTitle(text);
         body = leading.title === title ? leading.body : text;
      }
      return { body, headings: extractMarkdownHeadings(body) };
   }, [source, kind, title]);
}

export function DocumentView({
   document,
   text: { body, headings },
   panel,
}: {
   document: DocumentDetail;
   text: ReturnType<typeof useDocumentText>;
   panel: PanelState;
}) {
   const { updateDocument, setDocumentIssueLink } = useDocumentCommands();
   const { origin } = document;
   const { data: siblings } = useQuery({
      ...documentListQuery(document.project?.id),
      enabled: document.project !== null,
   });
   const documentLinks = useMemo(() => indexDocumentLinks(siblings), [siblings]);
   const projects = useProjectOptions();

   const run = async (action: Promise<unknown>) => {
      try {
         await action;
      } catch (error) {
         toast.error(getErrorMessage(error, 'Could not update the document.'));
      }
   };

   return (
      <div className="relative flex h-full">
         {/* Its own scroll, starting over with each document. */}
         <div key={document.id} className="min-w-0 flex-1 overflow-y-auto">
            <article className="mx-auto max-w-[49rem] px-5 pt-8 pb-24 sm:px-8">
               <h1 className="text-2xl font-semibold tracking-tight text-balance break-words">
                  {document.title}
               </h1>
               <div className="mt-2 mb-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 text-[13px] text-muted-foreground">
                  {origin ? (
                     <span className="flex min-w-0 items-center gap-1.5">
                        <AuthorSignature {...origin} className="text-foreground" />
                        <span className="shrink-0">
                           wrote this <RelativeTime value={origin.createdAt} />
                        </span>
                     </span>
                  ) : null}
                  {document.source === 'repository' ? (
                     <span className="break-all">{document.path}</span>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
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
                           triggerClassName="-ml-2 h-7 px-2 text-[13px]"
                        />
                     ) : null}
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
                  </div>
               </div>
               {body.trim() ? (
                  <MarkdownContent
                     content={body}
                     variant="document"
                     baseUrl={document.url ?? undefined}
                     documentLinks={documentLinks}
                     documentId={document.id}
                  />
               ) : (
                  <p className="text-sm text-muted-foreground">This document is empty.</p>
               )}
            </article>
         </div>
         <DocumentPanel
            key={`panel-${document.id}`}
            document={document}
            headings={headings}
            state={panel}
         />
      </div>
   );
}
