import { v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import type { MutationCtx, QueryCtx } from './_generated/server';
import { agentSource } from './agentSource';
import { authorOf, mutation } from './authorship';
import { latestVersion } from './textVersions';

type Comment = Doc<'issueComments'> | Doc<'documentComments'>;

const author = { actorId: v.string(), source: v.union(agentSource, v.null()) };

export const documentComment = v.object({
   id: v.id('documentComments'),
   body: v.string(),
   authorId: v.string(),
   source: v.union(agentSource, v.null()),
   replyTo: v.union(v.id('documentComments'), v.null()),
   resolved: v.union(v.object({ ...author, at: v.number() }), v.null()),
   // The text the author had in front of them: a version number, or the Git blob of the file.
   revision: v.string(),
   createdAt: v.number(),
});

export function serializeThreadFields(comment: Comment) {
   const { resolved } = comment;
   return {
      source: comment.source ?? null,
      resolved: resolved ? { ...resolved, source: resolved.source ?? null } : null,
   };
}

export async function documentRevision(ctx: QueryCtx, document: Doc<'documents'>) {
   if (document.repositoryFile) return document.repositoryFile.sha;
   // Without history yet, the stored text is what the first edit will keep as version 1.
   return String((await latestVersion(ctx, { documentId: document._id }))?.number ?? 1);
}

export async function listDocumentComments(ctx: QueryCtx, documentId: Id<'documents'>) {
   const comments = await ctx.db
      .query('documentComments')
      .withIndex('by_document_createdAt', (q) => q.eq('documentId', documentId))
      .collect();
   return comments.map((comment) => ({
      id: comment._id,
      body: comment.body,
      authorId: comment.authorId,
      ...serializeThreadFields(comment),
      replyTo: comment.replyTo ?? null,
      revision: comment.revision,
      createdAt: comment.createdAt,
   }));
}

export function requireBody(body: string) {
   const trimmed = body.trim();
   if (!trimmed) throw new Error('Comment body is required.');
   return trimmed;
}

// Threads have one level, and an answer brings a resolved one back.
export async function joinThread<Id extends Comment['_id']>(
   ctx: MutationCtx,
   parent: { _id: Id; replyTo?: Id }
) {
   const threadId = parent.replyTo ?? parent._id;
   await ctx.db.patch<'issueComments' | 'documentComments'>(threadId, { resolved: undefined });
   return threadId;
}

// Comments never touch the document, so they do not interrupt whoever is editing it, and
// documents read from GitHub accept them too.
export const addToDocument = mutation({
   args: { documentId: v.string(), body: v.string(), replyTo: v.optional(v.string()) },
   returns: v.id('documentComments'),
   handler: async (ctx, input) => {
      const documentId = ctx.db.normalizeId('documents', input.documentId);
      const document = documentId && (await ctx.db.get(documentId));
      if (!document) throw new Error('Document not found.');

      let replyTo: Id<'documentComments'> | undefined;
      if (input.replyTo) {
         const parentId = ctx.db.normalizeId('documentComments', input.replyTo);
         const parent = parentId && (await ctx.db.get(parentId));
         if (parent?.documentId !== document._id) {
            throw new Error('The comment to reply to is not in this document.');
         }
         replyTo = await joinThread(ctx, parent);
      }
      const { actorId, source } = authorOf(ctx);
      return ctx.db.insert('documentComments', {
         documentId: document._id,
         body: requireBody(input.body),
         authorId: actorId,
         source,
         replyTo,
         revision: await documentRevision(ctx, document),
         createdAt: Date.now(),
      });
   },
});

// Resolves or reopens a whole thread, of a document or of an issue, from any of its comments.
export const setResolved = mutation({
   args: { commentId: v.string(), resolved: v.boolean() },
   returns: v.null(),
   handler: async (ctx, input) => {
      const id =
         ctx.db.normalizeId('documentComments', input.commentId) ??
         ctx.db.normalizeId('issueComments', input.commentId);
      const comment = id && (await ctx.db.get(id));
      if (!comment) throw new Error('Comment not found.');
      await ctx.db.patch(comment.replyTo ?? comment._id, {
         resolved: input.resolved ? { ...authorOf(ctx), at: Date.now() } : undefined,
      });
      return null;
   },
});
