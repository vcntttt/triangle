'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import {
   Archive,
   ArrowLeft,
   Activity,
   ChevronDown,
   Copy,
   GitBranch,
   Link2,
   Maximize2,
   MessageSquare,
   Minimize2,
   MoreHorizontal,
   Paperclip,
   Plus,
   ArrowUp,
   Trash2,
   X,
} from 'lucide-react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import {
   DropdownMenu,
   DropdownMenuContent,
   DropdownMenuItem,
   DropdownMenuSeparator,
   DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { LabelSelector } from './label-selector';
import { LabelBadge } from './label-badge';
import { PrioritySelector } from './priority-selector';
import { StatusSelector } from './status-selector';
import { AssigneeUser } from './assignee-user';
import { IssueAttachments } from './issue-attachments';
import { IssueDocuments } from './issue-documents';
import { IssueRowContextMenu } from './issue-context-menu';
import { IssueDueDatePicker } from './issue-due-date';
import { useIssuesData } from '@/components/common/issues/issues-data-context';
import { toast } from 'sonner';
import type { Issue, User } from '@/lib/models';
import {
   buildIssueBranchName,
   buildIssueMarkdown,
   buildIssueUrl,
   copyIssueText,
} from '@/lib/issue-clipboard';
import { ProjectSelector } from '@/components/layout/sidebar/create-new-issue/project-selector';
import { AreaSelector } from '@/components/layout/sidebar/create-new-issue/area-selector';
import { ParentIssueSelector } from './parent-issue-selector';
import { cn } from '@/lib/utils';
import { priorities, status as statusOptions } from '@/lib/ui-catalog';
import { issueChipClassName } from './issue-chip';
import { IssueEnvironmentSelector } from './issue-environment';
import { parseIssueInlineTokens } from '@/lib/issue-inline-tokens';
import { usePendingAction } from '@/hooks/use-pending-action';
import { useProjectOptions } from '@/hooks/use-project-options';
import { useLabelOptions } from '@/hooks/use-label-options';
import { useViewerUser } from '@/hooks/use-viewer-user';
import { issueDetailQuery, useIssueCommands } from '@/src/data/issues';
import { MarkdownContent } from './markdown-content';
import { IssueDependencyFlow } from './issue-dependencies';
import { IssueHumanAction } from './issue-human-action';
import { InlineLinks } from '@/components/common/inline-links';

const agentAvatars: Record<string, string> = {
   opencode: 'https://opencode.ai/favicon.ico',
   codex: 'https://chatgpt.com/favicon.ico',
   claude: 'https://claude.ai/favicon.ico',
};

const agentNames: Record<string, string> = {
   agent: 'Agent',
   opencode: 'OpenCode',
   codex: 'Codex',
   claude: 'Claude',
   antigravity: 'Antigravity',
};

// Local copy of a server-backed text field. Server changes replace it unless the user has
// unsaved edits in progress, so autosave echoes never eat keystrokes typed meanwhile.
// Activity rows store a Spanish `message` from older writes; render by `type` so history reads in one language.
const activityCopy: Record<string, string> = {
   created: 'created the issue',
   status_changed: 'changed the status',
   title_changed: 'changed the title',
   description_changed: 'updated the description',
   priority_changed: 'changed the priority',
   environment_changed: 'changed the environment',
   assignee_changed: 'changed the assignee',
   estimate_changed: 'changed the estimate',
   due_date_changed: 'changed the due date',
   human_action_changed: 'changed «Te toca»',
   project_changed: 'changed the project',
   area_changed: 'changed the area',
   parent_changed: 'changed the parent issue',
   label_added: 'added a label',
   label_removed: 'removed a label',
   artifact_added: 'added an artifact',
   attachment_added: 'attached a file',
   attachment_removed: 'removed an attachment',
   blocker_added: 'added a blocker',
   blocker_removed: 'removed a blocker',
};

function useFieldDraft(serverValue: string, isEditing: boolean) {
   const [draft, setDraft] = useState(serverValue);
   const [syncedValue, setSyncedValue] = useState(serverValue);

   if (serverValue !== syncedValue) {
      setSyncedValue(serverValue);
      if (!isEditing || draft === syncedValue) setDraft(serverValue);
   }

   return [draft, setDraft] as const;
}

function resolveCommentAuthor(authorId: string, viewer: User): User {
   if (authorId === 'me' || authorId === viewer.id) {
      return viewer;
   }

   const normalizedId = authorId.toLowerCase();
   const name = agentNames[normalizedId];
   if (name) {
      return {
         id: authorId,
         name,
         avatarUrl:
            agentAvatars[normalizedId] ??
            'https://api.dicebear.com/7.x/bottts/svg?seed=agent&radius=50',
         email: `${normalizedId}@agent.local`,
         status: 'online',
         role: 'Member',
         joinedDate: '2026-01-01',
         teamIds: [],
      };
   }

   return { ...viewer, id: authorId };
}

// Filas de propiedades sin caja: el valor es el selector existente, con estilo de la fila
// para que parezca texto y solo se resalte en hover.
const propertyValueClassName =
   'flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 text-[13px] font-normal text-foreground [&_button]:h-7 [&_button]:border-transparent [&_button]:bg-transparent [&_button]:px-1.5 [&_button]:font-normal [&_button]:shadow-none [&_button:hover]:bg-accent/60';

