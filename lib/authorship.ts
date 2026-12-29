import type { AgentSource } from '../convex/agentSource';

export type { AgentSource };

// «claude-opus-5-6 · high»: the model as the provider names it, which tells versions apart.
export function describeModel(source: AgentSource) {
   return [source.model, source.effort].filter(Boolean).join(' · ');
}

export type ModelVendor = 'claude' | 'openai' | 'google' | 'other';

export function modelVendor(model: string): ModelVendor {
   if (/claude/i.test(model)) return 'claude';
   if (/gpt|codex/i.test(model)) return 'openai';
   if (/gemini/i.test(model)) return 'google';
   return 'other';
}

const capitalize = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

// «claude-opus-5-6» → «Opus 5.6», «gpt-6.3-astra» → «GPT-6.3 Astra», «gemini-4-neon» →
// «Gemini 4 Neon». Any other id is read the same way, so a new provider needs no rule.
export function modelName(model: string) {
   const id = (model.split('/').at(-1) ?? model).replace(/\[.*\]$/, '').replace(/-\d{8}$/, '');
   const words = id.split('-');
   if (words[0] === 'claude') {
      const version = words.slice(1).filter((word) => /^\d+$/.test(word));
      const family = words.slice(1).filter((word) => !/^\d+$/.test(word));
      return [...family.map(capitalize), version.join('.')].filter(Boolean).join(' ') || id;
   }
   if (words[0] === 'gpt' && words[1]) {
      return [`GPT-${words[1]}`, ...words.slice(2).map(capitalize)].join(' ');
   }
   return id
      .replace(/(?<=-\d{1,2})-(?=\d{1,2}(?:-|$))/g, '.')
      .split('-')
      .map(capitalize)
      .join(' ');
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
