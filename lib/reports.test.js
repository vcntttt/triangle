import assert from 'node:assert/strict';
import test from 'node:test';
import { create as report } from '../convex/reports';
import { search } from '../convex/issues';

const issue = (n, extra) => ({
   _id: `i${n}`,
   identifier: `PON-${n}`,
   title: `Issue ${n}`,
   description: 'a very long description',
   status: 'in-progress',
   priority: 'high',
   rank: String(n),
   labelIds: [],
   projectId: 'p1',
   createdAt: n,
   updatedAt: n,
   ...extra,
});

function fixture() {
   const tables = {
      issues: [issue(1), issue(2, { status: 'backlog' }), issue(3, { status: 'completed' })],
      projects: [
         {
            _id: 'p1',
            name: 'PonderApp',
            slug: 'ponderapp',
            key: 'PON',
            health: 'at-risk',
            healthSetAt: 1,
            createdAt: 1,
            updatedAt: 1,
         },
      ],
      issueRelations: [
         { _id: 'r1', blockerIssueId: 'i1', blockedIssueId: 'i2' },
         { _id: 'r2', blockerIssueId: 'i3', blockedIssueId: 'i2' },
      ],
   };
   const db = {
      normalizeId: (table, id) => (tables[table]?.some((row) => row._id === id) ? id : null),
      get: async (id) =>
         Object.values(tables)
            .flat()
            .find((row) => row._id === id) ?? null,
      patch: async (id, patch) => Object.assign(await db.get(id), patch),
      insert: async (table, doc) => {
         const rows = (tables[table] ??= []);
         rows.push({ ...doc, _id: `${table}${rows.length}` });
         return rows.at(-1)._id;
      },
      query(table) {
         let rows = [...(tables[table] ?? [])];
         const query = {
            withIndex(_, range) {
               const builder = {
                  eq(field, value) {
                     rows = rows.filter((row) => row[field] === value);
                     return builder;
                  },
               };
               range?.(builder);
               return query;
            },
            order: () => ((rows = rows.toReversed()), query),
            collect: async () => rows,
            unique: async () => rows[0] ?? null,
            first: async () => rows[0] ?? null,
         };
         return query;
      },
   };
   return { ctx: { db }, tables };
}

test('an issue that waits for the human cannot be completed until the action is cleared', async () => {
   const { ctx, tables } = fixture();
   const action = 'Prueba el respaldo en tu teléfono';
   const line = await report._handler(ctx, {
      target: 'pon-1',
      summary: 'Respaldo integrado.',
      status: 'technical-review',
      humanAction: action,
      links: ['https://github.com/a/b/pull/12'],
      agent: 'codex',
   });
   assert.equal(line, `PON-1: technical-review. Te toca: ${action}`);
   assert.equal(
      tables.issueComments[0].body,
      'Respaldo integrado. ([PR #12](https://github.com/a/b/pull/12))'
   );

   const close = { target: 'PON-1', summary: 'Listo.', status: 'completed' };
   await assert.rejects(report._handler(ctx, close), /still waits for the human/);
   assert.equal(tables.issues[0].status, 'technical-review');

   await report._handler(ctx, { ...close, humanAction: null });
   assert.equal(tables.issues[0].status, 'completed');
   assert.equal(tables.issues[0].resolution, 'Listo.');
   assert.equal(tables.issues[0].humanAction, undefined);
});

test('a blocked issue rejects the report without leaving a comment', async () => {
   const { ctx, tables } = fixture();
   await assert.rejects(
      report._handler(ctx, { target: 'PON-2', summary: 'Hecho.', status: 'completed' }),
      /blocked by: PON-1/
   );
   assert.equal(tables.issueComments, undefined);
});

test('project reports share one weekly update, keep the health and ignore retries', async () => {
   const { ctx, tables } = fixture();
   for (const summary of ['Uno.', 'Dos.', 'Dos.']) {
      await report._handler(ctx, { target: 'PonderApp', summary });
   }
   assert.equal(tables.projectUpdates.length, 1);
   assert.match(tables.projectUpdates[0].body, /^\d+\/\d+: Uno\.\n\d+\/\d+: Dos\.$/);
   assert.equal(tables.projectUpdates[0].health, 'at-risk');
   assert.ok(tables.projects[0].healthSetAt > 1);
   await assert.rejects(
      report._handler(ctx, { target: 'pon', summary: 'x', humanAction: 'Decide' }),
      /triangle_create_issue/
   );
   await assert.rejects(report._handler(ctx, { target: 'nada', summary: 'x' }), /No issue/);
});

test('search returns compact rows with only the open blockers', async () => {
   const { ctx } = fixture();
   const [row] = await search._handler(ctx, { projectId: 'p1', statuses: ['backlog'] });
   assert.deepEqual(row.blockedBy, ['PON-1']);
   assert.equal(row.project, 'ponderapp');
   assert.ok(!('description' in row));
});
