import assert from 'node:assert/strict';
import test from 'node:test';
import { list as listDocuments } from '../convex/documents';
import { executionPath, globalSearch, page as issuesPage } from '../convex/issues';
import { bySlug, detail, options as listProjects, updatesPage } from '../convex/projects';
import { createExecutionPath } from '../mcp/execution-path';

function docBytes(doc: unknown): number {
   return Buffer.byteLength(JSON.stringify(doc), 'utf8');
}

function buildInstrumentedDb(scale = 10) {
   const now = Date.UTC(2026, 11, 28, 18, 0, 0);
   const projects = [
      {
         _id: 'p_pon',
         name: 'PonderApp',
         slug: 'ponderapp',
         key: 'PON',
         subtitle: 'Biblioteca personal',
         description: '## Alcance\n\nQué cubre el proyecto.',
         status: 'in-progress',
         priority: 'urgent',
         health: 'on-track',
         attention: 'en-foco',
         iconType: 'lucide',
         iconValue: 'compass',
         createdAt: now,
         updatedAt: now,
      },
      {
         _id: 'p_tri',
         name: 'Triangle',
         slug: 'triangle',
         key: 'TRI',
         status: 'in-progress',
         priority: 'high',
         health: 'on-track',
         attention: 'en-foco',
         iconType: 'lucide',
         iconValue: 'triangle',
         createdAt: now,
         updatedAt: now,
      },
      {
         _id: 'p_hom',
         name: 'Homelab',
         slug: 'homelab',
         key: 'HOM',
         status: 'in-progress',
         priority: 'medium',
         health: 'on-track',
         attention: 'a-su-ritmo',
         iconType: 'lucide',
         iconValue: 'server',
         createdAt: now,
         updatedAt: now,
      },
      {
         _id: 'p_inf',
         name: 'INF UCT',
         slug: 'inf-uct',
         key: 'INF',
         status: 'in-progress',
         priority: 'high',
         health: 'at-risk',
         attention: 'en-foco',
         iconType: 'lucide',
         iconValue: 'school',
         createdAt: now,
         updatedAt: now,
      },
   ];
   const projectAreas = [
      {
         _id: 'a1',
         projectId: 'p_pon',
         name: 'App móvil',
         color: '#22c55e',
         position: 0,
         createdAt: now,
         updatedAt: now,
      },
   ];
   const labels = Array.from({ length: 17 }, (_, i) => ({
      _id: `l_${i}`,
      name: `label-${i}`,
      color: '#94a3b8',
      createdAt: now,
   }));
   const projectUpdates = Array.from({ length: 14 }, (_, i) => ({
      _id: `u_${i}`,
      projectId: projects[i % projects.length]!._id,
      health: 'on-track',
      attention: 'en-foco',
      body: `Update #${i}`,
      areaMentions: [],
      createdAt: now - i * 86400e3,
      updatedAt: now - i * 86400e3,
   }));

   const issues: Array<Record<string, any>> = [];
   const issueRelations: Array<Record<string, any>> = [];
   const hugeDesc = 'Descripción larga con tildes y saltos de línea.\n'.repeat(65); // ~3.2 KB

   let idx = 0;
   const addIssue = (
      projectId: string,
      key: string,
      num: number,
      status: string,
      extra: Record<string, unknown> = {}
   ) => {
      idx++;
      const id = `i_${idx}`;
      issues.push({
         _id: id,
         identifier: `${key}-${num}`,
         projectIssueNumber: num,
         projectId,
         areaId: projectId === 'p_pon' && num % 10 === 0 ? 'a1' : undefined,
         title: `Tarea ${key}-${num}: flujo de trabajo`,
         description: hugeDesc,
         status,
         priority: 'medium',
         environment: 'development',
         assigneeId: 'me',
         rank: String(idx).padStart(6, '0'),
         labelIds: [labels[idx % 17]!._id],
         createdAt: now - (5000 - idx) * 1000,
         updatedAt: now - (5000 - idx) * 1000,
         ...extra,
      });
      return id;
   };

   let pon = 0;
   const ponIds: string[] = [];
   for (let s = 0; s < scale; s++) {
      for (let i = 0; i < 73; i++) ponIds.push(addIssue('p_pon', 'PON', ++pon, 'backlog'));
      for (let i = 0; i < 5; i++) ponIds.push(addIssue('p_pon', 'PON', ++pon, 'in-progress'));
      for (let i = 0; i < 1; i++) ponIds.push(addIssue('p_pon', 'PON', ++pon, 'to-do'));
      for (let i = 0; i < 10; i++) ponIds.push(addIssue('p_pon', 'PON', ++pon, 'technical-review'));
      for (let i = 0; i < 93; i++) ponIds.push(addIssue('p_pon', 'PON', ++pon, 'completed'));
   }
   for (let i = 0; i < 58 * scale; i++) {
      addIssue('p_tri', 'TRI', i + 1, i % 2 === 0 ? 'backlog' : 'completed');
   }

   // Create explicit 3-node chain ending at PON-9999 + 1400 background relations.
   const leafId = addIssue('p_pon', 'PON', 9997, 'to-do', { title: 'Paso base del flujo' });
   const midId = addIssue('p_pon', 'PON', 9998, 'to-do', { title: 'Paso intermedio' });
   const objId = addIssue('p_pon', 'PON', 9999, 'to-do', {
      title: 'Objetivo final con búsqueda única',
      description: 'Descripción del objetivo PON-9999',
      humanAction: 'Validar en dispositivo antes de publicar',
      updatedAt: now + 5000,
   });
   const issueComments = [
      {
         _id: 'c_1',
         issueId: objId,
         body: 'Hallazgo clave en el último comentario.',
         kind: 'comment',
         authorId: 'claude',
         createdAt: now - 1000,
         updatedAt: now - 1000,
      },
   ];
   const issueArtifacts = [
      {
         _id: 'art_1',
         issueId: objId,
         title: 'Prototipo v2',
         url: 'https://example.com/proto',
         kind: 'prototype',
         description: 'Comparativa',
         createdAt: now - 500,
         updatedAt: now - 500,
      },
   ];
   issueRelations.push(
      { _id: 'rel_leaf', blockerIssueId: leafId, blockedIssueId: midId, createdAt: now },
      { _id: 'rel_mid', blockerIssueId: midId, blockedIssueId: objId, createdAt: now }
   );
   for (let r = 0; r < 140 * scale; r++) {
      const a = ponIds[(r * 5) % ponIds.length]!;
      const b = ponIds[(r * 5 + 1) % ponIds.length]!;
      if (a !== b)
         issueRelations.push({
            _id: `rel_${r}`,
            blockerIssueId: a,
            blockedIssueId: b,
            createdAt: now,
         });
   }

   const documents = Array.from({ length: 252 }, (_, i) => ({
      _id: `doc_${i}`,
      title: `Doc ${i}`,
      source: i < 2 ? 'triangle' : 'repository',
      projectId: projects[i % projects.length]!._id,
      repositoryFile:
         i < 2 ? undefined : { path: `docs/f-${i}.md`, sha: 'a', url: `https://example.com/${i}` },
      createdAt: now - i * 1000,
      updatedAt: now - i * 1000,
   }));

   const tables: Record<string, Array<Record<string, any>>> = {
      projects,
      projectAreas,
      projectUpdates,
      projectStatuses: [],
      projectPriorities: [],
      projectAttentions: [],
      issueStatuses: [],
      labels,
      issues,
      issueRelations,
      issueComments,
      issueArtifacts,
      documentIssues: [],
      documents,
   };
   const byId = new Map<string, { table: string; doc: Record<string, any> }>();
   for (const [table, rows] of Object.entries(tables)) {
      for (const doc of rows) byId.set(doc._id, { table, doc });
   }

   function createCtx() {
      let docs = 0;
      let bytes = 0;
      const byTable: Record<string, number> = {};
      const record = (table: string, doc: unknown) => {
         docs++;
         bytes += docBytes(doc);
         byTable[table] = (byTable[table] ?? 0) + 1;
      };
      const db = {
         normalizeId: (table: string, id: string) => (byId.get(id)?.table === table ? id : null),
         get: async (id: string) => {
            const hit = byId.get(id);
            if (!hit) return null;
            record(hit.table, hit.doc);
            return hit.doc;
         },
         query(table: string) {
            let rows = [...(tables[table] ?? [])];
            const q: any = {
               withIndex(_name: string, range?: (builder: any) => any) {
                  if (range) {
                     const builder: any = {
                        eq(field: string, value: unknown) {
                           rows = rows.filter((row) => row[field] === value);
                           return builder;
                        },
                        lte(field: string, value: number) {
                           rows = rows.filter((row) => row[field] <= value);
                           return builder;
                        },
                     };
                     range(builder);
                  }
                  return q;
               },
               order(dir: string) {
                  if (dir === 'desc') rows = rows.toReversed();
                  return q;
               },
               async collect() {
                  for (const row of rows) record(table, row);
                  return rows;
               },
               async take(count: number) {
                  const slice = rows.slice(0, count);
                  for (const row of slice) record(table, row);
                  return slice;
               },
               async first() {
                  return (await q.take(1))[0] ?? null;
               },
               async unique() {
                  const first = rows[0] ?? null;
                  if (first) record(table, first);
                  return first;
               },
            };
            return q;
         },
      };
      return { ctx: { db } as any, stats: () => ({ docs, bytes, byTable }) };
   }

   return { createCtx, now };
}

