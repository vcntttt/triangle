import { customMutation } from 'convex-helpers/server/customFunctions';
import { v } from 'convex/values';
import { mutation as baseMutation, type MutationCtx } from './_generated/server';
import { agentSource, type AgentSource } from './agentSource';

export type AuthoredCtx = MutationCtx & { source?: AgentSource };

// Every mutation that leaves a signed record accepts `source`. The interface sends none and signs
// as the user; the MCP server always sends one.
export const mutation = customMutation(baseMutation, {
   args: { source: v.optional(agentSource) },
   input: async (_ctx, { source }): Promise<{ ctx: { source?: AgentSource }; args: {} }> => {
      if (source?.agent === 'me') throw new Error('An agent cannot sign as the user.');
      return { ctx: { source }, args: {} };
   },
});

export function authorOf(ctx: AuthoredCtx) {
   return { actorId: ctx.source?.agent ?? 'me', source: ctx.source };
}
