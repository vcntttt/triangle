'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatDistanceToNow } from 'date-fns';
import { Github, RefreshCw, Unplug } from 'lucide-react';
import { toast } from 'sonner';
import { getErrorMessage } from '@/lib/error-message';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { usePendingAction } from '@/hooks/use-pending-action';
import { projectRepositoryQuery, useDocumentCommands } from '@/src/data/documents';

// Which GitHub repository a project reads its Markdown from, and how the last read went.
export function ProjectRepository({ projectId }: { projectId: string }) {
   const { connectRepository } = useDocumentCommands();
   const { data: repository } = useQuery(projectRepositoryQuery(projectId));
   const [draft, setDraft] = useState<string | null>(null);
   const [isSaving, runSave] = usePendingAction();

   const connect = (name: string | null) =>
      runSave(async () => {
         try {
            await connectRepository({ projectId, repository: name });
            setDraft(null);
         } catch (error) {
            toast.error(getErrorMessage(error, 'Could not change the repository.'));
         }
      });

   if (repository === undefined) return null;

   if (repository === null) {
      if (draft === null) {
         return (
            <Button
               size="sm"
               variant="ghost"
               className="text-muted-foreground"
               onClick={() => setDraft('')}
            >
               <Github className="size-3.5" /> Read documents from GitHub
            </Button>
         );
      }
      return (
         <form
            className="flex max-w-md items-center gap-2 px-3"
            onSubmit={(event) => {
               event.preventDefault();
               void connect(draft);
            }}
         >
            <Input
               autoFocus
               value={draft}
               onChange={(event) => setDraft(event.target.value)}
               onKeyDown={(event) => {
                  if (event.key === 'Escape') setDraft(null);
               }}
               placeholder="owner/repository"
               aria-label="GitHub repository"
               className="h-8 text-sm"
            />
            <Button size="sm" type="submit" disabled={isSaving || !draft.trim()}>
               Connect
            </Button>
            <Button size="sm" type="button" variant="ghost" onClick={() => setDraft(null)}>
               Cancel
            </Button>
         </form>
      );
   }

   const isSyncing = repository.status === 'syncing';
   return (
      <div className="space-y-1 px-3">
         <div className="flex min-w-0 items-center gap-2">
            <h2 className="min-w-0 truncate text-sm font-medium">
               <a
                  href={`https://github.com/${repository.fullName}`}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:underline"
               >
                  {repository.fullName}
               </a>
            </h2>
            <span
               className="shrink-0 text-xs text-muted-foreground"
               role="status"
               suppressHydrationWarning
            >
               {isSyncing
                  ? 'Reading…'
                  : repository.syncedAt
                    ? `Read ${formatDistanceToNow(repository.syncedAt, { addSuffix: true })}`
                    : null}
            </span>
            <Button
               size="icon"
               variant="ghost"
               className="ml-auto size-7 shrink-0"
               disabled={isSyncing || isSaving}
               onClick={() => void connect(repository.fullName)}
               aria-label="Read the repository again"
               title="Read again"
            >
               <RefreshCw className="size-3.5 text-muted-foreground" />
            </Button>
            <Button
               size="icon"
               variant="ghost"
               className="size-7 shrink-0"
               disabled={isSaving}
               onClick={() => {
                  if (
                     window.confirm(
                        `Stop reading ${repository.fullName}? Its documents and their issue links leave Triangle; the files stay in GitHub.`
                     )
                  ) {
                     void connect(null);
                  }
               }}
               aria-label="Disconnect repository"
               title="Disconnect"
            >
               <Unplug className="size-3.5 text-muted-foreground" />
            </Button>
         </div>
         {repository.message ? (
            <p
               className={
                  repository.status === 'error'
                     ? 'text-xs text-red-600 dark:text-red-400'
                     : 'text-xs text-muted-foreground'
               }
            >
               {repository.message}
            </p>
         ) : null}
      </div>
   );
}