test('executionPath traverses only the prerequisite graph (<25 docs at 10x scale) with identical output', async () => {
   const { createCtx } = buildInstrumentedDb(10);

   const indexedRun = createCtx();
   const indexedPath = await (executionPath as any)._handler(indexedRun.ctx, {
      objectiveIdentifiers: ['PON-9999'],
   });
   const indexedStats = indexedRun.stats();

   // Compare against legacy full-table scan via issues:page + createExecutionPath
   const legacyRun = createCtx();
   const board = await (issuesPage as any)._handler(legacyRun.ctx, {});
   const legacyPath = createExecutionPath(
      board.issues.map((issue: any) => ({
         ...issue,
         description: issue.identifier === 'PON-9999' ? 'Descripción del objetivo PON-9999' : null,
      })),
      board.statusOptions,
      ['PON-9999']
   );
   const legacyStats = legacyRun.stats();

   assert.deepEqual(indexedPath.recommendedStages, legacyPath.recommendedStages);
   assert.deepEqual(indexedPath.readyNow, legacyPath.readyNow);
   assert.equal(indexedPath.summary, legacyPath.summary);
   assert.equal(indexedPath.issues.length, 3);
   const objContext = indexedPath.issues.find((i: any) => i.identifier === 'PON-9999');
   assert.equal(objContext?.description, 'Descripción del objetivo PON-9999');
   assert.equal(objContext?.humanAction, 'Validar en dispositivo antes de publicar');
   assert.equal(objContext?.comments?.length, 1);
   assert.equal(objContext?.artifacts?.length, 1);
   // Ready prerequisites also carry their description so agents can start work in 1 call.
   const readyContext = indexedPath.issues.find((i: any) => i.identifier === 'PON-9997');
   assert.ok(readyContext?.description, 'Ready prerequisite PON-9997 should include description');

   // 10x scale: indexed reads <25 docs vs >3800 docs (>150x reduction in docs, >200x in bytes)
   assert.ok(indexedStats.docs < 25, `Expected <25 docs read, got ${indexedStats.docs}`);
   assert.ok(
      legacyStats.bytes / indexedStats.bytes > 200,
      `Expected >200x byte reduction, got ${(legacyStats.bytes / indexedStats.bytes).toFixed(1)}x`
   );
});

