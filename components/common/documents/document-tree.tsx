'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Folder } from 'lucide-react';
import { AuthorLabel, RelativeTime } from '@/components/common/author';
import { SidebarGroup, useSidebar } from '@/components/ui/sidebar';
import {
   buildDocumentTree,
   findFolderTrail,
   shortTitle,
   type DocumentFolder,
} from '@/lib/document-tree';
import { cn } from '@/lib/utils';
import { documentListQuery } from '@/src/data/documents';
import type { DocumentItem } from './documents-list';

const rowClassName =
   'flex w-full rounded-md px-2 text-left outline-none transition-colors duration-100 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-inset';
const fileRowClassName = cn(
   rowClassName,
   'items-start gap-2 py-1.5 text-[13px] leading-[1.125rem] text-muted-foreground'
);
const headingClassName = cn(
   rowClassName,
   'mb-1 min-h-8 shrink-0 items-center gap-1.5 text-sm font-semibold text-sidebar-accent-foreground'
);
const switchClassName = cn(
   rowClassName,
   'mt-1 h-8 shrink-0 items-center gap-2 text-[13px] text-muted-foreground'
);

function DocumentLink({
   document,
   isActive,
   className,
   children,
}: {
   document: DocumentItem;
   isActive: boolean;
   className: string;
   children: ReactNode;
}) {
   const { setOpenMobile } = useSidebar();
   const ref = useRef<HTMLLIElement>(null);

   useEffect(() => {
      if (isActive) ref.current?.scrollIntoView({ block: 'nearest' });
   }, [isActive]);

   return (
      <li ref={ref}>
         <Link
            to="/docs/$documentId"
            params={{ documentId: document.id }}
            title={document.path ? `${document.title}\n${document.path}` : document.title}
            aria-current={isActive ? 'page' : undefined}
            onClick={() => setOpenMobile(false)}
            className={cn(
               className,
               isActive && 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
            )}
         >
            {children}
         </Link>
      </li>
   );
}

function WrittenDocument({ document, isActive }: { document: DocumentItem; isActive: boolean }) {
   const { origin } = document;
   return (
      <DocumentLink
         document={document}
         isActive={isActive}
         className={cn(rowClassName, 'flex-col gap-1 py-2')}
      >
         <span className="text-sm leading-5 font-medium text-pretty break-words text-sidebar-accent-foreground">
            {shortTitle(document.title)}
         </span>
         <span className="flex min-w-0 items-center gap-1 text-xs font-normal text-muted-foreground">
            {origin ? (
               <>
                  <AuthorLabel {...origin} className="font-normal" />
                  <span aria-hidden="true">·</span>
               </>
            ) : null}
            <RelativeTime value={origin?.createdAt ?? document.updatedAt} className="shrink-0" />
         </span>
      </DocumentLink>
   );
}

// Which folder is open: the one of the document being read, until the reader goes elsewhere. None
// means the documents written in Triangle.
function useFolderLevel(
   files: DocumentFolder<DocumentItem>,
   documentId: string,
   isLoaded: boolean
) {
   const [folderPath, setFolderPath] = useState<string | null>(null);
   const [revealedId, setRevealedId] = useState<string>();
   const headingRef = useRef<HTMLElement>(null);
   const shouldMoveFocus = useRef(false);

   if (documentId !== revealedId && isLoaded) {
      setRevealedId(documentId);
      const trail = findFolderTrail(files, (folder) =>
         folder.files.some(({ document }) => document.id === documentId)
      );
      setFolderPath(trail.at(-1)?.path ?? null);
   }

   // The row that was pressed is gone: the keyboard goes on from the top of the new level.
   useEffect(() => {
      if (shouldMoveFocus.current) headingRef.current?.focus({ preventScroll: true });
      shouldMoveFocus.current = false;
   }, [folderPath]);

   const open = (path: string | null) => {
      shouldMoveFocus.current = true;
      setFolderPath(path);
   };

   const trail =
      folderPath === null ? [] : findFolderTrail(files, ({ path }) => path === folderPath);

   return { folder: trail.at(-1), parent: trail.at(-2), open, headingRef };
}

