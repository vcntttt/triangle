import { useMutation } from 'convex/react';
import { api } from '@convex/_generated/api';

export function useCommentCommands() {
   const addDocumentComment = useMutation(api.comments.addToDocument);
   const setCommentResolved = useMutation(api.comments.setResolved);
   return { addDocumentComment, setCommentResolved };
}
