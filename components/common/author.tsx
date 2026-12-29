'use client';

import { format, formatDistanceToNowStrict } from 'date-fns';
import { ArrowUpRight } from 'lucide-react';
import { AgentLogo } from '@/components/common/agent-logo';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useViewerUser } from '@/hooks/use-viewer-user';
import { modelName, modelVendor, type AgentSource, type ModelVendor } from '@/lib/authorship';
import type { User } from '@/lib/models';
import { threadUrl } from '@/lib/t3-threads';
import { cn } from '@/lib/utils';

// Agents sign with the name of their harness or of their product: both are the same author.
const agents: Record<string, { name: string; vendor: ModelVendor }> = {
   'claude': { name: 'Claude', vendor: 'claude' },
   'claude-code': { name: 'Claude', vendor: 'claude' },
   'codex': { name: 'Codex', vendor: 'openai' },
   'codex-cli': { name: 'Codex', vendor: 'openai' },
   'antigravity': { name: 'Antigravity', vendor: 'google' },
   'gemini': { name: 'Gemini', vendor: 'google' },
   'gemini-cli': { name: 'Gemini', vendor: 'google' },
   'opencode': { name: 'OpenCode', vendor: 'other' },
};

const isViewer = (actorId: string, viewer: User) => actorId === 'me' || actorId === viewer.id;

const resolveAgent = (actorId: string) =>
   agents[actorId.toLowerCase()] ?? {
      name: actorId.charAt(0).toUpperCase() + actorId.slice(1),
      vendor: 'other' as const,
   };

export function authorName(actorId: string, viewer: User) {
   return isViewer(actorId, viewer) ? viewer.name : resolveAgent(actorId).name;
}

export function RelativeTime({ value, className }: { value: string | number; className?: string }) {
   const date = new Date(value);
   return (
      <time
         dateTime={date.toISOString()}
         title={format(date, 'MMM dd, yyyy h:mm a')}
         className={className}
         suppressHydrationWarning
      >
         {formatDistanceToNowStrict(date, { addSuffix: true })}
      </time>
   );
}

const effortLevels = ['low', 'medium', 'high', 'xhigh', 'max'];
const effortNames: Record<string, string> = { xhigh: 'Extra high' };

function Effort({ effort }: { effort: string }) {
   const level = effortLevels.indexOf(effort);
   return (
      <span className="inline-flex items-center gap-1.5">
         {level >= 0 ? (
            <span aria-hidden="true" className="inline-flex h-2.5 items-end gap-[1.5px]">
               {effortLevels.map((name, index) => (
                  <span
                     key={name}
                     style={{ height: `${3 + index * 1.75}px` }}
                     className={cn(
                        'w-[2.5px] rounded-[1px]',
                        index <= level ? 'bg-foreground' : 'bg-foreground/25'
                     )}
                  />
               ))}
            </span>
         ) : null}
         {effortNames[effort] ?? effort.charAt(0).toUpperCase() + effort.slice(1)}
      </span>
   );
}

const signatureClassName = 'inline-flex max-w-full min-w-0 items-center gap-1.5 font-medium';

interface Author {
   actorId: string;
   source: AgentSource | null;
}

// Who wrote something, to place inside a link. An agent signs with its model.
export function AuthorLabel({
   actorId,
   source,
   className,
}: Author & {
   className?: string;
}) {
   const viewer = useViewerUser();
   if (isViewer(actorId, viewer)) {
      return (
         <span className={cn(signatureClassName, className)}>
            <Avatar className="size-[1.125rem] shrink-0">
               <AvatarImage src={viewer.avatarUrl} alt="" />
               <AvatarFallback className="text-[0.6rem]">{viewer.name[0]}</AvatarFallback>
            </Avatar>
            <span className="truncate">{viewer.name}</span>
         </span>
      );
   }
   const agent = resolveAgent(actorId);
   return (
      <span className={cn(signatureClassName, className)}>
         <AgentLogo vendor={source ? modelVendor(source.model) : agent.vendor} />
         <span className="truncate">{source ? modelName(source.model) : agent.name}</span>
      </span>
   );
}

// The same, opening the model, the reasoning and the thread it came from.
export function AuthorSignature({
   actorId,
   source,
   createdAt,
   className,
}: Author & {
   createdAt: string | number;
   className?: string;
}) {
   const viewer = useViewerUser();
   if (!source || isViewer(actorId, viewer)) {
      return <AuthorLabel actorId={actorId} source={source} className={className} />;
   }

   const agent = resolveAgent(actorId);
   const vendor = modelVendor(source.model);
   const url = threadUrl(source.thread);
   const threadTitle = source.threadTitle ?? 'Open thread';
   return (
      <Popover>
         <PopoverTrigger
            className={cn(
               signatureClassName,
               '-mx-1 -my-0.5 max-w-[calc(100%+0.5rem)] rounded-md px-1 py-0.5 transition-colors duration-100 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none data-[state=open]:bg-accent',
               className
            )}
         >
            <AgentLogo vendor={vendor} />
            <span className="truncate">{modelName(source.model)}</span>
         </PopoverTrigger>
         <PopoverContent align="start" className="w-76 max-w-[calc(100vw-1.5rem)] text-[13px]">
            <div className="mb-3 flex items-center gap-2.5">
               <AgentLogo vendor={vendor} className="size-8" />
               <div className="min-w-0">
                  <div className="font-medium">{modelName(source.model)}</div>
                  <div className="font-mono text-xs break-all text-muted-foreground">
                     {source.model}
                  </div>
               </div>
            </div>
            <dl className="grid grid-cols-[4.75rem_minmax(0,1fr)] gap-x-2.5 gap-y-1.5 [&_dt]:text-muted-foreground">
               <dt>Agent</dt>
               <dd>
                  {agent.name}
                  {source.subagent ? ` · ${source.subagent} subagent` : null}
               </dd>
               {source.effort ? (
                  <>
                     <dt>Reasoning</dt>
                     <dd>
                        <Effort effort={source.effort} />
                     </dd>
                  </>
               ) : null}
               {url ? (
                  <>
                     <dt>Thread</dt>
                     <dd>
                        <a
                           href={url}
                           target="_blank"
                           rel="noreferrer"
                           className="rounded-sm break-words underline underline-offset-2 hover:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        >
                           {threadTitle}
                           <ArrowUpRight className="ml-0.5 inline size-3" />
                        </a>
                     </dd>
                  </>
               ) : null}
               <dt>When</dt>
               <dd>{format(new Date(createdAt), 'MMM dd, yyyy h:mm a')}</dd>
            </dl>
            {source.verified ? null : (
               <p className="mt-3 text-xs text-muted-foreground">
                  The agent declared this itself; its harness did not confirm it.
               </p>
            )}
         </PopoverContent>
      </Popover>
   );
}
