'use client';

import { useState } from 'react';
import { ChevronDown, ChevronRight, FolderOpen, Radio, Trash2 } from 'lucide-react';
import {
   ContextMenu,
   ContextMenuContent,
   ContextMenuItem,
   ContextMenuTrigger,
} from '@/components/ui/context-menu';
import {
   SidebarGroup,
   SidebarGroupLabel,
   SidebarMenu,
   SidebarMenuButton,
   SidebarMenuItem,
} from '@/components/ui/sidebar';
import { Link, useNavigate, useParams, useRouterState } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { DocumentTree } from '@/components/common/documents/document-tree';
import { CreateProjectUpdateDialog } from '@/components/common/projects/create-project-update-dialog';
import { DeleteProjectDialog } from '@/components/common/projects/delete-project-dialog';
import { ProjectIconGlyph } from '@/components/common/projects/project-icon';
import { workspaceItems } from '@/lib/ui-catalog';
import type { Project } from '@/lib/projects-presentation';
import { useProjectOptions } from '@/hooks/use-project-options';
import { documentQuery } from '@/src/data/documents';
import { useUpdatePreferences, useViewerPreferences } from '@/src/data/viewer';

export function NavWorkspace() {
   const preferences = useViewerPreferences();
   const pathname = useRouterState({ select: (state) => state.location.pathname });
   const documentId = useParams({ strict: false, select: (params) => params.documentId });
   const { data: document } = useQuery({
      ...documentQuery(documentId ?? ''),
      enabled: documentId !== undefined,
   });
   const hiddenItems = preferences?.sidebar?.hiddenItems ?? [];
   const configuredOrder = preferences?.sidebar?.itemOrder ?? [];
   const hiddenItemSet = new Set(hiddenItems);
   const configuredOrderMap = new Map(configuredOrder.map((item, index) => [item, index]));

   // Keep Home first when older stored preferences predate it; Projects has its own section below.
   const primaryItems = workspaceItems
      .filter((item) => {
         const id = item.name.toLowerCase().replaceAll(' ', '-');
         return id !== 'projects' && !hiddenItemSet.has(id);
      })
      .toSorted((left, right) => {
         const leftId = left.name.toLowerCase().replaceAll(' ', '-');
         const rightId = right.name.toLowerCase().replaceAll(' ', '-');
         const leftPosition =
            configuredOrderMap.get(leftId) ?? (leftId === 'home' ? -1 : workspaceItems.length);
         const rightPosition =
            configuredOrderMap.get(rightId) ?? (rightId === 'home' ? -1 : workspaceItems.length);
         return leftPosition - rightPosition;
      });

   const showProjectsSection = !hiddenItemSet.has('projects');

   return (
      <>
         <SidebarGroup className="group-data-[collapsible=icon]:hidden">
            <SidebarMenu>
               {primaryItems.map((item) => (
                  <SidebarMenuItem key={item.name}>
                     <SidebarMenuButton asChild isActive={pathname === item.url}>
                        <Link to={item.url} activeOptions={{ exact: true }}>
                           <item.icon />
                           <span>{item.name}</span>
                        </Link>
                     </SidebarMenuButton>
                  </SidebarMenuItem>
               ))}
            </SidebarMenu>
         </SidebarGroup>

         {/* Reading a document, its neighbours matter more than the other projects. */}
         {documentId && document?.project ? (
            <DocumentTree
               key={document.project.id}
               project={document.project}
               documentId={documentId}
            />
         ) : showProjectsSection ? (
            <ProjectsSection />
         ) : null}
      </>
   );
}

