import { v } from 'convex/values';
import { dropRepeatedTitle } from '../lib/document-markdown';
import type { Id } from './_generated/dataModel';
import { query, type MutationCtx, type QueryCtx } from './_generated/server';
import { mutation } from './authorship';
import { documentComment, documentRevision, listDocumentComments } from './comments';
import {
   addDocumentCharts,
   documentSummary,
   getDocumentChart,
   getDocumentContent,
   preloadDocumentProjects,
   removeDocumentCompletely,
   saveDocumentContent,
   summarizeDocument,
} from './documentRecords';
import { resolveProject } from './projects';
import {
   latestVersion,
   originalVersion,
   recordVersion,
   summarizeVersion,
   versionSummary,
} from './textVersions';

const chartInput = v.object({ name: v.string(), html: v.string() });

const MAX_LISTED = 500;
const MAX_FOUND = 20;
const EXCERPT_LENGTH = 160;

async function findDocument(ctx: QueryCtx, documentId: string) {
   const id = ctx.db.normalizeId('documents', documentId);
   return id ? ctx.db.get(id) : null;
}

async function loadEditableDocument(ctx: MutationCtx, documentId: string) {
   const document = await findDocument(ctx, documentId);
   if (!document) throw new Error('Document not found.');
   if (document.source === 'repository') {
      throw new Error('This document belongs to its repository. Change it there.');
   }
   return document;
}

async function resolveProjectId(ctx: MutationCtx, projectId: string | null) {
   if (projectId === null) return undefined;
   const project = await resolveProject(ctx, projectId);
   if (!project) throw new Error('Project not found.');
   return project._id;
}

// Agents and URLs know issues by identifier, the interface by id.
async function resolveIssueId(ctx: MutationCtx, issue: string) {
   const id = ctx.db.normalizeId('issues', issue);
   if (id && (await ctx.db.get(id))) return id;
   const found = await ctx.db
      .query('issues')
      .withIndex('by_identifier', (q) => q.eq('identifier', issue.toUpperCase()))
      .unique();
   if (!found) throw new Error('Issue not found.');
   return found._id;
}

async function linkIssue(ctx: MutationCtx, documentId: Id<'documents'>, issue: string) {
   const issueId = await resolveIssueId(ctx, issue);
   const existing = await ctx.db
      .query('documentIssues')
      .withIndex('by_document_issue', (q) => q.eq('documentId', documentId).eq('issueId', issueId))
      .unique();
   if (!existing) await ctx.db.insert('documentIssues', { documentId, issueId });
}

function normalizeTitle(title: string) {
   const trimmed = title.trim();
   if (!trimmed) throw new Error('Document title cannot be empty.');
   return trimmed;
}

