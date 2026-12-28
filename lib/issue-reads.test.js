import assert from 'node:assert/strict';
import test from 'node:test';
import { byIdentifier, createWithSubissues, page, setStatus } from '../convex/issues';
import { hydrateIssueList } from './issue-wire';

function fixture() {
   const issues = Array.from({ length: 1000 }, (_, i) => ({
      _id: String(i),
      identifier: 'TRI-' + (i + 1),
      projectIssueNumber: i + 1,
      title: String(i),
      status: 'backlog',
      priority: 'low',
      rank: String(i),
      labelIds: [],
      createdAt: i,
      updatedAt: i,
      projectId: i < 2 ? 'a' : 'b',
      description: 'text',
      parentIssueId: i === 1 ? '0' : undefined,
   }));
   const tables = {
      issues,
      projects: ['a', 'b'].map((_id) => ({ _id, createdAt: 1, updatedAt: 1 })),
      issueRelations: [
         ['2', '0'],
         ['0', '3'],
         ['4', '0'],
      ].map(([blockerIssueId, blockedIssueId]) => ({ blockerIssueId, blockedIssueId })),
      issueCounters: [{ _id: 'counter', key: 'TRI', lastNumber: 900 }],
   };
   let reads = 0;
   const db = {
      get: async (id) => {
         reads++;
         return (
            Object.values(tables)
               .flat()
               .find((row) => row._id === id) ?? null
         );
      },
      patch: async (id, patch) => Object.assign(await db.get(id), patch),
      insert: async (table, doc) => {
         const rows = (tables[table] ??= []);
         const _id = table + rows.length;
         rows.push({ ...doc, _id });
         return _id;
      },
      query(table) {
         let rows = tables[table] ?? [];
         return {
            withIndex(_, range) {
               range?.({
                  eq(field, value) {
                     rows = rows.filter((row) => row[field] === value);
                     return this;
                  },
               });
               return this;
            },
            async collect() {
               reads += rows.length;
               return [...rows];
            },
            async unique() {
               return (await this.collect())[0] ?? null;
            },
         };
      },
   };
   return { ctx: { db }, reads: () => reads, tables };
}

test('status returns the board shape with external dependencies and summary children', async () => {
   const { ctx, reads } = fixture();
   const result = await setStatus._handler(ctx, { issueId: '0', status: 'to-do' });
   const cost = reads();
   const detail = await byIdentifier._handler(ctx, { issueIdentifier: 'TRI-1' });
   assert.equal(detail.subissues[0].description, 'text');
   assert.equal(result.status, 'to-do');
   assert.deepEqual(
      result.blockedBy.map((row) => row.id),
      ['2', '4']
   );
   assert.deepEqual(
      result.blocks.map((row) => row.id),
      ['3']
   );
   const { description: _description, ...summary } = detail.subissues[0];
   assert.deepEqual(result, { ...detail, subissues: [summary] });
   const { resolution: _resolution, resolvedAt: _resolvedAt, ...boardExpected } = result;
   for (const projectId of [undefined, 'a']) {
      const board = await page._handler(ctx, { projectId });
      assert.deepEqual(
         hydrateIssueList(board).find((row) => row.id === '0'),
         { ...boardExpected, description: null }
      );
   }
   assert.ok(cost < 20, String(cost));
});

test('batch creation preserves legacy numbers, counter and rank suffixes with one scan', async () => {
   const { ctx, reads, tables } = fixture();
   const input = {
      title: 'parent',
      status: 'backlog',
      priority: 'low',
      subissues: [{ title: 'one' }, { title: ' ' }, { title: 'two' }],
   };
   const result = await createWithSubissues._handler(ctx, input);
   assert.equal(result.identifier, 'TRI-1001');
   assert.deepEqual(
      result.subissues.map((row) => [row.identifier, row.rank.split('-')[1]]),
      [
         ['TRI-1003', '1003'],
         ['TRI-1002', '1002'],
      ]
   );
   assert.ok(reads() < 1020, String(reads()));
   tables.issueCounters[0].lastNumber = 2000;
   assert.equal((await createWithSubissues._handler(ctx, input)).identifier, 'TRI-2001');
});
