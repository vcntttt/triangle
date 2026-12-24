import { MAX_DOCUMENT_BYTES } from './document-markdown';

const MAX_REPOSITORY_DOCUMENTS = 300;

export interface RepositoryTreeEntry {
   path: string;
   type: string;
   sha: string;
   size?: number;
}

export interface StoredRepositoryFile {
   documentId: string;
   path: string;
   sha: string;
}

export function parseRepositoryName(value: string): string {
   const name = value
      .trim()
      .replace(/^(?:https?:\/\/github\.com\/|git@github\.com:)/i, '')
      .replace(/\.git$|\/+$/g, '');
   if (!/^[\w-]+\/[\w.-]+$/.test(name)) {
      throw new Error('Use a GitHub repository, like owner/name.');
   }
   return name;
}

// Hidden folders hold agent and tooling instructions rather than project documentation.
export function selectRepositoryDocuments(tree: RepositoryTreeEntry[]) {
   const markdown = tree.filter(
      ({ path, type }) => type === 'blob' && /\.md$/i.test(path) && !/(^|\/)\./.test(path)
   );
   const files = markdown
      .filter(({ size = 0 }) => size <= MAX_DOCUMENT_BYTES)
      .slice(0, MAX_REPOSITORY_DOCUMENTS);
   return { files, skipped: markdown.length - files.length };
}

// A file that moved without changing keeps its document, and so its linked issues.
export function planRepositorySync(
   stored: StoredRepositoryFile[],
   remote: Array<{ path: string; sha: string }>
) {
   const storedByPath = new Map(stored.map((file) => [file.path, file]));
   const remotePaths = new Set(remote.map(({ path }) => path));
   const removed = stored.filter(({ path }) => !remotePaths.has(path));

   const save: Array<{ path: string; sha: string; documentId: string | null }> = [];
   for (const { path, sha } of remote) {
      const current = storedByPath.get(path);
      if (current?.sha === sha) continue;
      const movedIndex = current ? -1 : removed.findIndex((file) => file.sha === sha);
      const moved = movedIndex === -1 ? undefined : removed.splice(movedIndex, 1)[0];
      save.push({ path, sha, documentId: (current ?? moved)?.documentId ?? null });
   }
   return { save, remove: removed.map(({ documentId }) => documentId) };
}