function excerptAround(body: string, search: string) {
   const text = body
      .replace(/^\s*(?:#+|>|[-*+])\s+/gm, '')
      .replace(/[`*]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
   const lower = text.toLowerCase();
   const position = search
      .toLowerCase()
      .split(/\s+/)
      .map((term) => lower.indexOf(term))
      .find((index) => index >= 0);
   const start = Math.max(0, (position ?? 0) - 40);
   const end = start + EXCERPT_LENGTH;
   return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}

// Triangle documents come first by recency; repository documents follow by path.
export const list = query({
   args: { projectId: v.optional(v.string()) },
   returns: v.array(documentSummary.extend({ origin: v.union(versionSummary, v.null()) })),
   handler: async (ctx, args) => {
      let projectId: Id<'projects'> | undefined;
      if (args.projectId) {
         const project = await resolveProject(ctx, args.projectId);
         if (!project) return [];
         projectId = project._id;
      }

      const bySource = (source: 'triangle' | 'repository') =>
         (projectId
            ? ctx.db
                 .query('documents')
                 .withIndex('by_project_source_updatedAt', (q) =>
                    q.eq('projectId', projectId).eq('source', source)
                 )
            : ctx.db
                 .query('documents')
                 .withIndex('by_source_updatedAt', (q) => q.eq('source', source))
         )
            .order('desc')
            .take(MAX_LISTED);

      const [written, fromRepositories] = await Promise.all([
         bySource('triangle'),
         bySource('repository'),
      ]);
      const byPath = fromRepositories.toSorted((left, right) =>
         (left.repositoryFile?.path ?? '').localeCompare(right.repositoryFile?.path ?? '')
      );
      const combined = [...written, ...byPath];
      const projectCache = await preloadDocumentProjects(ctx, combined);
      return Promise.all(
         combined.map(async (item) => {
            const [summary, origin] = await Promise.all([
               summarizeDocument(ctx, item, projectCache),
               item.source === 'triangle'
                  ? originalVersion(ctx, { documentId: item._id }, item.createdAt)
                  : null,
            ]);
            return { ...summary, origin: origin && summarizeVersion(origin) };
         })
      );
   },
});

export const search = query({
   args: { query: v.string(), projectId: v.optional(v.string()) },
   returns: v.array(documentSummary.extend({ excerpt: v.string() })),
   handler: async (ctx, args) => {
      const text = args.query.trim();
      if (!text) return [];
      const projectFilter = args.projectId ? await resolveProject(ctx, args.projectId) : null;
      if (args.projectId && !projectFilter) return [];

      const [byTitle, byBody] = await Promise.all([
         ctx.db
            .query('documents')
            .withSearchIndex('search_title', (q) => q.search('title', text))
            .take(MAX_FOUND * 2),
         ctx.db
            .query('documentContents')
            .withSearchIndex('search_body', (q) => q.search('body', text))
            .take(MAX_FOUND * 2),
      ]);
      const ids = new Set([
         ...byTitle.map((document) => document._id),
         ...byBody.map((content) => content.documentId),
      ]);
      const documents = await Promise.all([...ids].map((id) => ctx.db.get(id)));
      const matches = documents
         .filter((document) => document !== null)
         .filter((document) => !projectFilter || document.projectId === projectFilter._id)
         .slice(0, MAX_FOUND);

      const projectCache = await preloadDocumentProjects(ctx, matches);
      return Promise.all(
         matches.map(async (document) => {
            const [summary, content] = await Promise.all([
               summarizeDocument(ctx, document, projectCache),
               getDocumentContent(ctx, document._id),
            ]);
            return { ...summary, excerpt: excerptAround(content?.body ?? '', text) };
         })
      );
   },
});

export const get = query({
   args: { documentId: v.string() },
   returns: v.union(
      documentSummary.extend({
         body: v.string(),
         issues: v.array(
            v.object({ id: v.id('issues'), identifier: v.string(), title: v.string() })
         ),
         comments: v.array(documentComment),
         revision: v.string(),
         // Who created it and from which thread. Null for GitHub documents and older ones.
         origin: v.union(versionSummary, v.null()),
         // Null for GitHub documents and for those nobody edited since the history exists.
         latestVersion: v.union(versionSummary, v.null()),
      }),
      v.null()
   ),
   handler: async (ctx, { documentId }) => {
      const document = await findDocument(ctx, documentId);
      if (!document) return null;
      const [summary, content, links, comments, revision, version, origin] = await Promise.all([
         summarizeDocument(ctx, document),
         getDocumentContent(ctx, document._id),
         ctx.db
            .query('documentIssues')
            .withIndex('by_document_issue', (q) => q.eq('documentId', document._id))
            .collect(),
         listDocumentComments(ctx, document._id),
         documentRevision(ctx, document),
         latestVersion(ctx, { documentId: document._id }),
         originalVersion(ctx, { documentId: document._id }, document.createdAt),
      ]);
      const issues = await Promise.all(links.map((link) => ctx.db.get(link.issueId)));
      return {
         ...summary,
         body: content?.body ?? '',
         issues: issues
            .filter((issue) => issue !== null)
            .map(({ _id, identifier, title }) => ({ id: _id, identifier, title })),
         comments,
         revision,
         origin: origin && summarizeVersion(origin),
         latestVersion: version && summarizeVersion(version),
      };
   },
});

export const chart = query({
   args: { documentId: v.string(), name: v.string() },
   returns: v.union(v.string(), v.null()),
   handler: async (ctx, { documentId, name }) => {
      const document = await findDocument(ctx, documentId);
      return document && ((await getDocumentChart(ctx, document._id, name))?.html ?? null);
   },
});

// `issue` links the new document in the same transaction, by id or identifier.
export const create = mutation({
   args: {
      title: v.string(),
      body: v.string(),
      projectId: v.optional(v.union(v.string(), v.null())),
      issue: v.optional(v.string()),
      charts: v.optional(v.array(chartInput)),
   },
   returns: v.id('documents'),
   handler: async (ctx, input) => {
      const now = Date.now();
      const title = normalizeTitle(input.title);
      const body = dropRepeatedTitle(title, input.body);
      const documentId = await ctx.db.insert('documents', {
         title,
         source: 'triangle',
         projectId: await resolveProjectId(ctx, input.projectId ?? null),
         createdAt: now,
         updatedAt: now,
      });
      await saveDocumentContent(ctx, documentId, body);
      await recordVersion(ctx, { documentId }, { next: { title, body }, now });
      if (input.charts) await addDocumentCharts(ctx, documentId, input.charts, body);
      if (input.issue) await linkIssue(ctx, documentId, input.issue);
      return documentId;
   },
});

// Omitted fields keep their value. `expectedUpdatedAt` is the version the writer read: agents and
// the user edit the same documents, and neither should silently erase the other's changes.
export const update = mutation({
   args: {
      documentId: v.string(),
      title: v.optional(v.string()),
      body: v.optional(v.string()),
      projectId: v.optional(v.union(v.string(), v.null())),
      expectedUpdatedAt: v.optional(v.number()),
      charts: v.optional(v.array(chartInput)),
   },
   returns: v.null(),
   handler: async (ctx, input) => {
      const document = await loadEditableDocument(ctx, input.documentId);
      if (input.expectedUpdatedAt !== undefined && input.expectedUpdatedAt !== document.updatedAt) {
         throw new Error('This document changed after you opened it. Read it again before saving.');
      }
      const now = Date.now();
      const title = input.title === undefined ? document.title : normalizeTitle(input.title);
      // The editor saves while the user types, so only the text of an agent is cleaned.
      const nextBody =
         ctx.source && input.body !== undefined ? dropRepeatedTitle(title, input.body) : input.body;
      if (input.title !== undefined || input.body !== undefined) {
         const body = (await getDocumentContent(ctx, document._id))?.body ?? '';
         await recordVersion(
            ctx,
            { documentId: document._id },
            {
               previous: { title: document.title, body, writtenAt: document.updatedAt },
               next: { title, body: nextBody ?? body },
               now,
            }
         );
      }
      await ctx.db.patch(document._id, {
         title,
         ...(input.projectId !== undefined
            ? { projectId: await resolveProjectId(ctx, input.projectId) }
            : {}),
         updatedAt: now,
      });
      if (nextBody !== undefined) await saveDocumentContent(ctx, document._id, nextBody);
      if (input.charts) {
         const body = (await getDocumentContent(ctx, document._id))?.body ?? '';
         await addDocumentCharts(ctx, document._id, input.charts, body);
      }
      return null;
   },
});

export const remove = mutation({
   args: { documentId: v.string() },
   returns: v.null(),
   handler: async (ctx, { documentId }) => {
      const document = await loadEditableDocument(ctx, documentId);
      await removeDocumentCompletely(ctx, document._id);
      return null;
   },
});

// Links belong to Triangle, so repository documents accept them too.
export const setIssueLink = mutation({
   args: { documentId: v.string(), issue: v.string(), linked: v.boolean() },
   returns: v.null(),
   handler: async (ctx, input) => {
      const document = await findDocument(ctx, input.documentId);
      if (!document) throw new Error('Document not found.');
      if (input.linked) {
         await linkIssue(ctx, document._id, input.issue);
         return null;
      }
      const issueId = await resolveIssueId(ctx, input.issue);
      const link = await ctx.db
         .query('documentIssues')
         .withIndex('by_document_issue', (q) =>
            q.eq('documentId', document._id).eq('issueId', issueId)
         )
         .unique();
      if (link) await ctx.db.delete(link._id);
      return null;
   },
});
