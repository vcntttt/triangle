'use client';

import { FormEvent, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { GripVertical, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
   DropdownMenu,
   DropdownMenuContent,
   DropdownMenuItem,
   DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
   Select,
   SelectContent,
   SelectItem,
   SelectTrigger,
   SelectValue,
} from '@/components/ui/select';
import {
   Sheet,
   SheetContent,
   SheetDescription,
   SheetFooter,
   SheetHeader,
   SheetTitle,
} from '@/components/ui/sheet';
import type { ProjectOptionLike } from '@/lib/projects-presentation';
import {
   projectAttentionListQuery,
   projectPriorityListQuery,
   projectStatusListQuery,
   useProjectCommands,
} from '@/src/data/projects';

const defaultColors = [
   '#ef4444',
   '#f97316',
   '#facc15',
   '#22c55e',
   '#38bdf8',
   '#8b5cf6',
   '#ec4899',
   '#94a3b8',
];

type OptionType = 'status' | 'priority' | 'attention';
type ProjectViewType = 'list' | 'board';

interface SheetState {
   open: boolean;
   type: OptionType;
   mode: 'create' | 'edit';
   optionId?: string;
   name: string;
   color: string;
   // Attention only: days between expected updates, or 'none' to never decay health.
   cadence: string;
}

const cadenceChoices = [
   { value: '7', label: 'Every week' },
   { value: '14', label: 'Every 2 weeks' },
   { value: '30', label: 'Every month' },
   { value: 'none', label: 'No updates expected' },
];

const toCadenceDays = (cadence: string) => (cadence === 'none' ? null : Number(cadence));

const initialSheetState: SheetState = {
   open: false,
   type: 'status',
   mode: 'create',
   optionId: undefined,
   name: '',
   color: defaultColors[7],
   cadence: 'none',
};

export function ProjectOptionsSettings() {
   const { data: liveStatuses } = useQuery(projectStatusListQuery());
   const { data: livePriorities } = useQuery(projectPriorityListQuery());
   const { data: liveAttentions } = useQuery(projectAttentionListQuery());
   const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
   const [draggedId, setDraggedId] = useState<string | null>(null);
   const [isSaving, setIsSaving] = useState(false);
   const [sheetState, setSheetState] = useState<SheetState>(initialSheetState);
   const {
      createProjectPriority,
      createProjectStatus,
      deleteProjectPriority,
      deleteProjectStatus,
      reorderProjectPriorities,
      reorderProjectStatuses,
      updateProjectPriority,
      updateProjectStatus,
      createProjectAttention,
      deleteProjectAttention,
      reorderProjectAttentions,
      updateProjectAttention,
   } = useProjectCommands();

   const statuses = liveStatuses ?? [];
   const priorities = livePriorities ?? [];
   const attentions = liveAttentions ?? [];
   const currentItems =
      sheetState.type === 'status'
         ? statuses
         : sheetState.type === 'priority'
           ? priorities
           : attentions;
   const orderedStatuses = useMemo(() => {
      const statuses = liveStatuses ?? [];
      return {
         list: [...statuses].sort((a, b) => a.listPosition - b.listPosition),
         board: [...statuses].sort((a, b) => a.boardPosition - b.boardPosition),
      };
   }, [liveStatuses]);
   const orderedPriorities = useMemo(() => {
      const priorities = livePriorities ?? [];
      return {
         list: [...priorities].sort((a, b) => a.listPosition - b.listPosition),
         board: [...priorities].sort((a, b) => a.boardPosition - b.boardPosition),
      };
   }, [livePriorities]);
   const orderedAttentions = useMemo(() => {
      const attentions = liveAttentions ?? [];
      return {
         list: [...attentions].sort((a, b) => a.listPosition - b.listPosition),
         board: [...attentions].sort((a, b) => a.boardPosition - b.boardPosition),
      };
   }, [liveAttentions]);

   const openCreateSheet = (type: OptionType) => {
      setSheetState({
         open: true,
         type,
         mode: 'create',
         optionId: undefined,
         name: '',
         color: defaultColors[7],
         cadence: 'none',
      });
   };

   const openEditSheet = (type: OptionType, option: ProjectOptionLike) => {
      setSheetState({
         open: true,
         type,
         mode: 'edit',
         optionId: option.id,
         name: option.name,
         color: option.color,
         cadence: option.updateCadenceDays ? String(option.updateCadenceDays) : 'none',
      });
   };

   const closeSheet = () => {
      setSheetState(initialSheetState);
   };

   const handleDelete = async (type: OptionType, id: string) => {
      setPendingDeleteId(id);

      try {
         if (type === 'status') {
            await deleteProjectStatus({ id });
            toast.success('Status deleted');
         } else if (type === 'priority') {
            await deleteProjectPriority({ id });
            toast.success('Priority deleted');
         } else {
            await deleteProjectAttention({ id });
            toast.success('Attention state deleted');
         }
      } catch (error) {
         const message = error instanceof Error ? error.message : 'Option could not be deleted.';
         toast.error(message);
      } finally {
         setPendingDeleteId(null);
      }
   };

   const handleReorder = async (
      type: OptionType,
      view: ProjectViewType,
      activeId: string,
      overId: string
   ) => {
      if (activeId === overId) {
         return;
      }

      const options =
         type === 'status'
            ? orderedStatuses[view]
            : type === 'priority'
              ? orderedPriorities[view]
              : orderedAttentions[view];
      const activeIndex = options.findIndex((item) => item.id === activeId);
      const overIndex = options.findIndex((item) => item.id === overId);

      if (activeIndex < 0 || overIndex < 0) {
         return;
      }

      const nextOptions = [...options];
      const [moved] = nextOptions.splice(activeIndex, 1);
      nextOptions.splice(overIndex, 0, moved);
      const orderedIds = nextOptions.map((item) => item.id);

      try {
         if (type === 'status') {
            await reorderProjectStatuses({ ids: orderedIds, view });
         } else if (type === 'priority') {
            await reorderProjectPriorities({ ids: orderedIds, view });
         } else {
            await reorderProjectAttentions({ ids: orderedIds, view });
         }
         toast.success(
            `${type === 'status' ? 'Statuses' : type === 'priority' ? 'Priorities' : 'Attention states'} reordered`
         );
      } catch (error) {
         const message = error instanceof Error ? error.message : 'Options could not be reordered.';
         toast.error(message);
      }
   };

   const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();

      if (!sheetState.name.trim()) {
         toast.error('Name is required');
         return;
      }

      setIsSaving(true);

      try {
         if (sheetState.type === 'status') {
            if (sheetState.mode === 'create') {
               await createProjectStatus({
                  name: sheetState.name,
                  color: sheetState.color,
               });
               toast.success('Status created');
            } else if (sheetState.optionId) {
               await updateProjectStatus({
                  id: sheetState.optionId,
                  name: sheetState.name,
                  color: sheetState.color,
               });
               toast.success('Status updated');
            }
         } else if (sheetState.type === 'priority' && sheetState.mode === 'create') {
            await createProjectPriority({
               name: sheetState.name,
               color: sheetState.color,
            });
            toast.success('Priority created');
         } else if (sheetState.type === 'priority' && sheetState.optionId) {
            await updateProjectPriority({
               id: sheetState.optionId,
               name: sheetState.name,
               color: sheetState.color,
            });
            toast.success('Priority updated');
         } else if (sheetState.mode === 'create') {
            await createProjectAttention({
               name: sheetState.name,
               color: sheetState.color,
               updateCadenceDays: toCadenceDays(sheetState.cadence),
            });
            toast.success('Attention state created');
         } else if (sheetState.optionId) {
            await updateProjectAttention({
               id: sheetState.optionId,
               name: sheetState.name,
               color: sheetState.color,
               updateCadenceDays: toCadenceDays(sheetState.cadence),
            });
            toast.success('Attention state updated');
         }

         closeSheet();
      } catch (error) {
         const message = error instanceof Error ? error.message : 'Option could not be saved.';
         toast.error(message);
      } finally {
         setIsSaving(false);
      }
   };

   return (
      <>
         <div className="space-y-8">
            <ProjectViewOptionsSection
               title="List view"
               description="Manage project options and their order in lists, filters, and forms."
               statuses={orderedStatuses.list}
               priorities={orderedPriorities.list}
               attentions={orderedAttentions.list}
               draggedId={draggedId}
               pendingDeleteId={pendingDeleteId}
               onCreate={openCreateSheet}
               onEdit={openEditSheet}
               onDelete={(type, id) => void handleDelete(type, id)}
               onDragStart={setDraggedId}
               onDragEnd={(type, activeId, overId) => {
                  setDraggedId(null);
                  void handleReorder(type, 'list', activeId, overId);
               }}
            />

            <ProjectViewOptionsSection
               title="Board view"
               description="Set the column order used when boards are grouped by status, priority, or attention."
               statuses={orderedStatuses.board}
               priorities={orderedPriorities.board}
               attentions={orderedAttentions.board}
               draggedId={draggedId}
               pendingDeleteId={pendingDeleteId}
               onDragStart={setDraggedId}
               onDragEnd={(type, activeId, overId) => {
                  setDraggedId(null);
                  void handleReorder(type, 'board', activeId, overId);
               }}
            />
         </div>

         <Sheet open={sheetState.open} onOpenChange={(open) => (!open ? closeSheet() : undefined)}>
            <SheetContent>
               <SheetHeader>
                  <SheetTitle>
                     {sheetState.mode === 'create' ? 'Create' : 'Edit'} {sheetState.type}
                  </SheetTitle>
                  <SheetDescription>
                     Changes apply immediately to project create and edit flows.
                  </SheetDescription>
               </SheetHeader>

               <form onSubmit={handleSubmit} className="px-4 space-y-5">
                  <div className="space-y-2">
                     <Label htmlFor="option-name">Name</Label>
                     <Input
                        id="option-name"
                        value={sheetState.name}
                        onChange={(event) =>
                           setSheetState((state) => ({ ...state, name: event.target.value }))
                        }
                        placeholder={
                           sheetState.type === 'status'
                              ? 'In QA'
                              : sheetState.type === 'priority'
                                ? 'Critical'
                                : 'Waiting on'
                        }
                        maxLength={80}
                     />
                  </div>

                  <div className="space-y-3">
                     <Label>Color</Label>
                     <div className="flex flex-wrap gap-2">
                        {defaultColors.map((item) => (
                           <button
                              key={item}
                              type="button"
                              className="size-7 rounded-full border ring-offset-background data-[selected=true]:ring-2 data-[selected=true]:ring-ring data-[selected=true]:ring-offset-2"
                              style={{ backgroundColor: item }}
                              data-selected={sheetState.color.toLowerCase() === item.toLowerCase()}
                              aria-label={`Use color ${item}`}
                              onClick={() => setSheetState((state) => ({ ...state, color: item }))}
                           />
                        ))}
                     </div>
                     <div className="flex items-center gap-3">
                        <Input
                           type="color"
                           value={sheetState.color}
                           onChange={(event) =>
                              setSheetState((state) => ({ ...state, color: event.target.value }))
                           }
                           className="h-9 w-14 p-1 shrink-0"
                        />
                        <Input
                           value={sheetState.color}
                           onChange={(event) =>
                              setSheetState((state) => ({ ...state, color: event.target.value }))
                           }
                           placeholder="#94a3b8"
                        />
                     </div>
                  </div>

                  {sheetState.type === 'attention' && (
                     <div className="space-y-2">
                        <Label htmlFor="option-cadence">Expected updates</Label>
                        <Select
                           value={sheetState.cadence}
                           onValueChange={(cadence) =>
                              setSheetState((state) => ({ ...state, cadence }))
                           }
                        >
                           <SelectTrigger id="option-cadence" className="w-full">
                              <SelectValue />
                           </SelectTrigger>
                           <SelectContent>
                              {cadenceChoices.map((choice) => (
                                 <SelectItem key={choice.value} value={choice.value}>
                                    {choice.label}
                                 </SelectItem>
                              ))}
                              {!cadenceChoices.some(
                                 (choice) => choice.value === sheetState.cadence
                              ) && (
                                 <SelectItem value={sheetState.cadence}>
                                    Every {sheetState.cadence} days
                                 </SelectItem>
                              )}
                           </SelectContent>
                        </Select>
                        <p className="text-xs text-muted-foreground">
                           Health drops to At Risk after one missed period and to Off Track after
                           two.
                        </p>
                     </div>
                  )}

                  <SheetFooter className="px-0">
                     <Button
                        type="button"
                        variant="outline"
                        onClick={closeSheet}
                        disabled={isSaving}
                     >
                        Cancel
                     </Button>
                     <Button
                        type="submit"
                        disabled={
                           isSaving || (currentItems.length === 0 && sheetState.mode === 'edit')
                        }
                     >
                        {isSaving ? 'Saving...' : 'Save'}
                     </Button>
                  </SheetFooter>
               </form>
            </SheetContent>
         </Sheet>
      </>
   );
}

