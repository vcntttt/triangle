// The same file under any branch: repository documents are read from HEAD, but links to them often
// name the branch.
function repositoryFileKey(url: string) {
   const { origin, pathname } = new URL(url);
   return `${origin}${pathname.replace(/^(\/[^/]+\/[^/]+\/blob)\/[^/]+\//, '$1/HEAD/')}`;
}

export type DocumentLinks = ReadonlyMap<string, string>;

export function indexDocumentLinks(
   documents: { id: string; url: string | null }[] = []
): DocumentLinks {
   return new Map(documents.flatMap(({ id, url }) => (url ? [[repositoryFileKey(url), id]] : [])));
}

export function resolveHref(href: string, baseUrl?: string) {
   if (!baseUrl || href.startsWith('#') || !URL.canParse(href, baseUrl)) return href;
   return new URL(href, baseUrl).toString();
}

// The Triangle document a link leads to, with its section, or null when it leads elsewhere.
export function findLinkedDocument(url: string, links: DocumentLinks | undefined) {
   if (!links || !URL.canParse(url)) return null;
   const documentId = links.get(repositoryFileKey(url));
   if (!documentId) return null;
   const hash = new URL(url).hash.slice(1);
   try {
      return { documentId, hash: decodeURIComponent(hash) };
   } catch {
      return { documentId, hash };
   }
}