function ProjectsSection() {
   const preferences = useViewerPreferences();
   const updatePreferences = useUpdatePreferences();
   const pathname = useRouterState({ select: (state) => state.location.pathname });
   const collapsedSections = preferences?.sidebar?.collapsedSections ?? [];
   const projectsCollapsed = collapsedSections.includes('projects');
   const showBadges = preferences?.sidebar?.showBadges ?? true;
   const configuredProjectOrder = preferences?.sidebar?.projectOrder?.length
      ? preferences.sidebar.projectOrder
      : (preferences?.pinnedProjectIds ?? []);
   const projectOrderMap = new Map<string, number>(
      configuredProjectOrder.map((id, index): [string, number] => [id, index])
   );
   const projects = useProjectOptions()
      .filter((project) => project.source !== 'external')
      .toSorted((left, right) => {
         const leftPosition = projectOrderMap.get(left.id) ?? Number.MAX_SAFE_INTEGER;
         const rightPosition = projectOrderMap.get(right.id) ?? Number.MAX_SAFE_INTEGER;
         return leftPosition - rightPosition || left.name.localeCompare(right.name);
      });

   const toggleProjects = () => {
      void updatePreferences({
         sidebar: {
            collapsedSections: projectsCollapsed
               ? collapsedSections.filter((section) => section !== 'projects')
               : [...collapsedSections, 'projects'],
         },
      });
   };

   return (
      <SidebarGroup className="group-data-[collapsible=icon]:hidden">
         <div className="flex items-center justify-between pr-1">
            <SidebarGroupLabel asChild>
               <Link
                  to="/projects"
                  className="flex flex-1 items-center gap-1.5 text-left transition-colors hover:text-sidebar-accent-foreground"
               >
                  <span>Projects</span>
                  {showBadges ? (
                     <span className="text-[11px] font-normal tabular-nums text-muted-foreground">
                        {projects.length}
                     </span>
                  ) : null}
               </Link>
            </SidebarGroupLabel>
            <button
               type="button"
               aria-expanded={!projectsCollapsed}
               aria-label={projectsCollapsed ? 'Expand projects' : 'Collapse projects'}
               onClick={toggleProjects}
               className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            >
               {projectsCollapsed ? (
                  <ChevronRight className="size-3.5" />
               ) : (
                  <ChevronDown className="size-3.5" />
               )}
            </button>
         </div>

         {!projectsCollapsed ? (
            <SidebarMenu>
               {projects.map((project) => (
                  <ProjectMenuItem
                     key={project.id}
                     project={project}
                     isActive={pathname === `/projects/${project.slug ?? project.id}`}
                  />
               ))}
            </SidebarMenu>
         ) : null}
      </SidebarGroup>
   );
}

function ProjectMenuItem({ project, isActive }: { project: Project; isActive: boolean }) {
   const navigate = useNavigate();
   const [menuOpen, setMenuOpen] = useState(false);
   const [updateDialogOpen, setUpdateDialogOpen] = useState(false);
   const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

   const handleOpenProject = () => {
      void navigate({
         to: '/projects/$projectSlug',
         params: { projectSlug: project.slug ?? project.id },
         search: { tab: 'issues' },
      });
   };

   return (
      <>
         <ContextMenu onOpenChange={setMenuOpen}>
            <ContextMenuTrigger asChild>
               <SidebarMenuItem>
                  <SidebarMenuButton asChild isActive={isActive}>
                     <Link
                        to="/projects/$projectSlug"
                        params={{ projectSlug: project.slug ?? project.id }}
                        search={{ tab: 'issues' }}
                     >
                        <ProjectIconGlyph icon={project.iconConfig} className="size-4" />
                        <span className="truncate">{project.name}</span>
                     </Link>
                  </SidebarMenuButton>
               </SidebarMenuItem>
            </ContextMenuTrigger>
            {menuOpen ? (
               <ContextMenuContent className="w-56">
                  <ContextMenuItem onSelect={handleOpenProject}>
                     <FolderOpen className="size-4" />
                     Open project
                  </ContextMenuItem>
                  <ContextMenuItem onSelect={() => setUpdateDialogOpen(true)}>
                     <Radio className="size-4" />
                     New update
                  </ContextMenuItem>
                  <ContextMenuItem onSelect={() => setDeleteDialogOpen(true)} variant="destructive">
                     <Trash2 className="size-4" />
                     Delete project…
                  </ContextMenuItem>
               </ContextMenuContent>
            ) : null}
         </ContextMenu>
         <CreateProjectUpdateDialog
            project={project}
            open={updateDialogOpen}
            onOpenChange={setUpdateDialogOpen}
         />
         <DeleteProjectDialog
            project={project}
            open={deleteDialogOpen}
            onOpenChange={setDeleteDialogOpen}
         />
      </>
   );
}
