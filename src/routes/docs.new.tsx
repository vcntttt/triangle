import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router';
import { z } from 'zod';
import { DocumentEditor } from '@/components/common/documents/document-editor';
import { DocumentHeader } from '@/components/layout/headers/document-header';
import MainLayout from '@/components/layout/main-layout';
import { useProjectOptions } from '@/hooks/use-project-options';
import { useDocumentCommands } from '@/src/data/documents';

const emptyDocument = { title: '', body: '' };

export const Route = createFileRoute('/docs/new')({
   // The project and issue the document starts attached to, by id.
   validateSearch: z.object({
      project: z.string().optional().catch(undefined),
      issue: z.string().optional().catch(undefined),
   }),
   head: () => ({ meta: [{ title: 'New document | Triangle' }] }),
   component: NewDocumentPage,
});

function NewDocumentPage() {
   const { project: projectId, issue } = Route.useSearch();
   const navigate = useNavigate();
   const router = useRouter();
   const { createDocument } = useDocumentCommands();
   const project = useProjectOptions().find(({ id }) => id === projectId);

   return (
      <MainLayout
         headersNumber={1}
         header={
            <DocumentHeader
               title="New document"
               project={project?.slug ? { name: project.name, slug: project.slug } : null}
            />
         }
      >
         <DocumentEditor
            initial={emptyDocument}
            onCancel={() => router.history.back()}
            onSave={async (draft) => {
               const documentId = await createDocument({ ...draft, projectId, issue });
               await navigate({ to: '/docs/$documentId', params: { documentId }, replace: true });
            }}
         />
      </MainLayout>
   );
}