test('globalSearch preserves partial identifier and mid-word substring matches', async () => {
   const { createCtx } = buildInstrumentedDb(1);

   const partialId = await (globalSearch as any)._handler(createCtx().ctx, { query: 'PON-999' });
   assert.ok(
      partialId.issues.some((issue: any) => issue.identifier === 'PON-9999'),
      'Partial identifier "PON-999" must match PON-9999'
   );
   assert.ok(
      partialId.issues.some((issue: any) => issue.identifier === 'PON-9998'),
      'Partial identifier "PON-999" must match PON-9998'
   );

   const numericOnly = await (globalSearch as any)._handler(createCtx().ctx, { query: '9999' });
   assert.ok(
      numericOnly.issues.some((issue: any) => issue.identifier === 'PON-9999'),
      'Numeric substring "9999" must match PON-9999'
   );

   const midWord = await (globalSearch as any)._handler(createCtx().ctx, { query: 'squeda' });
   assert.ok(
      midWord.issues.some((issue: any) => issue.identifier === 'PON-9999'),
      'Mid-word substring "squeda" must match "búsqueda única"'
   );
});

test('documents:list and projects:updatesPage eliminate N+1 project reads', async () => {
   const { createCtx } = buildInstrumentedDb(1);

   const docRun = createCtx();
   const docs = await (listDocuments as any)._handler(docRun.ctx, {});
   assert.equal(docs.length, 252);
   // 4 unique projects instead of 252 N+1 project reads!
   assert.equal(docRun.stats().byTable.projects, 4);

   const updRun = createCtx();
   const updates = await (updatesPage as any)._handler(updRun.ctx, {});
   assert.equal(updates.updates.length, 14);
   assert.equal(updRun.stats().byTable.projects, 4);
});

test('projects keep their subtitle everywhere and their description in the detail', async () => {
   const { createCtx } = buildInstrumentedDb(1);
   const args = { projectSlug: 'ponderapp' };

   for (const query of [bySlug, detail]) {
      const { project } = await (query as any)._handler(createCtx().ctx, args);
      assert.equal(project.subtitle, 'Biblioteca personal');
      assert.match(project.description, /^## Alcance/);
   }

   const listed = (await (listProjects as any)._handler(createCtx().ctx, {})).find(
      (project: any) => project.slug === 'ponderapp'
   );
   assert.equal(listed.subtitle, 'Biblioteca personal');
   assert.equal(listed.description, null);
});