function ProjectViewOptionsSection({
   title,
   description,
   statuses,
   priorities,
   attentions,
   draggedId,
   pendingDeleteId,
   onCreate,
   onEdit,
   onDelete,
   onDragStart,
   onDragEnd,
}: {
   title: string;
   description: string;
   statuses: ProjectOptionLike[];
   priorities: ProjectOptionLike[];
   attentions: ProjectOptionLike[];
   draggedId: string | null;
   pendingDeleteId: string | null;
   onCreate?: (type: OptionType) => void;
   onEdit?: (type: OptionType, option: ProjectOptionLike) => void;
   onDelete?: (type: OptionType, id: string) => void;
   onDragStart: (id: string) => void;
   onDragEnd: (type: OptionType, activeId: string, overId: string) => void;
}) {
   return (
      <section className="space-y-4">
         <div>
            <h3 className="font-semibold">{title}</h3>
            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
         </div>
         <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 xl:grid-cols-3">
            <OptionListCard
               title="Project statuses"
               description="Order of project statuses."
               items={statuses}
               onCreate={onCreate ? () => onCreate('status') : undefined}
               onEdit={onEdit ? (option) => onEdit('status', option) : undefined}
               onDelete={onDelete ? (id) => onDelete('status', id) : undefined}
               pendingDeleteId={pendingDeleteId}
               draggable
               draggedId={draggedId}
               onDragStart={onDragStart}
               onDragEnd={(activeId, overId) => onDragEnd('status', activeId, overId)}
            />
            <OptionListCard
               title="Project priorities"
               description="Order of project priorities."
               items={priorities}
               onCreate={onCreate ? () => onCreate('priority') : undefined}
               onEdit={onEdit ? (option) => onEdit('priority', option) : undefined}
               onDelete={onDelete ? (id) => onDelete('priority', id) : undefined}
               pendingDeleteId={pendingDeleteId}
               draggable
               draggedId={draggedId}
               onDragStart={onDragStart}
               onDragEnd={(activeId, overId) => onDragEnd('priority', activeId, overId)}
            />
            <OptionListCard
               title="Project attention"
               description="How much attention each project needs right now."
               items={attentions}
               onCreate={onCreate ? () => onCreate('attention') : undefined}
               onEdit={onEdit ? (option) => onEdit('attention', option) : undefined}
               onDelete={onDelete ? (id) => onDelete('attention', id) : undefined}
               pendingDeleteId={pendingDeleteId}
               draggable
               draggedId={draggedId}
               onDragStart={onDragStart}
               onDragEnd={(activeId, overId) => onDragEnd('attention', activeId, overId)}
            />
         </div>
      </section>
   );
}

