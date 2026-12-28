import assert from 'node:assert/strict';
import test from 'node:test';
import {
   byIdentifier,
   create,
   migrateDescriptionsBatch,
   page,
   remove,
   search,
   update,
} from '../convex/issues';

function docBytes(doc: unknown): number {
   return Buffer.byteLength(JSON.stringify(doc), 'utf8');
}

function buildFixture(issueCount = 240) {
   const now = Date.UTC(2026, 11, 28, 18, 0, 0);
   const longBody = 'Especificación detallada con tildes y saltos de línea.\n'.repeat(60); // ~3.3 KB
   const issues = Array.from({ length: issueCount }, (_, i) => ({
      _id: `i_${i}`,
      identifier: `PON-${i + 1}`,
      projectIssueNumber: i + 1,
      projectId: 'p1',
      title: `Issue #${i + 1}`,
      description: i % 20 === 0 ? longBody.repeat(6) : longBody,
      status: i % 3 === 0 ? 'completed' : 'backlog',
      priority: 'medium',
      environment: 'development',
      assigneeId: 'me',
      rank: String(i).padStart(5, '0'),
      labelIds: [],
      createdAt: now - i * 1000,
      updatedAt: now - i * 1000,
   }));
   const tables: Record<string, Array<Record<string, any>>> = {
      projects: [
         {
            _id: 'p1',
            name: 'PonderApp',
            slug: 'ponderapp',
            key: 'PON',
            status: 'in-progress',
            priority: 'urgent',
            iconType: 'lucide',
            iconValue: 'compass',
            createdAt: now,
            updatedAt: now,
         },
      ],
      projectAreas: [],
      labels: [],
      issueStatuses: [],
      projectPriorities: [],
      issueRelations: [],
      issueCounters: [{ _id: 'c1', key: 'PON', lastNumber: issueCount }],
      issueComments: [],
      issueActivity: [],
      issueArtifacts: [],
      issueAttachments: [],
      documentIssues: [],
      issues,
      issueDescriptions: [],
   };

   let readBytes = 0;
   let readDocs = 0;
   const resetStats = () => {
      readBytes = 0;
      readDocs = 0;
   };
   const record = (doc: unknown) => {
      readDocs++;
      readBytes += docBytes(doc);
   };

   const db = {
      get: async (id: string) => {
         const found =
            Object.values(tables)
               .flat()
               .find((row) => row._id === id) ?? null;
         if (found) record(found);
         return found;
      },
      patch: async (id: string, patch: Record<string, unknown>) => {
         const row = Object.values(tables)
            .flat()
            .find((entry) => entry._id === id);
         if (!row) return;
         for (const [k, v] of Object.entries(patch)) {
            if (v === undefined) delete row[k];
            else row[k] = v;
         }
      },
      insert: async (table: string, doc: Record<string, unknown>) => {
         const rows = (tables[table] ??= []);
         const clean: Record<string, unknown> = { _id: `${table}_${rows.length + 1}` };
         for (const [k, v] of Object.entries(doc)) {
            if (v !== undefined) clean[k] = v;
         }
         rows.push(clean);
         return clean._id as string;
      },
      delete: async (id: string) => {
         for (const rows of Object.values(tables)) {
            const idx = rows.findIndex((row) => row._id === id);
            if (idx >= 0) rows.splice(idx, 1);
         }
      },
      query(table: string) {
         let rows = [...(tables[table] ?? [])];
         const q: any = {
            withIndex(_name: string, range?: (builder: any) => any) {
               const builder: any = {
                  eq(field: string, value: unknown) {
                     rows = rows.filter((row) => row[field] === value);
                     return builder;
                  },
               };
               range?.(builder);
               return q;
            },
            collect: async () => {
               for (const row of rows) record(row);
               return rows;
            },
            unique: async () => {
               const first = rows[0] ?? null;
               if (first) record(first);
               return first;
            },
         };
         return q;
      },
   };

   return {
      ctx: { db, storage: { delete: async () => {} } } as any,
      tables,
      resetStats,
      stats: () => ({ readBytes, readDocs }),
   };
}

