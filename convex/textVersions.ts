import { v } from 'convex/values';
import { countChangedLines } from '../lib/text-diff';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { internalMutation, query, type MutationCtx, type QueryCtx } from './_generated/server';
import { agentSource, lineChanges } from './agentSource';
import { authorOf, type AuthoredCtx } from './authorship';

// The text of a document or the description of an issue; both keep the same kind of history.
export type VersionedText = { documentId: Id<'documents'> } | { issueId: Id<'issues'> };

// Text written before the history existed: nobody recorded who wrote it.
const UNKNOWN_AUTHOR = 'unknown';
const AUTOSAVE_WINDOW = 10 * 60 * 1000;

function versionsOf(ctx: QueryCtx, text: VersionedText, upTo = Infinity) {
   const versions = ctx.db.query('textVersions');
   return 'documentId' in text
      ? versions.withIndex('by_document_number', (q) =>
           q.eq('documentId', text.documentId).lte('number', upTo)
        )
      : versions.withIndex('by_issue_number', (q) =>
           q.eq('issueId', text.issueId).lte('number', upTo)
        );
}

export function latestVersion(ctx: QueryCtx, text: VersionedText) {
   return versionsOf(ctx, text).order('desc').first();
}

// The version written when the text was created, which says who created it. Null for texts older
// than the history: their first version is the oldest one kept, not the original.
export async function originalVersion(ctx: QueryCtx, text: VersionedText, createdAt: number) {
   const first = await versionsOf(ctx, text).order('asc').first();
   return first && first.createdAt === createdAt && first.actorId !== UNKNOWN_AUTHOR ? first : null;
}

async function insertVersion(
   ctx: MutationCtx,
   {
      body,
      ...version
   }: Omit<Doc<'textVersions'>, '_id' | '_creationTime' | 'bodyId'> & {
      body: string;
   }
) {
   const bodyId = await ctx.db.insert('textVersionBodies', { body });
   await ctx.db.insert('textVersions', { ...version, bodyId });
   return version.number;
}

// Records `next` and returns its number, or null when it did not deserve a version of its own.
// `previous` is the stored text: the first edit of an old text keeps it as version 1.
export async function recordVersion(
   ctx: AuthoredCtx,
   text: VersionedText,
   change: {
      previous?: { title: string; body: string; writtenAt: number };
      next: { title: string; body: string };
      now: number;
      autosave?: boolean;
   }
) {
   const { previous, next, now } = change;
   if (previous && previous.title === next.title && previous.body === next.body) return null;

   const latest = await latestVersion(ctx, text);
   const author = authorOf(ctx);
   if (
      change.autosave &&
      latest?.actorId === 'me' &&
      author.actorId === 'me' &&
      now - latest.createdAt < AUTOSAVE_WINDOW
   ) {
      const [, base] = await versionsOf(ctx, text).order('desc').take(2);
      const baseBody = base ? ((await ctx.db.get(base.bodyId))?.body ?? '') : '';
      await ctx.db.patch(latest.bodyId, { body: next.body });
      await ctx.db.patch(latest._id, {
         title: next.title,
         changes: countChangedLines(baseBody, next.body),
      });
      return null;
   }

   let number = latest?.number ?? 0;
   if (!latest && previous?.body) {
      number = await insertVersion(ctx, {
         ...text,
         number: 1,
         title: previous.title,
         body: previous.body,
         actorId: UNKNOWN_AUTHOR,
         createdAt: previous.writtenAt,
         changes: countChangedLines('', previous.body),
      });
   }
   return insertVersion(ctx, {
      ...text,
      ...author,
      ...next,
      number: number + 1,
      createdAt: now,
      changes: countChangedLines(previous?.body ?? '', next.body),
   });
}

export async function removeVersions(ctx: MutationCtx, text: VersionedText) {
   const versions = await versionsOf(ctx, text).collect();
   await Promise.all(
      versions.flatMap((version) => [ctx.db.delete(version.bodyId), ctx.db.delete(version._id)])
   );
}

export const versionSummary = v.object({
   number: v.number(),
   title: v.string(),
   actorId: v.string(),
   source: v.union(agentSource, v.null()),
   createdAt: v.number(),
   changes: v.union(lineChanges, v.null()),
});

export function summarizeVersion(version: Doc<'textVersions'>) {
   const { number, title, actorId, source, createdAt, changes } = version;
   return { number, title, actorId, source: source ?? null, createdAt, changes: changes ?? null };
}

// `target` is a document id, an issue id or an issue identifier.
async function findText(ctx: QueryCtx, target: string): Promise<VersionedText | null> {
   const documentId = ctx.db.normalizeId('documents', target);
   if (documentId) return { documentId };
   const issueId = ctx.db.normalizeId('issues', target);
   if (issueId) return { issueId };
   const issue = await ctx.db
      .query('issues')
      .withIndex('by_identifier', (q) => q.eq('identifier', target.trim().toUpperCase()))
      .unique();
   return issue && { issueId: issue._id };
}

// Newest first.
export const list = query({
   args: { target: v.string() },
   returns: v.array(versionSummary),
   handler: async (ctx, { target }) => {
      const text = await findText(ctx, target);
      if (!text) return [];
      return (await versionsOf(ctx, text).order('desc').collect()).map(summarizeVersion);
   },
});

// A version with the text it replaced, which is what a reader compares it with.
export const get = query({
   args: { target: v.string(), number: v.number() },
   returns: v.union(
      versionSummary.extend({
         body: v.string(),
         previous: v.union(v.object({ title: v.string(), body: v.string() }), v.null()),
      }),
      v.null()
   ),
   handler: async (ctx, { target, number }) => {
      const text = await findText(ctx, target);
      if (!text) return null;
      const [version, previous] = await versionsOf(ctx, text, number).order('desc').take(2);
      if (version?.number !== number) return null;
      const [body, previousBody] = await Promise.all([
         ctx.db.get(version.bodyId),
         previous ? ctx.db.get(previous.bodyId) : null,
      ]);
      return {
         ...summarizeVersion(version),
         body: body?.body ?? '',
         previous: previous ? { title: previous.title, body: previousBody?.body ?? '' } : null,
      };
   },
});

// Counts the changes of the versions written before they were counted. Run once, after deploying.
export const backfillChanges = internalMutation({
   args: { cursor: v.optional(v.union(v.string(), v.null())) },
   returns: v.null(),
   handler: async (ctx, { cursor }): Promise<null> => {
      const { page, isDone, continueCursor } = await ctx.db
         .query('textVersions')
         .paginate({ cursor: cursor ?? null, numItems: 5 });
      for (const version of page) {
         if (version.changes) continue;
         const text = version.documentId
            ? { documentId: version.documentId }
            : version.issueId && { issueId: version.issueId };
         if (!text) continue;
         const previous = await versionsOf(ctx, text, version.number - 1)
            .order('desc')
            .first();
         const [body, before] = await Promise.all([
            ctx.db.get(version.bodyId),
            previous ? ctx.db.get(previous.bodyId) : null,
         ]);
         const changes = countChangedLines(before?.body ?? '', body?.body ?? '');
         await ctx.db.patch(version._id, { changes });
      }
      if (!isDone) {
         await ctx.scheduler.runAfter(0, internal.textVersions.backfillChanges, {
            cursor: continueCursor,
         });
      }
      return null;
   },
});