function PropertyRow({ label, children }: { label: string; children: ReactNode }) {
   return (
      <div className="flex min-h-8 items-center gap-3">
         <span className="w-[88px] shrink-0 text-xs text-muted-foreground">{label}</span>
         <div className={propertyValueClassName}>{children}</div>
      </div>
   );
}

function IssueDetailProperties({
   issue,
   canBecomeSubissue,
   condensed = false,
}: {
   issue: Issue;
   canBecomeSubissue: boolean;
   condensed?: boolean;
}) {
   const {
      updateIssueProject,
      updateIssueArea,
      updateIssueParent,
      updateIssueEnvironment,
      updateIssueDueDate,
   } = useIssuesData();

   const handleProjectChange = (project: Issue['project']) => {
      updateIssueProject(issue.id, project);
      if (issue.area?.projectId !== project?.id) {
         updateIssueArea(issue.id, null);
      }
   };

   const handleParentChange = (parent: Issue['parent']) => {
      if (!canBecomeSubissue && parent) {
         toast.error('Issues with subissues cannot become subissues');
         return;
      }

      updateIssueParent(issue.id, parent ?? null);
      if (parent) {
         toast.success(`Parent set to ${parent.identifier}`);
      }
   };

   return (
      <div className="flex flex-col gap-0.5">
         <PropertyRow label="Status">
            <StatusSelector status={issue.status} issueId={issue.id} display="chip" />
         </PropertyRow>
         <PropertyRow label="Priority">
            <PrioritySelector priority={issue.priority} issueId={issue.id} display="chip" />
         </PropertyRow>
         <PropertyRow label="Environment">
            <IssueEnvironmentSelector
               environment={issue.environment}
               onChange={(environment) => updateIssueEnvironment(issue.id, environment)}
            />
         </PropertyRow>
         <PropertyRow label="Assignee">
            <AssigneeUser user={issue.assignee} issueId={issue.id} showPresence={false} />
         </PropertyRow>
         <PropertyRow label="Project">
            <ProjectSelector
               project={issue.project}
               onChange={handleProjectChange}
               showShortcut={false}
               triggerClassName={issueChipClassName}
               variant="ghost"
               size="sm"
            />
         </PropertyRow>
         {!condensed ? (
            <>
               <PropertyRow label="Area">
                  <AreaSelector
                     project={issue.project}
                     area={issue.area}
                     onChange={(area) => updateIssueArea(issue.id, area?.id ?? null)}
                     triggerClassName={issueChipClassName}
                     variant="ghost"
                     size="sm"
                  />
               </PropertyRow>
               <PropertyRow label="Labels">
                  <LabelSelector issueId={issue.id} />
               </PropertyRow>
               <PropertyRow label="Due date">
                  <IssueDueDatePicker
                     dueDate={issue.dueDate}
                     statusId={issue.status.id}
                     onChange={(dueDate) => updateIssueDueDate(issue.id, dueDate)}
                  />
               </PropertyRow>
               {!issue.parent ? (
                  <PropertyRow label="Parent">
                     <ParentIssueSelector
                        issueId={issue.id}
                        parent={null}
                        onChange={handleParentChange}
                        compact
                        emptyLabel="Add parent"
                     />
                  </PropertyRow>
               ) : null}
            </>
         ) : null}
      </div>
   );
}

