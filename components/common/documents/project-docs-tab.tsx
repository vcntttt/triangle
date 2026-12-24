'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Skeleton } from '@/components/ui/skeleton';
import { documentListQuery } from '@/src/data/documents';
import { DocumentListActions } from './document-list-actions';
import { DocumentRows, DocumentSearchResults } from './documents-list';
import { ProjectRepository } from './project-repository';

export function ProjectDocsTab({ projectId }: { projectId: string }) {
   const { data: documents } = useQuery(documentListQuery(projectId));
   const [query, setQuery] = useState('');

   const written = documents?.filter((document) => document.source === 'triangle') ?? [];
   const fromRepository = documents?.filter((document) => document.source === 'repository') ?? [];

   return (
      <div className="mx-auto w-full max-w-4xl space-y-6 px-3 py-6 sm:px-6">
         <DocumentListActions projectId={projectId} query={query} onQueryChange={setQuery} />
         {query.trim() ? (
            <DocumentSearchResults query={query} projectId={projectId} />
         ) : !documents ? (
            <div className="space-y-3 px-3">
               <Skeleton className="h-5 w-2/3 animate-none" />
               <Skeleton className="h-5 w-1/2 animate-none" />
               <Skeleton className="h-5 w-3/5 animate-none" />
            </div>
         ) : (
            <>
               {written.length > 0 ? (
                  <DocumentRows documents={written} />
               ) : (
                  <p className="px-3 text-sm text-muted-foreground">
                     Keep this project’s plans, research and notes here.
                  </p>
               )}
               <section className="space-y-2">
                  <ProjectRepository projectId={projectId} />
                  <DocumentRows documents={fromRepository} />
               </section>
            </>
         )}
      </div>
   );
}
