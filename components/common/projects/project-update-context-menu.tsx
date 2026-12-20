'use client';

import { Activity, Copy, FolderOpen, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import {
   ContextMenuContent,
   ContextMenuItem,
   ContextMenuSeparator,
} from '@/components/ui/context-menu';

export function ProjectUpdateContextMenu({
   body,
   onOpenProject,
   onEditUpdate,
   onOpenPulse,
}: {
   body: string;
   onOpenProject: () => void;
   onEditUpdate: () => void;
   onOpenPulse?: () => void;
}) {
   const handleCopyBody = async () => {
      try {
         await navigator.clipboard.writeText(body);
         toast.success('Update text copied');
      } catch {
         toast.error('Could not copy update text');
      }
   };

   return (
      <ContextMenuContent className="w-56">
         <ContextMenuItem onSelect={onOpenProject}>
            <FolderOpen className="size-4" />
            Open project
         </ContextMenuItem>
         <ContextMenuItem onSelect={onEditUpdate}>
            <Pencil className="size-4" />
            Edit update
         </ContextMenuItem>
         {onOpenPulse ? (
            <ContextMenuItem onSelect={onOpenPulse}>
               <Activity className="size-4" />
               Open Pulse
            </ContextMenuItem>
         ) : null}
         <ContextMenuSeparator />
         <ContextMenuItem onSelect={() => void handleCopyBody()}>
            <Copy className="size-4" />
            Copy update text
         </ContextMenuItem>
      </ContextMenuContent>
   );
}