function OptionListCard({
   title,
   description,
   items,
   onCreate,
   onEdit,
   onDelete,
   pendingDeleteId,
   draggable = false,
   draggedId,
   onDragStart,
   onDragEnd,
}: {
   title: string;
   description: string;
   items: ProjectOptionLike[];
   onCreate?: () => void;
   onEdit?: (option: ProjectOptionLike) => void;
   onDelete?: (id: string) => void;
   pendingDeleteId: string | null;
   draggable?: boolean;
   draggedId?: string | null;
   onDragStart?: (id: string) => void;
   onDragEnd?: (activeId: string, overId: string) => void;
}) {
   return (
      <div className="rounded-lg border bg-card p-5 space-y-4">
         <div className="flex items-start justify-between gap-3">
            <div>
               <h3 className="font-medium text-card-foreground">{title}</h3>
               <p className="text-sm text-muted-foreground mt-1">{description}</p>
            </div>
            {onCreate && (
               <Button size="sm" variant="secondary" onClick={onCreate}>
                  <Plus className="size-4" />
                  Add
               </Button>
            )}
         </div>

         <div className="space-y-1.5">
            {items.map((item) => (
               <div
                  key={item.id}
                  draggable={draggable}
                  onDragStart={() => onDragStart?.(item.id)}
                  onDragOver={(event) => {
                     if (draggable) {
                        event.preventDefault();
                     }
                  }}
                  onDragEnter={(event) => {
                     if (draggable) {
                        event.preventDefault();
                     }
                  }}
                  onDrop={(event) => {
                     event.preventDefault();
                     event.stopPropagation();

                     if (draggable && draggedId) {
                        onDragEnd?.(draggedId, item.id);
                     }
                  }}
                  className="group flex items-center justify-between gap-3 rounded-md border px-3 py-2 hover:bg-accent/50"
                  style={{
                     opacity: draggable && draggedId === item.id ? 0.5 : 1,
                  }}
               >
                  <div className="flex items-center gap-3 min-w-0">
                     {draggable ? (
                        <GripVertical className="size-4 shrink-0 text-muted-foreground/60" />
                     ) : null}
                     <span
                        className="size-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: item.color }}
                     />
                     <p className="text-sm font-medium truncate">{item.name}</p>
                  </div>

                  {onEdit && onDelete && (
                     <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                           <Button
                              size="icon"
                              variant="ghost"
                              className="size-7 opacity-0 group-hover:opacity-100 focus:opacity-100"
                              disabled={pendingDeleteId === item.id}
                              aria-label={`Manage ${item.name}`}
                           >
                              <MoreHorizontal className="size-4" />
                           </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                           <DropdownMenuItem onClick={() => onEdit(item)}>
                              <Pencil className="size-4" />
                              Edit
                           </DropdownMenuItem>
                           <DropdownMenuItem
                              className="text-destructive"
                              onClick={() => onDelete(item.id)}
                           >
                              <Trash2 className="size-4" />
                              Delete
                           </DropdownMenuItem>
                        </DropdownMenuContent>
                     </DropdownMenu>
                  )}
               </div>
            ))}
         </div>
      </div>
   );
}
