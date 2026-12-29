import { v } from 'convex/values';
import { assertValidChart } from '../lib/document-charts';
import { MAX_DOCUMENT_BYTES } from '../lib/document-markdown';
import type { Doc, Id } from './_generated/dataModel';
import type { MutationCtx, QueryCtx } from './_generated/server';
import { removeVersions } from './textVersions';

export const documentSummary = v.object({
   id: v.id('documents'),
   title: v.string(),
   source: v.union(v.literal('triangle'), v.literal('repository')),
   path: v.union(v.string(), v.null()),
   url: v.union(v.string(), v.null()),
   project: v.union(
      v.object({ id: v.id('projects'), name: v.string(), slug: v.string() }),
      v.null()
   ),
   updatedAt: v.number(),
});

export async function summarizeDocument(
   ctx: QueryCtx,
   document: Doc<'documents'>,
   projectCache?: Map<Id<'projects'>, Doc<'projects'> | null>
) {
   let project: Doc<'projects'> | null = null;
   if (document.projectId) {
      if (projectCache?.has(document.projectId)) {
         project = projectCache.get(document.projectId) ?? null;
      } else {
         project = await ctx.db.get(document.projectId);
         projectCache?.set(document.projectId, project);
      }
   }
   return {
      id: document._id,
      title: document.title,
      source: document.source,
      path: document.repositoryFile?.path ?? null,
      url: document.repositoryFile?.url ?? null,
      project: project ? { id: project._id, name: project.name, slug: project.slug } : null,
      updatedAt: document.updatedAt,
   };
}

export async function preloadDocumentProjects(ctx: QueryCtx, documents: Doc<'documents'>[]) {
   const uniqueIds = Array.from(
      new Set(documents.flatMap((document) => (document.projectId ? [document.projectId] : [])))
   );
   const projects = await Promise.all(uniqueIds.map((id) => ctx.db.get(id)));
   return new Map<Id<'projects'>, Doc<'projects'> | null>(
      uniqueIds.map((id, index) => [id, projects[index] ?? null])
   );
}

export async function getDocumentContent(ctx: QueryCtx, documentId: Id<'documents'>) {
   return ctx.db
      .query('documentContents')
      .withIndex('by_document', (q) => q.eq('documentId', documentId))
      .unique();
}

export async function saveDocumentContent(
   ctx: MutationCtx,
   documentId: Id<'documents'>,
   body: string
) {
   if (new TextEncoder().encode(body).length > MAX_DOCUMENT_BYTES) {
      throw new Error('Documents can hold up to 900 KB of text.');
   }
   const content = await getDocumentContent(ctx, documentId);
   if (content) await ctx.db.patch(content._id, { body });
   else await ctx.db.insert('documentContents', { documentId, body });
}

export async function getDocumentChart(ctx: QueryCtx, documentId: Id<'documents'>, name: string) {
   return ctx.db
      .query('documentCharts')
      .withIndex('by_document_name', (q) => q.eq('documentId', documentId).eq('name', name))
      .unique();
}

export async function addDocumentCharts(
   ctx: MutationCtx,
   documentId: Id<'documents'>,
   charts: { name: string; html: string }[],
   body: string
) {
   for (const { name, html } of charts) {
      assertValidChart({ name, html }, body);
      const existing = await getDocumentChart(ctx, documentId, name);
      if (!existing) await ctx.db.insert('documentCharts', { documentId, name, html });
      else if (existing.html !== html) {
         throw new Error(`This document already has a chart named "${name}". Use a new name.`);
      }
   }
}

export async function removeDocumentCompletely(ctx: MutationCtx, documentId: Id<'documents'>) {
   const [content, links, comments, charts] = await Promise.all([
      getDocumentContent(ctx, documentId),
      ctx.db
         .query('documentIssues')
         .withIndex('by_document_issue', (q) => q.eq('documentId', documentId))
         .collect(),
      ctx.db
         .query('documentComments')
         .withIndex('by_document_createdAt', (q) => q.eq('documentId', documentId))
         .collect(),
      ctx.db
         .query('documentCharts')
         .withIndex('by_document_name', (q) => q.eq('documentId', documentId))
         .collect(),
   ]);
   await Promise.all([
      ...links.map((link) => ctx.db.delete(link._id)),
      ...comments.map((comment) => ctx.db.delete(comment._id)),
      ...charts.map((chart) => ctx.db.delete(chart._id)),
      removeVersions(ctx, { documentId }),
      ...(content ? [ctx.db.delete(content._id)] : []),
      ctx.db.delete(documentId),
   ]);
}

export async function listIssueDocuments(ctx: QueryCtx, issueId: Id<'issues'>) {
   const links = await ctx.db
      .query('documentIssues')
      .withIndex('by_issue', (q) => q.eq('issueId', issueId))
      .collect();
   const documents = await Promise.all(links.map((link) => ctx.db.get(link.documentId)));
   return Promise.all(
      documents
         .filter((document) => document !== null)
         .map((document) => summarizeDocument(ctx, document))
   );
}

export async function getProjectRepository(ctx: QueryCtx, projectId: Id<'projects'>) {
   return ctx.db
      .query('projectRepositories')
      .withIndex('by_project', (q) => q.eq('projectId', projectId))
      .unique();
}

export async function listRepositoryDocuments(ctx: QueryCtx, projectId: Id<'projects'>) {
   return ctx.db
      .query('documents')
      .withIndex('by_project_source_updatedAt', (q) =>
         q.eq('projectId', projectId).eq('source', 'repository')
      )
      .collect();
}

// Repository documents can be read again from Git, so disconnecting drops them.
export async function removeProjectRepository(ctx: MutationCtx, projectId: Id<'projects'>) {
   const [repository, documents] = await Promise.all([
      getProjectRepository(ctx, projectId),
      listRepositoryDocuments(ctx, projectId),
   ]);
   await Promise.all(documents.map((document) => removeDocumentCompletely(ctx, document._id)));
   if (repository) await ctx.db.delete(repository._id);
}

// Documents written in Triangle outlive their project; there is no other copy of them.
export async function releaseProjectDocuments(ctx: MutationCtx, projectId: Id<'projects'>) {
   await removeProjectRepository(ctx, projectId);
   const documents = await ctx.db
      .query('documents')
      .withIndex('by_project_source_updatedAt', (q) =>
         q.eq('projectId', projectId).eq('source', 'triangle')
      )
      .collect();
   await Promise.all(
      documents.map((document) => ctx.db.patch(document._id, { projectId: undefined }))
   );
}
