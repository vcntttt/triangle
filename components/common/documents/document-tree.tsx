'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import {
   SidebarGroup,
   SidebarGroupLabel,
   SidebarMenu,
   SidebarMenuButton,
   SidebarMenuItem,
   useSidebar,
} from '@/components/ui/sidebar';
import { buildDocumentTree, documentLabel, type DocumentFolder } from '@/lib/document-tree';
import { cn } from '@/lib/utils';
import { documentListQuery } from '@/src/data/documents';
import type { DocumentItem } from './documents-list';

function DocumentLeaf({
   document,
   isActive,
   depth,
}: {
   document: DocumentItem;
   isActive: boolean;
   depth: number;
}) {
   const { setOpenMobile } = useSidebar();
   const ref = useRef<HTMLLIElement>(null);
   const { number, title } = documentLabel(document);

   useEffect(() => {
      if (isActive) ref.current?.scrollIntoView({ block: 'nearest' });
   }, [isActive]);

   return (
      <SidebarMenuItem ref={ref}>
         <SidebarMenuButton
            asChild
            isActive={isActive}
            className="h-7 text-[13px]"
            style={{ paddingLeft: depth === 0 ? undefined : `${0.5 + depth * 0.875}rem` }}
         >
            <Link
               to="/docs/$documentId"
               params={{ documentId: document.id }}
               title={document.path ? `${document.title}\n${document.path}` : document.title}
               aria-current={isActive ? 'page' : undefined}
               onClick={() => setOpenMobile(false)}
            >
               <span className="truncate">
                  {number ? <span className="mr-1.5 tabular-nums">{number}</span> : null}
                  {title}
               </span>
            </Link>
         </SidebarMenuButton>
      </SidebarMenuItem>
   );
}

function Folder({
   folder,
   depth,
   documentId,
   openFolders,
   onToggle,
}: {
   folder: DocumentFolder<DocumentItem>;
   depth: number;
   documentId: string;
   openFolders: string[];
   onToggle: (path: string) => void;
}) {
   const isOpen = openFolders.includes(folder.path);
   return (
      <SidebarMenuItem>
         <SidebarMenuButton
            aria-expanded={isOpen}
            title={folder.path}
            onClick={() => onToggle(folder.path)}
            className="h-7 text-[13px]"
            style={{ paddingLeft: `${0.5 + depth * 0.875}rem` }}
         >
            <ChevronRight
               className={cn('size-3.5! transition-transform duration-100', isOpen && 'rotate-90')}
            />
            <span className="flex-1 truncate">{folder.name}</span>
            <span className="text-xs tabular-nums">{folder.count}</span>
         </SidebarMenuButton>
         {isOpen ? (
            <SidebarMenu className="mt-0.5 gap-0.5">
               {folder.folders.map((inner) => (
                  <Folder
                     key={inner.path}
                     folder={inner}
                     depth={depth + 1}
                     documentId={documentId}
                     openFolders={openFolders}
                     onToggle={onToggle}
                  />
               ))}
               {folder.documents.map((document) => (
                  <DocumentLeaf
                     key={document.id}
                     document={document}
                     isActive={document.id === documentId}
                     depth={depth + 1}
                  />
               ))}
            </SidebarMenu>
         ) : null}
      </SidebarMenuItem>
   );
}

// The documents next to the one being read. Folders open where the reader is and stay open.
export function DocumentTree({
   project,
   documentId,
}: {
   project: { id: string; name: string; slug: string };
   documentId: string;
}) {
   const { data: documents } = useQuery(documentListQuery(project.id));
   const tree = useMemo(() => buildDocumentTree(documents ?? []), [documents]);
   const [openFolders, setOpenFolders] = useState<string[]>([]);
   const [revealedId, setRevealedId] = useState<string>();

   const active = documents?.find(({ id }) => id === documentId);
   if (active && active.id !== revealedId) {
      setRevealedId(active.id);
      const parts = active.path?.split('/').slice(0, -1) ?? [];
      const ancestors = parts.map((_, index) => parts.slice(0, index + 1).join('/'));
      setOpenFolders([...new Set([...openFolders, ...ancestors])]);
   }

   const toggle = (path: string) =>
      setOpenFolders(
         openFolders.includes(path)
            ? openFolders.filter((open) => open !== path)
            : [...openFolders, path]
      );

   return (
      <SidebarGroup>
         <SidebarGroupLabel asChild>
            <Link
               to="/projects/$projectSlug"
               params={{ projectSlug: project.slug }}
               search={{ tab: 'docs' }}
               className="transition-colors hover:text-sidebar-accent-foreground"
            >
               {project.name}
            </Link>
         </SidebarGroupLabel>
         <SidebarMenu className="gap-0.5">
            {tree.documents.map((document) => (
               <DocumentLeaf
                  key={document.id}
                  document={document}
                  isActive={document.id === documentId}
                  depth={0}
               />
            ))}
            {tree.folders.map((folder) => (
               <Folder
                  key={folder.path}
                  folder={folder}
                  depth={0}
                  documentId={documentId}
                  openFolders={openFolders}
                  onToggle={toggle}
               />
            ))}
         </SidebarMenu>
      </SidebarGroup>
   );
}
