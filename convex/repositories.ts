import { v } from 'convex/values';
import { titleFromRepositoryFile } from '../lib/document-markdown';
import {
   parseRepositoryName,
   planRepositorySync,
   selectRepositoryDocuments,
   type RepositoryTreeEntry,
} from '../lib/repository-sync';
import { internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import {
   internalAction,
   internalMutation,
   internalQuery,
   mutation,
   query,
   type MutationCtx,
} from './_generated/server';
import {
   getProjectRepository,
   listRepositoryDocuments,
   removeDocumentCompletely,
   removeProjectRepository,
   saveDocumentContent,
} from './documentRecords';
import { resolveProject } from './projects';

const DOWNLOADS_AT_ONCE = 8;

async function loadProjectId(ctx: MutationCtx, projectId: string) {
   const project = await resolveProject(ctx, projectId);
   if (!project) throw new Error('Project not found.');
   return project._id;
}

export const forProject = query({
   args: { projectId: v.string() },
   returns: v.union(
      v.object({
         fullName: v.string(),
         status: v.union(v.literal('syncing'), v.literal('ready'), v.literal('error')),
         message: v.union(v.string(), v.null()),
         syncedAt: v.union(v.number(), v.null()),
      }),
      v.null()
   ),
   handler: async (ctx, { projectId }) => {
      const id = ctx.db.normalizeId('projects', projectId);
      const repository = id && (await getProjectRepository(ctx, id));
      if (!repository) return null;
      return {
         fullName: repository.fullName,
         status: repository.status,
         message: repository.message ?? null,
         syncedAt: repository.syncedAt ?? null,
      };
   },
});

// null disconnects and drops the documents read from the repository. Reconnecting the same
// repository only reads it again.
export const connect = mutation({
   args: { projectId: v.string(), repository: v.union(v.string(), v.null()) },
   returns: v.null(),
   handler: async (ctx, input) => {
      const projectId = await loadProjectId(ctx, input.projectId);
      const current = await getProjectRepository(ctx, projectId);
      const fullName = input.repository === null ? null : parseRepositoryName(input.repository);

      if (current && current.fullName === fullName) {
         await ctx.db.patch(current._id, { status: 'syncing' });
      } else {
         await removeProjectRepository(ctx, projectId);
         if (fullName === null) return null;
         await ctx.db.insert('projectRepositories', { projectId, fullName, status: 'syncing' });
      }
      await ctx.scheduler.runAfter(0, internal.repositories.sync, { projectId, fullName });
      return null;
   },
});

export const syncAll = internalMutation({
   args: {},
   returns: v.null(),
   handler: async (ctx) => {
      const repositories = await ctx.db.query('projectRepositories').collect();
      await Promise.all(
         repositories.map(({ projectId, fullName }) =>
            ctx.scheduler.runAfter(0, internal.repositories.sync, { projectId, fullName })
         )
      );
      return null;
   },
});

export const storedFiles = internalQuery({
   args: { projectId: v.id('projects') },
   returns: v.array(v.object({ documentId: v.id('documents'), path: v.string(), sha: v.string() })),
   handler: async (ctx, { projectId }) => {
      const documents = await listRepositoryDocuments(ctx, projectId);
      return documents.flatMap(({ _id, repositoryFile }) =>
         repositoryFile
            ? [{ documentId: _id, path: repositoryFile.path, sha: repositoryFile.sha }]
            : []
      );
   },
});

// Does nothing when the project switched repositories while this sync was reading the old one.
export const saveFiles = internalMutation({
   args: {
      projectId: v.id('projects'),
      fullName: v.string(),
      files: v.array(
         v.object({
            documentId: v.union(v.id('documents'), v.null()),
            path: v.string(),
            sha: v.string(),
            url: v.string(),
            body: v.string(),
         })
      ),
      remove: v.array(v.id('documents')),
   },
   returns: v.null(),
   handler: async (ctx, { projectId, fullName, files, remove }) => {
      const repository = await getProjectRepository(ctx, projectId);
      if (repository?.fullName !== fullName) return null;

      const now = Date.now();
      const stored = await listRepositoryDocuments(ctx, projectId);
      for (const { documentId, path, sha, url, body } of files) {
         const fields = {
            title: titleFromRepositoryFile(path, body),
            repositoryFile: { path, sha, url },
            updatedAt: now,
         };
         // Two syncs can overlap; the path decides whether the document already exists.
         const existing =
            stored.find((document) => document.repositoryFile?.path === path) ??
            stored.find((document) => document._id === documentId);
         if (existing) await ctx.db.patch(existing._id, fields);
         const id =
            existing?._id ??
            (await ctx.db.insert('documents', {
               ...fields,
               source: 'repository',
               projectId,
               createdAt: now,
            }));
         await saveDocumentContent(ctx, id, body);
      }
      for (const documentId of remove) {
         if (await ctx.db.get(documentId)) await removeDocumentCompletely(ctx, documentId);
      }
      return null;
   },
});

export const finishSync = internalMutation({
   args: {
      projectId: v.id('projects'),
      fullName: v.string(),
      status: v.union(v.literal('ready'), v.literal('error')),
      message: v.optional(v.string()),
   },
   returns: v.null(),
   handler: async (ctx, { projectId, fullName, status, message }) => {
      const repository = await getProjectRepository(ctx, projectId);
      if (repository?.fullName !== fullName) return null;
      await ctx.db.patch(repository._id, {
         status,
         message,
         ...(status === 'ready' ? { syncedAt: Date.now() } : {}),
      });
      return null;
   },
});

async function requestGitHub(url: string, accept = 'application/vnd.github+json') {
   const token = process.env.GITHUB_DOCS_TOKEN;
   const response = await fetch(url, {
      headers: {
         'Accept': accept,
         'User-Agent': 'triangle',
         'X-GitHub-Api-Version': '2022-11-28',
         ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
   });
   if (response.ok) return response;
   if (response.status === 404) {
      throw new Error('GitHub cannot find this repository, or the token has no access to it.');
   }
   if (response.status === 429 || response.headers.get('x-ratelimit-remaining') === '0') {
      throw new Error('GitHub’s hourly limit was reached. The next read will finish it.');
   }
   if (response.status === 401) throw new Error('GitHub rejected the token.');
   throw new Error(`GitHub answered with status ${response.status}.`);
}

// Reads the default branch and downloads only the files whose content changed. File contents come
// from the raw host at a fixed commit: the API allows 60 requests an hour without a token, and a
// branch URL can be served stale.
export const sync = internalAction({
   args: { projectId: v.id('projects'), fullName: v.string() },
   returns: v.null(),
   handler: async (ctx, { projectId, fullName }): Promise<null> => {
      try {
         const api = `https://api.github.com/repos/${fullName}`;
         const commit = await (
            await requestGitHub(`${api}/commits/HEAD`, 'application/vnd.github.sha')
         ).text();
         const { tree, truncated } = (await (
            await requestGitHub(`${api}/git/trees/${commit}?recursive=1`)
         ).json()) as { tree: RepositoryTreeEntry[]; truncated: boolean };
         // An incomplete listing would look like deleted files.
         if (truncated) throw new Error('This repository is too large to list.');

         const { files, skipped } = selectRepositoryDocuments(tree);
         const stored = await ctx.runQuery(internal.repositories.storedFiles, { projectId });
         const plan = planRepositorySync(stored, files);

         for (let start = 0; start < plan.save.length; start += DOWNLOADS_AT_ONCE) {
            const batch = plan.save.slice(start, start + DOWNLOADS_AT_ONCE);
            const downloaded = await Promise.all(
               batch.map(async ({ documentId, path, sha }) => {
                  const filePath = path.split('/').map(encodeURIComponent).join('/');
                  const response = await requestGitHub(
                     `https://raw.githubusercontent.com/${fullName}/${commit}/${filePath}`
                  );
                  return {
                     documentId: documentId as Id<'documents'> | null,
                     path,
                     sha,
                     url: `https://github.com/${fullName}/blob/HEAD/${filePath}`,
                     body: await response.text(),
                  };
               })
            );
            await ctx.runMutation(internal.repositories.saveFiles, {
               projectId,
               fullName,
               files: downloaded,
               remove: [],
            });
         }
         if (plan.remove.length > 0) {
            await ctx.runMutation(internal.repositories.saveFiles, {
               projectId,
               fullName,
               files: [],
               remove: plan.remove as Id<'documents'>[],
            });
         }
         await ctx.runMutation(internal.repositories.finishSync, {
            projectId,
            fullName,
            status: 'ready',
            message: skipped > 0 ? `${skipped} files were left out by size or count.` : undefined,
         });
      } catch (error) {
         await ctx.runMutation(internal.repositories.finishSync, {
            projectId,
            fullName,
            status: 'error',
            message: error instanceof Error ? error.message : 'The repository could not be read.',
         });
      }
      return null;
   },
});
