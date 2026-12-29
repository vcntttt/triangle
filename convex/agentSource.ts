import { v, type Infer } from 'convex/values';

// Who wrote something, copied at that moment: a thread can change model or effort later.
// Apart from authorship.ts because the schema cannot import the generated server.
export const agentSource = v.object({
   agent: v.string(),
   model: v.string(),
   effort: v.optional(v.string()),
   // t3-thread://v2/<environment>/<thread>
   thread: v.optional(v.string()),
   threadTitle: v.optional(v.string()),
   // Agent type, when a subagent of that thread wrote it.
   subagent: v.optional(v.string()),
   // The harness hook filled it in; otherwise the agent declared it.
   verified: v.optional(v.boolean()),
});

export type AgentSource = Infer<typeof agentSource>;

// Lines a version added and removed. Apart from textVersions.ts for the same reason.
export const lineChanges = v.object({ added: v.number(), removed: v.number() });
