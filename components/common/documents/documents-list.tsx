'use client';

import { useDeferredValue } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { FunctionReturnType } from 'convex/server';
import { format } from 'date-fns';
import { ChevronRight, FileCode2, FileText } from 'lucide-react';
import type { api } from '@convex/_generated/api';
import { documentSearchQuery } from '@/src/data/documents';

export type DocumentItem = FunctionReturnType<typeof api.documents.list>[number];

// Documents written in Triangle, most recent first. The project is redundant inside a project.
export function DocumentRows({
   documents,
   showProject = false,
}: {
   documents: DocumentItem[];
   showProject?: boolean;
}) {
   return (
      <ul>
         {documents.map((document) => (
            <DocumentRow key={document.id} document={document} showProject={showProject} />
         ))}
      </ul>
   );
}

function DocumentRow({
   document,
   showProject,
   excerpt,
}: {
   document: Omit<DocumentItem, 'origin'>;
   showProject: boolean;
   excerpt?: string;
}) {
   const Icon = document.source === 'repository' ? FileCode2 : FileText;
   const detail = excerpt || (document.path === document.title ? null : document.path);

   return (
      <li>
         <Link
            to="/docs/$documentId"
            params={{ documentId: document.id }}
            className="flex items-start gap-3 rounded-md px-3 py-2 transition-colors outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring"
         >
            <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 flex-1">
               <span className="block truncate text-sm font-medium">{document.title}</span>
               {detail ? (
                  <span className="block truncate text-xs text-muted-foreground">{detail}</span>
               ) : null}
            </span>
            {showProject && document.project ? (
               <span className="mt-0.5 hidden max-w-40 shrink-0 truncate text-xs text-muted-foreground sm:block">
                  {document.project.name}
               </span>
            ) : null}
            {document.source === 'triangle' ? (
               <span
                  className="mt-0.5 shrink-0 text-xs tabular-nums text-muted-foreground"
                  suppressHydrationWarning
               >
                  {format(new Date(document.updatedAt), 'MMM dd, yyyy')}
               </span>
            ) : null}
         </Link>
      </li>
   );
}

// Repository documents can be many, so the workspace view keeps each project folded.
export function RepositoryDocumentGroups({ documents }: { documents: DocumentItem[] }) {
   const groups = Object.values(
      Object.groupBy(documents, (document) => document.project?.id ?? '')
   ).filter((group) => group !== undefined);

   return groups
      .toSorted((left, right) =>
         (left[0].project?.name ?? '').localeCompare(right[0].project?.name ?? '')
      )
      .map((group) => (
         <details key={group[0].project?.id} className="group">
            <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md px-3 py-2 text-sm font-medium outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
               <ChevronRight className="size-4 text-muted-foreground group-open:rotate-90" />
               <span className="truncate">{group[0].project?.name}</span>
               <span className="text-xs font-normal tabular-nums text-muted-foreground">
                  {group.length}
               </span>
            </summary>
            <div className="pl-4">
               <DocumentRows documents={group} />
            </div>
         </details>
      ));
}

export function DocumentSearchResults({ query, projectId }: { query: string; projectId?: string }) {
   const text = useDeferredValue(query.trim());
   const { data: results } = useQuery({
      ...documentSearchQuery(text, projectId),
      enabled: text.length > 0,
      placeholderData: (previous) => previous,
   });

   if (!results) return null;
   if (results.length === 0) {
      return (
         <p className="px-3 py-2 text-sm text-muted-foreground">No documents match “{text}”.</p>
      );
   }
   return (
      <ul>
         {results.map((document) => (
            <DocumentRow
               key={document.id}
               document={document}
               showProject={!projectId}
               excerpt={document.excerpt}
            />
         ))}
      </ul>
   );
}