export function IssueDetail({
   issueId,
   initialIssue,
   onDelete,
   onArchive,
   onMobileBack,
   mobileBack = false,
   onClose,
   expanded = false,
   onExpandedChange,
}: {
   issueId: string;
   initialIssue?: Issue;
   onDelete?: (issueId: string) => void;
   onArchive?: (issueId: string) => void;
   onMobileBack?: () => void;
   mobileBack?: boolean;
   onClose?: () => void;
   expanded?: boolean;
   onExpandedChange?: (expanded: boolean) => void;
}) {
   const navigate = useNavigate();
   const {
      getIssueById,
      getAllIssues,
      updateIssueContent,
      deleteIssue,
      archiveIssue,
      updateIssueProject,
      addIssueLabel,
      clearIssueHumanAction,
   } = useIssuesData();
   const {
      createIssue,
      addIssueBlocker,
      removeIssueBlocker,
      addIssueComment,
      generateAttachmentUploadUrl,
      addIssueAttachment,
      deleteIssueAttachment,
   } = useIssueCommands();
   const projectOptions = useProjectOptions();
   const labelOptions = useLabelOptions();
   const currentUser = useViewerUser();
   const presentationIssue = useMemo(
      () => getIssueById(issueId) ?? initialIssue ?? null,
      [getIssueById, issueId, initialIssue]
   );
   // Issue lists omit descriptions, so the detail query is the only source. Undefined means it is
   // still loading: editing then would overwrite the stored text.
   const { data: issueDetail } = useQuery({
      ...issueDetailQuery(presentationIssue?.identifier ?? ''),
      enabled: Boolean(presentationIssue),
   });
   const descriptionLoaded = issueDetail !== undefined;
   const presentationDescription = issueDetail?.description ?? '';
   const createdAtLabel = presentationIssue
      ? format(new Date(presentationIssue.createdAt), 'MMM dd, yyyy')
      : '';
   const [editingTitle, setEditingTitle] = useState(false);
   const [editingDescription, setEditingDescription] = useState(false);
   const [title, setTitle] = useFieldDraft(presentationIssue?.title ?? '', editingTitle);
   const [description, setDescription] = useFieldDraft(presentationDescription, editingDescription);
   const [subissueComposerOpen, setSubissueComposerOpen] = useState(false);
   const [newSubissueTitle, setNewSubissueTitle] = useState('');
   const [newSubissueDescription, setNewSubissueDescription] = useState('');
   const [creatingSubissue, runSubissueCreate] = usePendingAction();
   const newSubissueTitleRef = useRef<HTMLInputElement | null>(null);
   const [commentBody, setCommentBody] = useState('');
   const [submittingComment, runCommentSubmit] = usePendingAction();
   const [uploadingAttachment, runAttachmentUpload] = usePendingAction();
   const [draggingFiles, setDraggingFiles] = useState(false);
   const attachmentInputRef = useRef<HTMLInputElement | null>(null);

   const comments = issueDetail?.comments ?? [];
   const activity = issueDetail?.activity ?? [];
   const attachments = issueDetail?.attachments ?? [];

   const applyInlineTokenMetadata = useCallback(
      (rawTitle: string) => {
         const inlineDraft = parseIssueInlineTokens(rawTitle, projectOptions, labelOptions);
         const finalTitle = inlineDraft.title || rawTitle.trim();

         if (inlineDraft.project) {
            updateIssueProject(issueId, inlineDraft.project);
         }

         inlineDraft.labels.forEach((label) => {
            addIssueLabel(issueId, label);
         });

         return finalTitle;
      },
      [addIssueLabel, issueId, labelOptions, projectOptions, updateIssueProject]
   );

   // Inline #label and @project tokens wait for blur or Enter, so a pause mid-word can't apply them.
   useEffect(() => {
      if (!presentationIssue) return;
      const inlineDraft = parseIssueInlineTokens(title, projectOptions, labelOptions);
      if (inlineDraft.hasInlineTokens) return;
      const nextTitle = title.trim();
      if (!nextTitle || nextTitle === presentationIssue.title.trim()) return;

      const timeout = setTimeout(() => {
         updateIssueContent(issueId, { title: nextTitle });
      }, 1000);

      return () => clearTimeout(timeout);
   }, [labelOptions, presentationIssue, projectOptions, title, issueId, updateIssueContent]);

   useEffect(() => {
      if (!descriptionLoaded) return;
      const trimmed = description.trim();
      if (trimmed === presentationDescription.trim()) return;

      const timeout = setTimeout(() => {
         updateIssueContent(issueId, { description: trimmed });
      }, 1000);

      return () => clearTimeout(timeout);
   }, [description, descriptionLoaded, issueId, presentationDescription, updateIssueContent]);

   if (!presentationIssue) {
      return (
         <div className="flex h-full items-center justify-center bg-container p-8 text-center">
            <div className="space-y-2">
               <h3 className="text-lg font-semibold">Issue not found</h3>
               <p className="text-sm text-muted-foreground">
                  The selected issue is no longer available in the workspace.
               </p>
            </div>
         </div>
      );
   }

   const canBecomeSubissue = presentationIssue.subissues.length === 0;

   const persistTitle = () => {
      const nextTitle = applyInlineTokenMetadata(title);

      if (!nextTitle || nextTitle === presentationIssue.title) {
         setTitle(presentationIssue.title);
         return;
      }

      setTitle(nextTitle);
      updateIssueContent(issueId, { title: nextTitle });
   };

   const persistDescription = () => {
      const nextDescription = description.trim();

      if (!descriptionLoaded || nextDescription === presentationDescription.trim()) {
         return;
      }

      updateIssueContent(issueId, { description: nextDescription });
   };

   // Edits autosave as you type, so Escape finishes editing and keeps the text.
   const handleEditorShortcuts = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.key === 'Escape') {
         event.preventDefault();
         event.currentTarget.blur();
      }
   };

   const handleDelete = () => {
      if (!window.confirm(`Delete ${presentationIssue.identifier}? This cannot be undone.`)) {
         return;
      }

      deleteIssue(issueId);
      toast.success('Issue deleted');
      if (onDelete) {
         onDelete(issueId);
         return;
      }

      void navigate({ to: '/issues', replace: true });
   };

   const handleArchive = () => {
      archiveIssue(issueId);
      toast.success('Issue archived');
      if (onArchive) {
         onArchive(issueId);
         return;
      }

      void navigate({ to: '/issues', replace: true });
   };

   const handleSubmitComment = () =>
      runCommentSubmit(async () => {
         const body = commentBody.trim();
         if (!body || !presentationIssue) return;

         try {
            await addIssueComment({
               issueId: presentationIssue.id,
               body,
               kind: 'comment',
            });
            setCommentBody('');
            toast.success('Comment added');
         } catch (error) {
            console.error('Failed to add comment.', error);
            toast.error('Comment could not be added');
         }
      });

   const handleCreateSubissue = () =>
      runSubissueCreate(async () => {
         const inlineDraft = parseIssueInlineTokens(newSubissueTitle, projectOptions, labelOptions);
         const finalTitle = inlineDraft.title || newSubissueTitle.trim();
         const finalProject = inlineDraft.project ?? presentationIssue.project;
         const finalArea =
            finalProject?.id === presentationIssue.project?.id ? presentationIssue.area : null;

         if (!finalTitle) {
            toast.error('Subissue title is required');
            return;
         }

         try {
            await createIssue({
               title: finalTitle,
               description: newSubissueDescription.trim() || undefined,
               status: statusOptions.find((item) => item.id === 'to-do')?.id ?? statusOptions[0].id,
               priority:
                  priorities.find((item) => item.id === 'no-priority')?.id ?? priorities[0].id,
               environment: presentationIssue.environment,
               assigneeId: currentUser.id,
               parentIssueId: presentationIssue.id,
               projectId: finalProject?.id ?? null,
               areaId: finalArea?.id ?? null,
               labelIds: inlineDraft.labels.map((label) => label.id),
            });
            setNewSubissueTitle('');
            setNewSubissueDescription('');
            setSubissueComposerOpen(true);
            requestAnimationFrame(() => {
               newSubissueTitleRef.current?.focus();
            });
            toast.success('Subissue created');
         } catch (error) {
            console.error('Failed to create subissue.', error);
            toast.error('Subissue could not be created');
         }
      });

   const handleUploadAttachments = (files: FileList | File[]) =>
      runAttachmentUpload(async () => {
         if (!presentationIssue) return;
         const list = Array.from(files);
         if (list.length === 0) return;

         const results = await Promise.all(
            list.map(async (file) => {
               try {
                  const uploadUrl = await generateAttachmentUploadUrl({});
                  const response = await fetch(uploadUrl, {
                     method: 'POST',
                     headers: { 'Content-Type': file.type || 'application/octet-stream' },
                     body: file,
                  });
                  if (!response.ok) {
                     throw new Error(`Upload failed (${response.status})`);
                  }
                  const { storageId } = (await response.json()) as { storageId: string };
                  await addIssueAttachment({
                     issueId: presentationIssue.id,
                     storageId: storageId as Parameters<typeof addIssueAttachment>[0]['storageId'],
                     fileName: file.name || 'attachment',
                     contentType: file.type || 'application/octet-stream',
                     size: file.size,
                  });
                  return true;
               } catch (error) {
                  console.error('Failed to upload attachment.', error);
                  toast.error(`Could not upload ${file.name}`);
                  return false;
               }
            })
         );
         const uploadedCount = results.filter(Boolean).length;

         if (uploadedCount > 0) {
            toast.success(
               uploadedCount === 1 ? 'Attachment uploaded' : `${uploadedCount} attachments uploaded`
            );
         }
      });

   const handleDeleteAttachment = async (attachmentId: string) => {
      try {
         await deleteIssueAttachment({ attachmentId });
         toast.success('Attachment removed');
      } catch (error) {
         console.error('Failed to delete attachment.', error);
         toast.error('Attachment could not be removed');
      }
   };

   const handleDescriptionPaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const files = Array.from(event.clipboardData.files);
      if (files.length === 0) return;
      event.preventDefault();
      void handleUploadAttachments(files);
   };

   const handleAddBlocker = async () => {
      const identifier = window.prompt('Identificador de la tarea que bloquea esta issue');
      if (!identifier) return;

      const issue = getAllIssues().find(
         (item) => item.identifier.toLowerCase() === identifier.trim().toLowerCase()
      );
      if (!issue) {
         toast.error('Tarea no encontrada');
         return;
      }

      try {
         await addIssueBlocker({
            blockedIssueId: presentationIssue.id,
            blockerIssueId: issue.id,
         });
         toast.success('Blocker added');
      } catch (error) {
         toast.error(error instanceof Error ? error.message : 'Could not add the blocker');
      }
   };

   const dependencyFlow = (
      <IssueDependencyFlow
         issue={presentationIssue}
         onAddBlocker={() => void handleAddBlocker()}
         onRemoveBlocker={(blockedIssueId, blockerIssueId) => {
            void removeIssueBlocker({ blockedIssueId, blockerIssueId });
         }}
         compact={expanded}
      />
   );

   return (
      <div className="flex h-full flex-col bg-container">
         <div className="flex items-center justify-between px-4 h-10 border-b border-border">
            <div className="flex items-center gap-3 min-w-0">
               <SidebarTrigger className="inline-flex lg:hidden" />
               {mobileBack &&
                  (onMobileBack ? (
                     <Button variant="ghost" size="xs" onClick={onMobileBack}>
                        <ArrowLeft className="size-4" />
                        Back
                     </Button>
                  ) : (
                     <Button variant="ghost" size="xs" asChild>
                        <Link to="/issues">
                           <ArrowLeft className="size-4" />
                           Back
                        </Link>
                     </Button>
                  ))}
               <span
                  className="text-xs text-muted-foreground hidden sm:inline-block"
                  suppressHydrationWarning
               >
                  Created {createdAtLabel}
               </span>
            </div>

            <div className="flex items-center gap-1">
               <Button
                  variant="ghost"
                  size="icon"
                  className="size-7"
                  onClick={() =>
                     void copyIssueText(buildIssueUrl(presentationIssue.identifier), 'Issue URL')
                  }
                  aria-label="Copy issue URL"
                  title="Copy issue URL"
               >
                  <Link2 className="size-3.5 text-muted-foreground" />
               </Button>
               <Button
                  variant="ghost"
                  size="icon"
                  className="size-7"
                  onClick={() => void copyIssueText(presentationIssue.identifier, 'Issue ID')}
                  aria-label="Copy issue ID"
                  title={`Copy ${presentationIssue.identifier}`}
               >
                  <Copy className="size-3.5 text-muted-foreground" />
               </Button>
               <Button
                  variant="ghost"
                  size="icon"
                  className="hidden size-7 sm:inline-flex"
                  onClick={() =>
                     void copyIssueText(
                        buildIssueBranchName(presentationIssue.identifier, presentationIssue.title),
                        'Branch name'
                     )
                  }
                  aria-label="Copy git branch name"
                  title="Copy git branch name"
               >
                  <GitBranch className="size-3.5 text-muted-foreground" />
               </Button>
               <Button
                  variant="ghost"
                  size="icon"
                  className="size-7"
                  disabled={uploadingAttachment}
                  onClick={() => attachmentInputRef.current?.click()}
                  aria-label="Attach file"
                  title="Attach file or image"
               >
                  <Paperclip className="size-3.5 text-muted-foreground" />
               </Button>
               <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                     <Button
                        variant="ghost"
                        size="icon"
                        className="size-7"
                        aria-label="Issue actions"
                        title="More actions"
                     >
                        <MoreHorizontal className="size-4 text-muted-foreground" />
                     </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                     <DropdownMenuItem onSelect={() => attachmentInputRef.current?.click()}>
                        <Paperclip className="size-4" />
                        Attach file or image
                     </DropdownMenuItem>
                     <DropdownMenuItem onSelect={() => void handleAddBlocker()}>
                        <Plus className="size-4" />
                        Add blocker
                     </DropdownMenuItem>
                     <DropdownMenuSeparator />
                     <DropdownMenuItem
                        onSelect={() =>
                           void copyIssueText(
                              buildIssueUrl(presentationIssue.identifier),
                              'Issue URL'
                           )
                        }
                     >
                        <Link2 className="size-4" />
                        Copy issue URL
                     </DropdownMenuItem>
                     <DropdownMenuItem
                        onSelect={() =>
                           void copyIssueText(presentationIssue.identifier, 'Issue ID')
                        }
                     >
                        <Copy className="size-4" />
                        Copy issue ID
                     </DropdownMenuItem>
                     <DropdownMenuItem
                        onSelect={() =>
                           void copyIssueText(
                              buildIssueBranchName(
                                 presentationIssue.identifier,
                                 presentationIssue.title
                              ),
                              'Branch name'
                           )
                        }
                     >
                        <GitBranch className="size-4" />
                        Copy git branch
                     </DropdownMenuItem>
                     <DropdownMenuItem
                        onSelect={() =>
                           void copyIssueText(
                              buildIssueMarkdown(
                                 presentationIssue.identifier,
                                 presentationIssue.title
                              ),
                              'Markdown title'
                           )
                        }
                     >
                        <Copy className="size-4" />
                        Copy as Markdown
                     </DropdownMenuItem>
                     <DropdownMenuSeparator />
                     <DropdownMenuItem onSelect={handleArchive}>
                        <Archive className="size-4" />
                        Archive issue
                     </DropdownMenuItem>
                     <DropdownMenuItem onSelect={handleDelete} variant="destructive">
                        <Trash2 className="size-4" />
                        Delete issue
                     </DropdownMenuItem>
                  </DropdownMenuContent>
               </DropdownMenu>
               {onExpandedChange ? (
                  <Button
                     variant="ghost"
                     size="icon"
                     className="hidden size-7 lg:inline-flex"
                     onClick={() => onExpandedChange(!expanded)}
                     aria-label={expanded ? 'Restore split view' : 'Expand issue detail'}
                     title={expanded ? 'Restore split view' : 'Expand issue detail'}
                  >
                     {expanded ? (
                        <Minimize2 className="size-4 text-muted-foreground" />
                     ) : (
                        <Maximize2 className="size-4 text-muted-foreground" />
                     )}
                  </Button>
               ) : null}
               {onClose ? (
                  <Button
                     variant="ghost"
                     size="icon"
                     className="size-7"
                     onClick={onClose}
                     aria-label="Close issue detail"
                     title="Close issue detail"
                  >
                     <X className="size-4 text-muted-foreground" />
                  </Button>
               ) : null}
            </div>
         </div>

         <div className={cn('h-full overflow-y-auto', expanded ? 'px-8 py-8' : 'px-5 pb-6 pt-8')}>
            <div
               className={cn(
                  'mx-auto w-full',
                  expanded
                     ? 'grid max-w-[1480px] gap-8 lg:grid-cols-[minmax(0,1fr)_380px] xl:gap-10 xl:grid-cols-[minmax(0,1fr)_400px]'
                     : 'max-w-4xl'
               )}
            >
               <main
                  className={cn(
                     'min-w-0 space-y-6 rounded-lg transition-colors',
                     draggingFiles && 'bg-accent/30 ring-1 ring-ring'
                  )}
                  onDragOver={(event) => {
                     if (!event.dataTransfer.types.includes('Files')) return;
                     event.preventDefault();
                     setDraggingFiles(true);
                  }}
                  onDragLeave={(event) => {
                     if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                     setDraggingFiles(false);
                  }}
                  onDrop={(event) => {
                     if (event.dataTransfer.files.length === 0) return;
                     event.preventDefault();
                     setDraggingFiles(false);
                     void handleUploadAttachments(event.dataTransfer.files);
                  }}
               >
                  <div className="space-y-3">
                     <div className="text-xs font-semibold uppercase tracking-normal text-muted-foreground">
                        {presentationIssue.identifier}
                     </div>
                     <Textarea
                        value={title}
                        onChange={(event) => setTitle(event.target.value)}
                        onFocus={() => setEditingTitle(true)}
                        onBlur={() => {
                           persistTitle();
                           setEditingTitle(false);
                        }}
                        onKeyDown={(event) => {
                           if (event.key === 'Enter') {
                              event.preventDefault();
                              event.currentTarget.blur();
                           }
                           handleEditorShortcuts(event);
                        }}
                        rows={1}
                        className="min-h-0 resize-none border-none bg-transparent px-0 text-2xl font-semibold leading-tight tracking-tight shadow-none md:text-2xl focus-visible:ring-0"
                     />
                     {presentationIssue.parent && (
                        <Link
                           to="/issues/$issueIdentifier"
                           params={{ issueIdentifier: presentationIssue.parent.identifier }}
                           className="group block min-w-0 space-y-1.5 text-[13px] text-muted-foreground"
                        >
                           <div className="whitespace-nowrap text-[11px] font-medium uppercase tracking-wide">
                              Sub-issue of{' '}
                              <span className="text-foreground transition-colors group-hover:text-foreground/80">
                                 {presentationIssue.parent.identifier}
                              </span>
                           </div>
                           <div className="flex min-w-0 items-start gap-2 transition-colors group-hover:text-foreground">
                              {(() => {
                                 const parent = getIssueById(presentationIssue.parent!.id);
                                 return parent ? (
                                    <span
                                       className="mt-1.5 size-2 shrink-0 rounded-full"
                                       style={{ backgroundColor: parent.status.color }}
                                    />
                                 ) : null;
                              })()}
                              <span className="line-clamp-2 min-w-0 leading-5">
                                 {presentationIssue.parent.title}
                              </span>
                           </div>
                        </Link>
                     )}
                     {presentationIssue.humanAction ? (
                        <IssueHumanAction
                           action={presentationIssue.humanAction}
                           onDone={() => clearIssueHumanAction(issueId)}
                        />
                     ) : null}
                     <IssueDetailProperties
                        issue={presentationIssue}
                        canBecomeSubissue={canBecomeSubissue}
                        condensed={expanded}
                     />
                  </div>

                  <div className="max-w-none">
                     <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
                        <span>Description</span>
                     </div>
                     {!descriptionLoaded ? (
                        <div className="min-h-[156px]" aria-busy="true" />
                     ) : editingDescription ? (
                        <Textarea
                           autoFocus
                           value={description}
                           onChange={(event) => setDescription(event.target.value)}
                           onPaste={handleDescriptionPaste}
                           onBlur={() => {
                              persistDescription();
                              setEditingDescription(false);
                           }}
                           onKeyDown={(event) => {
                              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                                 event.preventDefault();
                                 event.currentTarget.blur();
                              }
                              handleEditorShortcuts(event);
                           }}
                           placeholder="Add a description..."
                           rows={7}
                           className="min-h-[156px] resize-none rounded-lg border bg-card p-4 text-sm leading-relaxed"
                        />
                     ) : (
                        <div
                           role="button"
                           tabIndex={0}
                           onClick={() => setEditingDescription(true)}
                           onKeyDown={(event) => {
                              if (event.key === 'Enter' || event.key === ' ') {
                                 event.preventDefault();
                                 setEditingDescription(true);
                              }
                           }}
                           className="-mx-3 block min-h-[156px] w-[calc(100%+1.5rem)] rounded-lg border border-transparent px-3 py-2.5 text-left text-[15px] leading-7 text-foreground transition-colors hover:border-border hover:bg-card/50"
                        >
                           {description.trim() ? (
                              <MarkdownContent content={description} />
                           ) : (
                              <span className="text-[15px] text-muted-foreground">
                                 Add a description...
                              </span>
                           )}
                        </div>
                     )}
                  </div>

                  <IssueDocuments
                     issueId={presentationIssue.id}
                     projectId={presentationIssue.project?.id}
                     documents={issueDetail?.documents ?? []}
                     artifacts={issueDetail?.artifacts ?? []}
                  />

                  <IssueAttachments
                     attachments={attachments}
                     uploading={uploadingAttachment}
                     fileInputRef={attachmentInputRef}
                     onFilesSelected={(files) => void handleUploadAttachments(files)}
                     onDelete={(attachmentId) => void handleDeleteAttachment(attachmentId)}
                  />

                  {!expanded ? dependencyFlow : null}

                  <section className="space-y-3 pt-4">
                     <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-muted-foreground">
                           <MessageSquare className="-mt-0.5 inline-block size-3.5" /> Comments{' '}
                           {comments.length > 0 && (
                              <span className="text-muted-foreground/70">({comments.length})</span>
                           )}
                        </span>
                     </div>

                     <div className="flex gap-3">
                        <Avatar className="size-8 shrink-0">
                           <AvatarImage src={currentUser.avatarUrl} alt={currentUser.name} />
                           <AvatarFallback>{currentUser.name[0]}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0 flex-1 space-y-2">
                           <Textarea
                              value={commentBody}
                              onChange={(event) => setCommentBody(event.target.value)}
                              onKeyDown={(event) => {
                                 if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                                    event.preventDefault();
                                    void handleSubmitComment();
                                 }
                              }}
                              placeholder="Write a comment..."
                              rows={3}
                              className="min-h-[84px] resize-none rounded-lg border bg-card px-3.5 py-3 text-sm leading-relaxed"
                           />
                           <div className="flex items-center justify-end">
                              <Button
                                 variant="secondary"
                                 size="icon"
                                 className="size-7"
                                 disabled={!commentBody.trim() || submittingComment}
                                 onClick={() => void handleSubmitComment()}
                                 aria-label="Send comment"
                                 title="Send comment (⌘/Ctrl+Enter)"
                              >
                                 <ArrowUp className="size-4" />
                              </Button>
                           </div>
                        </div>
                     </div>

                     {comments.length > 0 && (
                        <div className="space-y-4 pt-2">
                           {comments.map((comment) => {
                              const author = resolveCommentAuthor(comment.authorId, currentUser);
                              return (
                                 <div key={comment.id} className="flex gap-3">
                                    <Avatar className="size-8 shrink-0">
                                       <AvatarImage src={author.avatarUrl} alt={author.name} />
                                       <AvatarFallback>{author.name[0]}</AvatarFallback>
                                    </Avatar>
                                    <div className="min-w-0 flex-1 space-y-1">
                                       <div className="flex items-center gap-2 text-sm">
                                          <span className="font-medium">{author.name}</span>
                                          <span
                                             className="text-xs text-muted-foreground"
                                             suppressHydrationWarning
                                          >
                                             {format(
                                                new Date(comment.createdAt),
                                                'MMM dd, yyyy h:mm a'
                                             )}
                                          </span>
                                       </div>
                                       <p className="whitespace-pre-wrap text-sm text-foreground">
                                          <InlineLinks text={comment.body} />
                                       </p>
                                    </div>
                                 </div>
                              );
                           })}
                        </div>
                     )}
                  </section>

                  <section className="pt-4">
                     <details className="group" open>
                        <summary className="flex cursor-pointer list-none items-center justify-between rounded-md text-xs font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                           <span>
                              <Activity className="-mt-0.5 mr-1.5 inline-block size-3.5" /> Activity{' '}
                              <span className="text-muted-foreground/70">({activity.length})</span>
                           </span>
                           <ChevronDown className="size-4 transition-transform group-open:rotate-180" />
                        </summary>

                        <div className="relative mt-4 space-y-0.5 border-l border-border/70 pl-5">
                           {activity.map((event) => {
                              const author = resolveCommentAuthor(event.actorId, currentUser);
                              const hasValueChange =
                                 event.fromValue !== null || event.toValue !== null;

                              return (
                                 <div key={event.id} className="relative flex gap-3 py-2">
                                    <span
                                       className="absolute -left-[1.58rem] top-3 size-2 rounded-full border-2 border-background bg-muted-foreground/60"
                                       aria-hidden="true"
                                    />
                                    <Avatar className="size-6 shrink-0">
                                       <AvatarImage src={author.avatarUrl} alt={author.name} />
                                       <AvatarFallback className="text-[10px]">
                                          {author.name[0]}
                                       </AvatarFallback>
                                    </Avatar>
                                    <div className="min-w-0 flex-1 text-xs leading-5">
                                       <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                                          <span className="font-medium text-foreground">
                                             {author.name}
                                          </span>
                                          <span className="text-muted-foreground">
                                             {activityCopy[event.type] ?? event.message}
                                          </span>
                                          {hasValueChange && (
                                             <span className="text-muted-foreground">
                                                {event.fromValue ?? 'None'} →{' '}
                                                {event.toValue ?? 'None'}
                                             </span>
                                          )}
                                          <span
                                             className="text-muted-foreground/70"
                                             suppressHydrationWarning
                                          >
                                             ·{' '}
                                             {format(
                                                new Date(event.createdAt),
                                                'MMM dd, yyyy h:mm a'
                                             )}
                                          </span>
                                       </div>
                                    </div>
                                 </div>
                              );
                           })}
                        </div>
                     </details>
                  </section>

                  <section className="space-y-3 pt-4">
                     <div className="text-xs font-medium text-muted-foreground">
                        Sub-issues
                        {presentationIssue.subissues.length > 0 && (
                           <span className="text-muted-foreground/70">
                              {' '}
                              ({presentationIssue.subissues.length})
                           </span>
                        )}
                     </div>
                     <div className="space-y-3">
                        {presentationIssue.subissues.map((subissue) => {
                           const childIssue = getIssueById(subissue.id);
                           const subissueStatus = childIssue?.status ?? subissue.status;
                           const subissuePriority = childIssue?.priority ?? subissue.priority;
                           const subissueLabels = childIssue?.labels ?? [];
                           const subissueDescription = (
                              ('description' in subissue && typeof subissue.description === 'string'
                                 ? subissue.description
                                 : null) ??
                              childIssue?.description ??
                              ''
                           ).trim();
                           const hasSubissueDescription = Boolean(subissueDescription);
                           const hasSubissueLabels = subissueLabels.length > 0;

                           return (
                              <IssueRowContextMenu key={subissue.id} issueId={subissue.id}>
                                 <div
                                    className={cn(
                                       'flex gap-2 rounded-lg border border-border/70 bg-card/30 px-2.5 py-2 transition-colors hover:bg-popover',
                                       hasSubissueDescription ? 'items-start' : 'items-center'
                                    )}
                                 >
                                    <div
                                       className={cn(
                                          'flex items-center gap-0.5',
                                          hasSubissueDescription && 'pt-0.5'
                                       )}
                                       onMouseDownCapture={(event) => event.stopPropagation()}
                                    >
                                       <PrioritySelector
                                          priority={subissuePriority}
                                          issueId={subissue.id}
                                       />
                                       <StatusSelector
                                          status={subissueStatus}
                                          issueId={subissue.id}
                                       />
                                    </div>
                                    <Link
                                       to="/issues/$issueIdentifier"
                                       params={{ issueIdentifier: subissue.identifier }}
                                       className="min-w-0 flex-1 space-y-1"
                                    >
                                       <div className="flex min-w-0 items-center gap-2">
                                          <div className="min-w-0 flex-1 truncate text-sm font-medium leading-5 text-foreground">
                                             {subissue.title}
                                          </div>
                                          {hasSubissueLabels && (
                                             <div className="ml-auto flex shrink-0 items-center gap-1">
                                                <LabelBadge label={subissueLabels} />
                                             </div>
                                          )}
                                       </div>
                                       {subissueDescription && (
                                          <p className="line-clamp-2 text-xs text-muted-foreground">
                                             {subissueDescription}
                                          </p>
                                       )}
                                    </Link>
                                 </div>
                              </IssueRowContextMenu>
                           );
                        })}

                        {subissueComposerOpen ? (
                           <div className="rounded-xl border bg-card">
                              <div className="px-4 pt-3">
                                 <div className="flex items-start gap-3">
                                    <div className="pt-2">
                                       <div className="size-4 rounded-full border border-muted-foreground/50" />
                                    </div>
                                    <div className="flex-1 space-y-3">
                                       <Input
                                          ref={newSubissueTitleRef}
                                          value={newSubissueTitle}
                                          onChange={(event) =>
                                             setNewSubissueTitle(event.target.value)
                                          }
                                          onKeyDown={(event) => {
                                             if (event.key === 'Enter') {
                                                event.preventDefault();
                                                void handleCreateSubissue();
                                             }
                                          }}
                                          placeholder="Issue title"
                                          className="h-auto border-none bg-transparent p-0 text-base font-medium shadow-none focus-visible:ring-0"
                                       />
                                       <Textarea
                                          value={newSubissueDescription}
                                          onChange={(event) =>
                                             setNewSubissueDescription(event.target.value)
                                          }
                                          onKeyDown={(event) => {
                                             if (
                                                (event.metaKey || event.ctrlKey) &&
                                                event.key === 'Enter'
                                             ) {
                                                event.preventDefault();
                                                void handleCreateSubissue();
                                             }
                                          }}
                                          placeholder="Add description..."
                                          rows={2}
                                          className="min-h-0 resize-none border-none bg-transparent p-0 text-sm shadow-none focus-visible:ring-0"
                                       />
                                    </div>
                                 </div>
                              </div>
                              <div className="flex items-center justify-end gap-2 border-t px-4 py-2.5">
                                 <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => {
                                       setSubissueComposerOpen(false);
                                       setNewSubissueTitle('');
                                       setNewSubissueDescription('');
                                    }}
                                 >
                                    Cancel
                                 </Button>
                                 <Button
                                    size="sm"
                                    onClick={() => {
                                       void handleCreateSubissue();
                                    }}
                                    disabled={creatingSubissue}
                                 >
                                    Create
                                 </Button>
                              </div>
                           </div>
                        ) : (
                           <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 px-0 text-muted-foreground hover:text-foreground"
                              onClick={() => setSubissueComposerOpen(true)}
                           >
                              <Plus className="size-4" />
                              Add sub-issues
                           </Button>
                        )}
                     </div>
                  </section>
               </main>

               {expanded ? (
                  <aside className="min-w-0 border-t border-border/60 pt-8 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
                     {dependencyFlow}
                  </aside>
               ) : null}
            </div>
         </div>
      </div>
   );
}
