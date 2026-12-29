interface TreeDocument {
   id: string;
   title: string;
   source: 'triangle' | 'repository';
   path: string | null;
}

export interface DocumentFolder<Document> {
   // Unique in the tree; `name` is only what sets it apart from its parent.
   path: string;
   name: string;
   count: number;
   documents: Document[];
   folders: DocumentFolder<Document>[];
}

const newFolder = <Document>(path: string, name: string): DocumentFolder<Document> => ({
   path,
   name,
   count: 0,
   documents: [],
   folders: [],
});

// A folder that only leads to another one shares its line: «assets/social».
function finish<Document>(folder: DocumentFolder<Document>): DocumentFolder<Document> {
   const folders = folder.folders
      .map(finish)
      .toSorted((left, right) => left.name.localeCompare(right.name));
   const [only] = folders;
   if (only && folders.length === 1 && folder.documents.length === 0) {
      return { ...only, name: `${folder.name}/${only.name}` };
   }
   return { ...folder, folders };
}

// The documents of a project as its repository keeps them: what was written in Triangle goes with
// the files at the root.
export function buildDocumentTree<Document extends TreeDocument>(documents: Document[]) {
   const root = newFolder<Document>('', '');
   for (const document of documents) {
      let folder = root;
      for (const name of document.path?.split('/').slice(0, -1) ?? []) {
         const path = folder.path ? `${folder.path}/${name}` : name;
         let next = folder.folders.find((candidate) => candidate.path === path);
         if (!next) {
            next = newFolder(path, name);
            folder.folders.push(next);
         }
         next.count += 1;
         folder = next;
      }
      folder.documents.push(document);
   }
   return {
      documents: root.documents,
      folders: root.folders
         .map(finish)
         .toSorted((left, right) => left.name.localeCompare(right.name)),
   };
}

// Decision records are known by the number their file starts with, which is not always in the
// title. A date is not a number.
export function documentLabel({ title, path }: Pick<TreeDocument, 'title' | 'path'>) {
   const number =
      path
         ?.split('/')
         .at(-1)
         ?.match(/^(\d{3,4})-(?!\d{2}-\d{2})/)?.[1] ?? null;
   if (!number) return { number, title };
   return { number, title: title.replace(/^(?:ADR[\s-]*)?\d{1,4}\s*[:.—–-]\s*/i, '') || title };
}
