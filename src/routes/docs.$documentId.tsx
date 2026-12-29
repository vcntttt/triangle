import { useState } from 'react';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { DocumentEditor } from '@/components/common/documents/document-editor';
import {
   DocumentActions,
   DocumentView,
   useDocumentText,
   type DocumentDetail,
} from '@/components/common/documents/document-view';
import { initialPanelState, type PanelState } from '@/components/common/documents/document-panel';
import { DocumentOutlineMenu } from '@/components/common/projects/document-outline';
import { DocumentHeader } from '@/components/layout/headers/document-header';
import MainLayout from '@/components/layout/main-layout';
import { Button } from '@/components/ui/button';
import { documentListQuery, documentQuery, useDocumentCommands } from '@/src/data/documents';

export const Route = createFileRoute('/docs/$documentId')({
   loader: async ({ context: { queryClient }, params }) => {
      const document = await queryClient.ensureQueryData(documentQuery(params.documentId));
      // Its neighbours, for the sidebar and for the links between them.
      if (document?.project) {
         await queryClient.ensureQueryData(documentListQuery(document.project.id));
      }
      return { title: document?.title };
   },
   head: ({ loaderData }) => ({
      meta: [{ title: `${loaderData?.title ?? 'Document'} | Triangle` }],
   }),
   component: DocumentPage,
});

function DocumentPage() {
   const { documentId } = Route.useParams();
   const { data: document } = useSuspenseQuery(documentQuery(documentId));
   const { updateDocument } = useDocumentCommands();
   const [panel, setPanel] = useState(initialPanelState);
   // The version being edited, so changes that arrive meanwhile do not replace the draft.
   const [editing, setEditing] = useState<typeof document>(null);

   if (editing && editing.id === documentId) {
      return (
         <MainLayout
            headersNumber={1}
            header={<DocumentHeader project={editing.project} title={editing.title} />}
         >
            <DocumentEditor
               documentId={documentId}
               initial={editing}
               onCancel={() => setEditing(null)}
               onSave={async ({ title, body }) => {
                  await updateDocument({
                     documentId,
                     title,
                     body,
                     expectedUpdatedAt: editing.updatedAt,
                  });
                  setEditing(null);
               }}
            />
         </MainLayout>
      );
   }

   if (!document) {
      return (
         <MainLayout headersNumber={1} header={<DocumentHeader title="Document not found" />}>
            <div className="mx-auto flex min-h-96 max-w-3xl flex-col justify-center px-6">
               <h1 className="text-xl font-semibold">Document not found</h1>
               <p className="mt-2 text-sm text-muted-foreground">
                  It may have been deleted, or moved out of its repository.
               </p>
               <Button asChild variant="outline" className="mt-4 w-fit">
                  <Link to="/docs">Back to docs</Link>
               </Button>
            </div>
         </MainLayout>
      );
   }

   return (
      <ReadingPage
         document={document}
         onEdit={() => setEditing(document)}
         panel={panel}
         onPanelChange={setPanel}
      />
   );
}

function ReadingPage({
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
   const text = useDocumentText(document);
   return (
      <MainLayout
         headersNumber={1}
         header={
            <DocumentHeader
               project={document.project}
               title={document.title}
               outline={
                  text.headings.length > 1 ? (
                     <DocumentOutlineMenu
                        headings={text.headings}
                        className={panel.isShownBeside ? '@4xl/main:hidden' : undefined}
                     />
                  ) : null
               }
               actions={
                  <DocumentActions
                     document={document}
                     onEdit={onEdit}
                     panel={panel}
                     onPanelChange={onPanelChange}
                  />
               }
            />
         }
      >
         <DocumentView document={document} text={text} panel={panel} />
      </MainLayout>
   );
}
