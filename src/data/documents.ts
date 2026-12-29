import { convexQuery } from '@convex-dev/react-query';
import { useMutation } from 'convex/react';
import { api } from '@convex/_generated/api';

export function documentListQuery(projectId?: string) {
   return convexQuery(api.documents.list, { projectId });
}

export function documentSearchQuery(query: string, projectId?: string) {
   return convexQuery(api.documents.search, { query, projectId });
}

export function documentQuery(documentId: string) {
   return convexQuery(api.documents.get, { documentId });
}

export function documentChartQuery(documentId: string, name: string) {
   return convexQuery(api.documents.chart, { documentId, name });
}

export function projectRepositoryQuery(projectId: string) {
   return convexQuery(api.repositories.forProject, { projectId });
}

export function useDocumentCommands() {
   const createDocument = useMutation(api.documents.create);
   const updateDocument = useMutation(api.documents.update);
   const deleteDocument = useMutation(api.documents.remove);
   const setDocumentIssueLink = useMutation(api.documents.setIssueLink);
   const connectRepository = useMutation(api.repositories.connect);

   return {
      createDocument,
      updateDocument,
      deleteDocument,
      setDocumentIssueLink,
      connectRepository,
   };
}