function FolderContents({
   folder,
   documentId,
   onOpen,
}: {
   folder: DocumentFolder<DocumentItem>;
   documentId: string;
   onOpen: (path: string) => void;
}) {
   return (
      <>
         {folder.folders.length > 0 ? (
            <ul className="mb-3">
               {folder.folders.map((inner) => (
                  <li key={inner.path}>
                     <button
                        type="button"
                        title={inner.path}
                        onClick={() => onOpen(inner.path)}
                        className={fileRowClassName}
                     >
                        <Folder className="mt-px size-4 shrink-0" />
                        <span className="min-w-0 flex-1 break-words">{inner.name}</span>
                        <ChevronRight className="mt-0.5 size-3.5 shrink-0" />
                     </button>
                  </li>
               ))}
            </ul>
         ) : null}
         <ul>
            {folder.files.map(({ document, number, label }) => (
               <DocumentLink
                  key={document.id}
                  document={document}
                  isActive={document.id === documentId}
                  className={fileRowClassName}
               >
                  {number ? (
                     <span className="w-5 shrink-0 font-normal tabular-nums">{Number(number)}</span>
                  ) : null}
                  <span className="min-w-0 text-pretty break-words">{label}</span>
               </DocumentLink>
            ))}
         </ul>
      </>
   );
}

// The documents next to the one being read, one level at a time: what was written in Triangle
// comes first, and the files of the repository stay behind one line.
export function DocumentTree({
   project,
   documentId,
}: {
   project: { id: string; name: string; slug: string };
   documentId: string;
}) {
   const { data: documents } = useQuery(documentListQuery(project.id));
   const { written, files, fileCount } = useMemo(
      () => buildDocumentTree(documents ?? []),
      [documents]
   );
   const { folder, parent, open, headingRef } = useFolderLevel(
      files,
      documentId,
      documents !== undefined
   );

   return (
      <SidebarGroup className="min-h-44 flex-1">
         {folder ? (
            <button
               ref={(element) => void (headingRef.current = element)}
               type="button"
               aria-label={`${folder.name}, back to ${parent?.name ?? 'documents'}`}
               onClick={() => open(parent?.path ?? null)}
               className={cn(headingClassName, 'pl-1')}
            >
               <ChevronLeft className="size-4 shrink-0 text-muted-foreground" />
               {folder.name}
            </button>
         ) : (
            <Link
               ref={(element) => void (headingRef.current = element)}
               to="/projects/$projectSlug"
               params={{ projectSlug: project.slug }}
               search={{ tab: 'docs' }}
               className={headingClassName}
            >
               {project.name}
            </Link>
         )}

         <div key={folder?.path} className="min-h-0 flex-1 overflow-y-auto">
            {folder ? (
               <FolderContents folder={folder} documentId={documentId} onOpen={open} />
            ) : written.length > 0 ? (
               <ul className="space-y-0.5">
                  {written.map((document) => (
                     <WrittenDocument
                        key={document.id}
                        document={document}
                        isActive={document.id === documentId}
                     />
                  ))}
               </ul>
            ) : documents ? (
               <p className="px-2 text-[13px] text-muted-foreground">
                  Nothing written in Triangle yet.
               </p>
            ) : null}
         </div>

         {!folder && fileCount > 0 ? (
            <button type="button" onClick={() => open('')} className={switchClassName}>
               Repository files
               <span className="ml-auto text-xs tabular-nums">{fileCount}</span>
               <ChevronRight className="size-3.5 shrink-0" />
            </button>
         ) : parent ? (
            <button type="button" onClick={() => open(null)} className={switchClassName}>
               <ChevronLeft className="size-3.5 shrink-0" />
               Documents
            </button>
         ) : null}
      </SidebarGroup>
   );
}
