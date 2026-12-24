'use client';

import { useDeferredValue, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { FunctionReturnType } from 'convex/server';
import { ExternalLink, FileCode2, FileText, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { getErrorMessage } from '@/lib/error-message';
import type { api } from '@convex/_generated/api';
import { Button } from '@/components/ui/button';
import {
   Command,
   CommandEmpty,
   CommandGroup,
   CommandInput,
   CommandItem,
   CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { documentListQuery, documentSearchQuery, useDocumentCommands } from '@/src/data/documents';

type IssueDetailData = NonNullable<FunctionReturnType<typeof api.issues.detail>>;

const rowClassName =
   'flex min-w-0 flex-1 items-center gap-2 rounded-md px-2.5 py-1.5 text-sm outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring';

// The issue's documents, plus the links agents attach to it as artifacts.
export function IssueDocuments({
   issueId,
   projectId,
   documents,
   artifacts,
}: {
   issueId: string;
   projectId?: string;
   documents: IssueDetailData['documents'];
   artifacts: IssueDetailData['artifacts'];
}) {
   const { setDocumentIssueLink } = useDocumentCommands();
   const [isPicking, setIsPicking] = useState(false);
   const count = documents.length + artifacts.length;

   const setLinked = async (documentId: string, linked: boolean) => {
      try {
         await setDocumentIssueLink({ documentId, issue: issueId, linked });
      } catch (error) {
         toast.error(getErrorMessage(error, 'Could not change the link.'));
      }
   };

   return (
      <section className="space-y-1">
         <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">
               <FileText className="-mt-0.5 mr-1 inline-block size-3.5" />
               Documents
               {count > 0 ? <span className="text-muted-foreground/70"> ({count})</span> : null}
            </span>
            <Popover open={isPicking} onOpenChange={setIsPicking}>
               <PopoverTrigger asChild>
                  <Button
                     type="button"
                     variant="ghost"
                     size="xs"
                     className="h-6 text-xs text-muted-foreground hover:text-foreground"
                  >
                     Add document
                  </Button>
               </PopoverTrigger>
               <PopoverContent className="w-80 p-0" align="end">
                  <DocumentPicker
                     issueId={issueId}
                     projectId={projectId}
                     linkedIds={new Set(documents.map((document) => document.id as string))}
                     onPick={(documentId) => {
                        setIsPicking(false);
                        void setLinked(documentId, true);
                     }}
                  />
               </PopoverContent>
            </Popover>
         </div>
         {count > 0 ? (
            <ul className="-mx-2.5">
               {documents.map((document) => {
                  const Icon = document.source === 'repository' ? FileCode2 : FileText;
                  return (
                     <li key={document.id} className="flex items-center gap-1">
                        <Link
                           to="/docs/$documentId"
                           params={{ documentId: document.id }}
                           className={rowClassName}
                        >
                           <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                           <span className="truncate">{document.title}</span>
                        </Link>
                        <button
                           type="button"
                           onClick={() => void setLinked(document.id, false)}
                           aria-label={`Unlink ${document.title}`}
                           title="Unlink"
                           className="inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground"
                        >
                           <X className="size-3.5" />
                        </button>
                     </li>
                  );
               })}
               {artifacts.map((artifact) => (
                  <li key={artifact.id} className="flex">
                     <a
                        href={artifact.url}
                        target="_blank"
                        rel="noreferrer"
                        title={artifact.description ?? artifact.url}
                        className={rowClassName}
                     >
                        <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className="truncate">{artifact.title}</span>
                     </a>
                  </li>
               ))}
            </ul>
         ) : null}
      </section>
   );
}

// Starts with the project's documents and searches all of them once there is text.
function DocumentPicker({
   issueId,
   projectId,
   linkedIds,
   onPick,
}: {
   issueId: string;
   projectId?: string;
   linkedIds: Set<string>;
   onPick: (documentId: string) => void;
}) {
   const [query, setQuery] = useState('');
   const text = useDeferredValue(query.trim());
   const suggestions = useQuery({ ...documentListQuery(projectId), enabled: !text });
   const found = useQuery({ ...documentSearchQuery(text), enabled: Boolean(text) });
   const { data } = text ? found : suggestions;
   const options = data?.filter((document) => !linkedIds.has(document.id)).slice(0, 20);

   return (
      <Command shouldFilter={false}>
         <CommandInput value={query} onValueChange={setQuery} placeholder="Search documents…" />
         <CommandList>
            {options ? <CommandEmpty>No documents found.</CommandEmpty> : null}
            {options?.length ? (
               <CommandGroup>
                  {options.map((document) => (
                     <CommandItem
                        key={document.id}
                        value={document.id}
                        onSelect={() => onPick(document.id)}
                     >
                        <div className="min-w-0">
                           <div className="truncate">{document.title}</div>
                           {document.path || document.project ? (
                              <div className="truncate text-xs text-muted-foreground">
                                 {document.path ?? document.project?.name}
                              </div>
                           ) : null}
                        </div>
                     </CommandItem>
                  ))}
               </CommandGroup>
            ) : null}
         </CommandList>
         <Button size="sm" variant="ghost" className="m-1 justify-start" asChild>
            <Link to="/docs/new" search={{ project: projectId, issue: issueId }}>
               <Plus className="size-3.5" /> New document
            </Link>
         </Button>
      </Command>
   );
}
