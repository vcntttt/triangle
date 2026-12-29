interface TreeDocument {
   id: string;
   title: string;
   source: 'triangle' | 'repository';
   path: string | null;
}

export interface TreeFile<Document> {
   document: Document;
   number: string | null;
   label: string;
}

export interface DocumentFolder<Document> {
   // Unique in the tree; `name` is only what sets it apart from its parent.
   path: string;
   name: string;
   files: TreeFile<Document>[];
   folders: DocumentFolder<Document>[];
}

const FOLDER_NAMES: Record<string, string> = { adr: 'Decisions' };
const FIRST_FOLDERS = ['plans', 'docs'];

const newFolder = <Document>(path: string, name: string): DocumentFolder<Document> => ({
   path,
   name,
   files: [],
   folders: [],
});

// «2026-07-10-mi-plan.md» → «Mi plan», «CONTEXT.md» → «Context».
function readableName(name: string) {
   const words = name
      .replace(/\.(?:md|mdx|markdown)$/i, '')
      .replace(/^\d{4}-\d{2}-\d{2}-/, '')
      .replace(/[-_]+/g, ' ')
      .trim();
   if (!words) return name;
   const text = words === words.toUpperCase() && words !== 'README' ? words.toLowerCase() : words;
   return text.charAt(0).toUpperCase() + text.slice(1);
}

const byFolder = <Document>(left: DocumentFolder<Document>, right: DocumentFolder<Document>) =>
   FIRST_FOLDERS.indexOf(right.path) - FIRST_FOLDERS.indexOf(left.path) ||
   left.name.localeCompare(right.name);

// A folder that only leads to another one shares its line: «Assets / Social».
function finish<Document>(folder: DocumentFolder<Document>): DocumentFolder<Document> {
   const folders = folder.folders.map(finish);
   const [only] = folders;
   if (only && folders.length === 1 && folder.files.length === 0) {
      return { ...only, name: `${folder.name} / ${only.name}` };
   }
   return { ...folder, folders: folders.toSorted(byFolder) };
}

// The date a title ends with is already next to it: «Estudio (24 de diciembre de 2026)».
export const shortTitle = (title: string) => title.replace(/\s+\([^()]*\b\d{4}\)$/, '') || title;

// Decision records are known by the number their file starts with, which is not always in the
// title. A date is not a number. A title that repeats in its folder, or is only the name of the
// file, says less than that name.
function labelFile({ title, path }: TreeDocument, isRepeated: boolean) {
   const file = path?.split('/').at(-1) ?? title;
   const number = file.match(/^(\d{3,4})-(?!\d{2}-\d{2})/)?.[1] ?? null;
   if (title === file) return { number, label: readableName(file) };
   const name = shortTitle(
      number ? title.replace(/^(?:ADR[\s-]*)?\d{1,4}\s*[:.—–-]\s*/i, '') || title : title
   );
   if (!isRepeated) return { number, label: name };
   return {
      number,
      label: path === file ? readableName(file) : `${name} · ${readableName(file).toLowerCase()}`,
   };
}

// The documents of a project: what was written in Triangle, and apart from it the files of its
// repository in their folders.
export function buildDocumentTree<Document extends TreeDocument>(documents: Document[]) {
   const written = documents.filter(({ source }) => source === 'triangle');
   const root = newFolder<Document>('', 'Repository files');
   const folderOf = new Map<string, DocumentFolder<Document>>([['', root]]);
   const timesUsed = new Map<string, number>();
   const files = documents.filter(({ source }) => source === 'repository');
   const titleKey = ({ path, title }: Document) =>
      `${path?.split('/').slice(0, -1).join('/')}\n${title}`;
   for (const file of files) {
      timesUsed.set(titleKey(file), (timesUsed.get(titleKey(file)) ?? 0) + 1);
   }

   for (const document of files) {
      let folder = root;
      for (const name of document.path?.split('/').slice(0, -1) ?? []) {
         const path = folder.path ? `${folder.path}/${name}` : name;
         let next = folderOf.get(path);
         if (!next) {
            next = newFolder(path, FOLDER_NAMES[name] ?? readableName(name));
            folderOf.set(path, next);
            folder.folders.push(next);
         }
         folder = next;
      }
      folder.files.push({
         document,
         ...labelFile(document, (timesUsed.get(titleKey(document)) ?? 0) > 1),
      });
   }
   return {
      written,
      fileCount: files.length,
      files: { ...root, folders: root.folders.map(finish).toSorted(byFolder) },
   };
}

// The folders that lead to the one looked for, which comes last. Empty when it is not there.
export function findFolderTrail<Document>(
   folder: DocumentFolder<Document>,
   isMatch: (folder: DocumentFolder<Document>) => boolean
): DocumentFolder<Document>[] {
   if (isMatch(folder)) return [folder];
   for (const inner of folder.folders) {
      const trail = findFolderTrail(inner, isMatch);
      if (trail.length > 0) return [folder, ...trail];
   }
   return [];
}
