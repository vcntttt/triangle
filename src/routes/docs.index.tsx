import { useState } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { DocumentListActions } from '@/components/common/documents/document-list-actions';
import {
   DocumentRows,
   DocumentSearchResults,
   RepositoryDocumentGroups,
} from '@/components/common/documents/documents-list';
import { DocumentHeader } from '@/components/layout/headers/document-header';
import MainLayout from '@/components/layout/main-layout';
import { documentListQuery } from '@/src/data/documents';

export const Route = createFileRoute('/docs/')({
   loader: ({ context }) => context.queryClient.ensureQueryData(documentListQuery()),
   head: () => ({ meta: [{ title: 'Docs | Triangle' }] }),
   component: DocsPage,
});

function DocsPage() {
   const { data: documents } = useSuspenseQuery(documentListQuery());
   const [query, setQuery] = useState('');
   const written = documents.filter((document) => document.source === 'triangle');
   const fromRepositories = documents.filter((document) => document.source === 'repository');

   return (
      <MainLayout headersNumber={1} header={<DocumentHeader />}>
         <div className="mx-auto w-full max-w-4xl space-y-6 px-3 py-6 sm:px-6">
            <DocumentListActions query={query} onQueryChange={setQuery} />
            {query.trim() ? (
               <DocumentSearchResults query={query} />
            ) : (
               <>
                  {written.length > 0 ? (
                     <DocumentRows documents={written} showProject />
                  ) : (
                     <p className="px-3 text-sm text-muted-foreground">
                        Keep plans, research and notes here, inside a project or on their own.
                     </p>
                  )}
                  {fromRepositories.length > 0 ? (
                     <section className="space-y-1">
                        <h2 className="px-3 text-xs font-medium text-muted-foreground">
                           From repositories
                        </h2>
                        <RepositoryDocumentGroups documents={fromRepositories} />
                     </section>
                  ) : null}
               </>
            )}
         </div>
      </MainLayout>
   );
}
