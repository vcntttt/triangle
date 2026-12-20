'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
   Select,
   SelectContent,
   SelectItem,
   SelectTrigger,
   SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Bell, Send } from 'lucide-react';
import { toast } from 'sonner';
import type { Project } from '@/lib/models';
import { getStaleHealthLabel } from '@/lib/projects-presentation';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import { health as healthOptions } from '@/lib/ui-catalog';
import { ProjectHealthIcon } from './project-health-icon';
import { ProjectIconGlyph } from './project-icon';
import { projectAttentionListQuery, useProjectCommands } from '@/src/data/projects';
import { useQuery } from '@tanstack/react-query';

const updateDateFormatter = new Intl.DateTimeFormat('en-US', {
   timeZone: 'UTC',
});

function getHealthIcon(healthId: string) {
   return <ProjectHealthIcon health={healthId} className="size-4" />;
}

interface HealthPopoverProps {
   project: Project;
}

export function HealthPopover({ project }: HealthPopoverProps) {
   const [isComposing, setIsComposing] = useState(false);
   const declaredHealth = project.staleHealth?.declared.id ?? project.health.id;
   const defaultHealth = declaredHealth === 'no-update' ? 'on-track' : declaredHealth;
   const [draftHealth, setDraftHealth] = useState<Project['health']['id'] | null>(null);
   const [draftAttention, setDraftAttention] = useState<string | null>(null);
   const selectedHealth = draftHealth ?? defaultHealth;
   const selectedAttention = draftAttention ?? project.attention.id;
   const [body, setBody] = useState('');
   const [isSubmitting, setIsSubmitting] = useState(false);
   const { createProjectUpdate } = useProjectCommands();
   const isMobile = useIsMobile();
   const { data: attentionOptions = [] } = useQuery(projectAttentionListQuery());

   const latestUpdateDate = project.latestUpdate
      ? updateDateFormatter.format(new Date(project.latestUpdate.createdAt))
      : updateDateFormatter.format(new Date(project.startDate));

   const staleHealthLabel = getStaleHealthLabel(project);

   const handleCreateUpdate = async () => {
      const trimmedBody = body.trim();

      if (!trimmedBody) {
         toast.error('Project update cannot be empty');
         return;
      }

      setIsSubmitting(true);

      try {
         await createProjectUpdate({
            projectId: project.id,
            health: selectedHealth,
            attention: selectedAttention,
            body: trimmedBody,
         });

         setBody('');
         setDraftHealth(null);
         setDraftAttention(null);
         setIsComposing(false);
         toast.success('Project update posted');
      } catch (error) {
         console.error('Failed to create project update.', error);
         toast.error('Project update could not be posted');
      } finally {
         setIsSubmitting(false);
      }
   };

   return (
      <Popover>
         <PopoverTrigger asChild>
            <Button
               className="flex items-center justify-center gap-1 h-7 px-2"
               size="sm"
               variant="ghost"
               title={staleHealthLabel ?? undefined}
            >
               {getHealthIcon(project.health.id)}
               <span className="text-xs mt-[1px] ml-0.5 hidden xl:inline">
                  {project.health.name}
               </span>
            </Button>
         </PopoverTrigger>
         <PopoverContent
            side={isMobile ? 'bottom' : 'left'}
            className={cn('p-0 w-[480px]', isMobile ? 'w-full' : '')}
         >
            <div className="flex items-center justify-between border-b p-3">
               <div className="flex items-center gap-2">
                  <ProjectIconGlyph
                     icon={project.iconConfig}
                     className="size-4 shrink-0 text-muted-foreground"
                  />
                  <h4 className="font-medium text-sm">{project.name}</h4>
               </div>
               <div className="flex items-center gap-2">
                  <Button variant="ghost" size="sm" className="h-7 px-2 text-xs">
                     Subscribe
                  </Button>
                  <Button
                     variant="outline"
                     size="sm"
                     className="h-7 px-2 text-xs flex items-center gap-1"
                     onClick={() => setIsComposing((value) => !value)}
                  >
                     <Bell className="size-3" />
                     New update
                  </Button>
               </div>
            </div>
            <div className="p-3 space-y-3">
               <div className="flex items-center justify-start gap-3">
                  <div className="flex items-center gap-2">
                     {getHealthIcon(project.health.id)}
                     <span className="text-sm">{project.health.name}</span>
                  </div>
                  <div className="flex items-center gap-2">
                     <Avatar className="size-5">
                        <AvatarImage src={project.lead.avatarUrl} alt={project.lead.name} />
                        <AvatarFallback>{project.lead.name.charAt(0)}</AvatarFallback>
                     </Avatar>
                     <span className="text-xs text-muted-foreground">{project.lead.name}</span>
                     <span className="text-xs text-muted-foreground">·</span>
                     <span className="text-xs text-muted-foreground">{latestUpdateDate}</span>
                  </div>
               </div>

               {staleHealthLabel && (
                  <p className="rounded-md bg-muted/60 px-2.5 py-1.5 text-xs text-muted-foreground">
                     {staleHealthLabel}
                  </p>
               )}

               <div>
                  <p className="text-sm text-muted-foreground">
                     {project.latestUpdate?.body ?? project.health.description}
                  </p>
               </div>

               {isComposing && (
                  <div className="space-y-2 border-t pt-3">
                     <Select
                        value={selectedHealth}
                        onValueChange={(value) => setDraftHealth(value as Project['health']['id'])}
                     >
                        <SelectTrigger className="h-8">
                           <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                           {healthOptions.flatMap((item) =>
                              item.id === 'no-update' ? (
                                 []
                              ) : (
                                 <SelectItem key={item.id} value={item.id}>
                                    <span className="flex items-center gap-2">
                                       {getHealthIcon(item.id)}
                                       {item.name}
                                    </span>
                                 </SelectItem>
                              )
                           )}
                        </SelectContent>
                     </Select>
                     <Select value={selectedAttention} onValueChange={setDraftAttention}>
                        <SelectTrigger className="h-8">
                           <SelectValue placeholder="Attention" />
                        </SelectTrigger>
                        <SelectContent>
                           {attentionOptions.map((item) => (
                              <SelectItem key={item.id} value={item.id}>
                                 <span className="flex items-center gap-2">
                                    <span
                                       className="size-2 rounded-full"
                                       style={{ backgroundColor: item.color }}
                                    />
                                    {item.name}
                                 </span>
                              </SelectItem>
                           ))}
                        </SelectContent>
                     </Select>
                     <Textarea
                        value={body}
                        onChange={(event) => setBody(event.target.value)}
                        placeholder="Write a project update..."
                        className="min-h-24 resize-none text-sm"
                     />
                     <div className="flex justify-end">
                        <Button
                           size="sm"
                           className="h-8 gap-1.5"
                           disabled={isSubmitting}
                           onClick={() => {
                              void handleCreateUpdate();
                           }}
                        >
                           <Send className="size-3.5" />
                           Post update
                        </Button>
                     </div>
                  </div>
               )}
            </div>
         </PopoverContent>
      </Popover>
   );
}