test('dual-read, side-table writes, deletion cleanup, and ~10x read reduction after batched migration', async () => {
   const { ctx, tables, resetStats, stats } = buildFixture(240);

   // 1. Before migration: legacy inline descriptions remain readable via dual-read.
   const beforeDetail = await (byIdentifier as any)._handler(ctx, { issueIdentifier: 'PON-1' });
   assert.ok(beforeDetail.description.includes('Especificación detallada'));

   // Measure Convex bytes read on issues:page & issues:search BEFORE backfill.
   resetStats();
   await (page as any)._handler(ctx, {});
   const pageBytesBefore = stats().readBytes;

   resetStats();
   await (search as any)._handler(ctx, { projectId: 'p1' });
   const searchBytesBefore = stats().readBytes;

   // 2. Run idempotent batched migration until complete.
   let remaining = 240;
   let batches = 0;
   while (remaining > 0) {
      const step = await (migrateDescriptionsBatch as any)._handler(ctx, { batchSize: 100 });
      remaining = step.remaining;
      batches++;
      assert.ok(batches <= 5);
   }
   assert.equal(tables.issueDescriptions.length, 240);
   assert.ok(tables.issues.every((row) => row.description === undefined));

   // Re-running migration is a safe no-op.
   const noop = await (migrateDescriptionsBatch as any)._handler(ctx, { batchSize: 100 });
   assert.deepEqual(noop, { migrated: 0, remaining: 0 });

   // 3. Detail read still returns the exact same description from issueDescriptions!
   const afterDetail = await (byIdentifier as any)._handler(ctx, { issueIdentifier: 'PON-1' });
   assert.equal(afterDetail.description, beforeDetail.description);

   // 4. Measure Convex bytes read AFTER backfill (~10x reduction!).
   resetStats();
   await (page as any)._handler(ctx, {});
   const pageBytesAfter = stats().readBytes;

   resetStats();
   await (search as any)._handler(ctx, { projectId: 'p1' });
   const searchBytesAfter = stats().readBytes;

   assert.ok(
      pageBytesBefore / pageBytesAfter > 8,
      `Expected >8x reduction in issues:page read bytes, got ${(pageBytesBefore / pageBytesAfter).toFixed(2)}x (${pageBytesBefore} -> ${pageBytesAfter})`
   );
   assert.ok(
      searchBytesBefore / searchBytesAfter > 8,
      `Expected >8x reduction in issues:search read bytes, got ${(searchBytesBefore / searchBytesAfter).toFixed(2)}x (${searchBytesBefore} -> ${searchBytesAfter})`
   );

   // 5. Creating, updating, clearing, and deleting issues maintain issueDescriptions without inline bloat.
   const created = await (create as any)._handler(ctx, {
      title: 'Nueva issue',
      description: 'Cuerpo inicial con ñ',
      status: 'backlog',
      priority: 'high',
      projectId: 'p1',
   });
   assert.equal(created.description, 'Cuerpo inicial con ñ');
   const storedIssue = tables.issues.find((row) => row._id === created.id);
   assert.equal(storedIssue?.description, undefined);

   const edited = await (update as any)._handler(ctx, {
      issueId: created.id,
      description: 'Cuerpo editado',
   });
   assert.equal(edited.description, 'Cuerpo editado');

   const cleared = await (update as any)._handler(ctx, {
      issueId: created.id,
      description: null,
   });
   assert.equal(cleared.description, null);
   assert.ok(!tables.issueDescriptions.some((row) => row.issueId === created.id));

   await (update as any)._handler(ctx, { issueId: created.id, description: 'Para borrar' });
   assert.ok(tables.issueDescriptions.some((row) => row.issueId === created.id));
   await (remove as any)._handler(ctx, { issueId: created.id });
   assert.ok(!tables.issueDescriptions.some((row) => row.issueId === created.id));
});
