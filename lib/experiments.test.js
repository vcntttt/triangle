import assert from 'node:assert/strict';
import test from 'node:test';
import { create, update } from '../convex/experiments';

function context() {
   const rows = new Map();
   return {
      db: {
         get: async (id) => rows.get(id) ?? null,
         insert: async (_table, doc) => {
            rows.set('e1', { ...doc, _id: 'e1' });
            return 'e1';
         },
         patch: async (id, patch) => Object.assign(rows.get(id), patch),
      },
   };
}

test('an experiment with a prompt is categorized and keeps it when other fields change', async () => {
   const ctx = context();
   const created = await create._handler(ctx, { title: 'Slop audit', prompt: ' Find slop. ' });
   assert.equal(created.category, 'prompt');

   const renamed = await update._handler(ctx, { experimentId: 'e1', title: 'Audit' });
   assert.equal(renamed.prompt, 'Find slop.');
});
