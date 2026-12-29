import { ArrowUpRight } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { describeModel, type AgentSource } from '@/lib/authorship';
import type { User } from '@/lib/models';
import { threadUrl } from '@/lib/t3-threads';
import { cn } from '@/lib/utils';

const agentAvatars: Record<string, string> = {
   opencode: 'https://opencode.ai/favicon.ico',
   codex: 'https://chatgpt.com/favicon.ico',
   claude: 'https://claude.ai/favicon.ico',
};

const agentNames: Record<string, string> = {
   opencode: 'OpenCode',
};

// Agents sign with the name of their harness or of their product: both are the same author.
const agentAliases: Record<string, string> = { 'claude-code': 'claude', 'codex-cli': 'codex' };

export interface Author {
   name: string;
   avatarUrl: string;
}

export function resolveAuthor(actorId: string, viewer: User): Author {
   if (actorId === 'me' || actorId === viewer.id) return viewer;
   const signedAs = actorId.toLowerCase();
   const id = agentAliases[signedAs] ?? signedAs;
   return {
      name: agentNames[id] ?? id.charAt(0).toUpperCase() + id.slice(1),
      avatarUrl: agentAvatars[id] ?? 'https://api.dicebear.com/7.x/bottts/svg?seed=agent&radius=50',
   };
}

export function AuthorAvatar({ author, className }: { author: Author; className?: string }) {
   return (
      <Avatar className={cn('size-8 shrink-0', className)}>
         <AvatarImage src={author.avatarUrl} alt="" />
         <AvatarFallback className="text-[0.7em]">{author.name[0]}</AvatarFallback>
      </Avatar>
   );
}

// Model, effort and T3 Code thread, as they were when the agent wrote.
export function AuthorSource({ source }: { source: AgentSource | null }) {
   if (!source) return null;
   const url = threadUrl(source.thread);
   const threadTitle = source.threadTitle ?? 'Thread';
   return (
      <span className="inline-flex max-w-full min-w-0 flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
         <span className="break-words">
            {describeModel(source)}
            {source.subagent ? ` · subagent ${source.subagent}` : null}
            {source.verified ? null : (
               <span title="The agent declared this itself; its harness did not confirm it.">
                  {' '}
                  · self-reported
               </span>
            )}
         </span>
         {url ? (
            <a
               href={url}
               target="_blank"
               rel="noreferrer"
               title={`Open in T3 Code: ${threadTitle}`}
               className="inline-flex max-w-64 min-w-0 items-center gap-0.5 rounded-sm underline-offset-2 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
               <span className="truncate">{threadTitle}</span>
               <ArrowUpRight className="size-3 shrink-0" />
            </a>
         ) : null}
      </span>
   );
}
