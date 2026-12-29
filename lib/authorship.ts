import type { AgentSource } from '../convex/agentSource';

export type { AgentSource };

// «claude-opus-5-6 · high»: the model as the provider names it, which tells versions apart.
export function describeModel(source: AgentSource) {
   return [source.model, source.effort].filter(Boolean).join(' · ');
}

// Groups answers under the comment that opened their thread, keeping the order they came in.
export function groupThreads<Comment extends { id?: string; replyTo?: string | null }>(
   comments: Comment[]
) {
   const threads = comments
      .filter((comment) => !comment.replyTo)
      .map((root) => ({ root, replies: [] as Comment[] }));
   const byRoot = new Map(threads.map((thread) => [thread.root.id, thread]));
   for (const comment of comments) {
      if (comment.replyTo) byRoot.get(comment.replyTo)?.replies.push(comment);
   }
   return threads;
}
