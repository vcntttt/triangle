import assert from 'node:assert/strict';
import test from 'node:test';
import { addBlocker, create, removeBlocker, search, setStatus, update } from '../convex/issues';
import { agentView, createUpdate, workspaceSnapshot } from '../convex/projects';
import {
   buildIssueListContent,
   formatDocumentListText,
   formatExecutionPathText,
   formatIssueListText,
   formatOneLineIssueConfirmation,
   formatProjectViewText,
   formatWorkspaceText,
   shouldDefaultExcludeClosed,
   toCompactListProjectsJson,
   toSparseIssueJson,
} from './compact-format';
import { getEffectiveProjectHealth } from '../lib/project-health';

function buildFixture(scale = 1) {
   const now = Date.UTC(2026, 11, 28, 18, 0, 0);
   const projects = [
      {
         _id: 'p1',
         name: 'PonderApp',
         slug: 'ponderapp',
         key: 'PON',
         status: 'in-progress',
         priority: 'urgent',
         health: 'on-track',
         healthSetAt: now - 86400e3,
         attention: 'en-foco',
         iconType: 'lucide',
         iconValue: 'compass',
         createdAt: now - 30 * 86400e3,
         updatedAt: now - 3600e3,
      },
      {
         _id: 'p2',
         name: 'Triangle',
         slug: 'triangle',
         key: 'TRI',
         status: 'in-progress',
         priority: 'high',
         health: 'on-track',
         healthSetAt: now - 86400e3,
         attention: 'en-foco',
         iconType: 'lucide',
         iconValue: 'triangle',
         createdAt: now - 30 * 86400e3,
         updatedAt: now - 7200e3,
      },
   ];
   const projectAreas = [
      {
         _id: 'a1',
         projectId: 'p1',
         name: 'App móvil',
         color: '#22c55e',
         position: 0,
         createdAt: now - 86400e3,
         updatedAt: now - 86400e3,
      },
   ];
   const projectUpdates = [
      {
         _id: 'u1',
         projectId: 'p1',
         health: 'on-track',
         attention: 'en-foco',
         body: '28/12: Versión 3.2 lista para probar.\nFalta confirmar pagos y notificación con Vicente.',
         areaMentions: [],
         createdAt: now - 3600e3,
         updatedAt: now - 3600e3,
      },
   ];
   const labels = [{ _id: 'l1', name: 'mobile', color: '#38bdf8', createdAt: now - 86400e3 }];

   const issues: Array<Record<string, any>> = [];
   const issueRelations: Array<Record<string, any>> = [];

   let n = 0;
   const pushIssue = (
      projectId: string,
      key: string,
      status: string,
      extra: Record<string, unknown> = {}
   ) => {
      n++;
      const id = `i_${n}`;
      issues.push({
         _id: id,
         identifier: `${key}-${n}`,
         projectIssueNumber: n,
         projectId,
         title: `Tarea ${key}-${n}: ajuste de cálculo\tcon | separadores\ny tildes (año, diseño)`,
         description: 'Descripción extensa\n'.repeat(200),
         status,
         priority: n % 3 === 0 ? 'high' : 'medium',
         environment: 'development',
         assigneeId: 'me',
         rank: String(n).padStart(5, '0'),
         labelIds: ['l1'],
         createdAt: now - (5000 - n) * 1000,
         updatedAt: now - (5000 - n) * 1000,
         ...extra,
      });
      return id;
   };

   const blockerId = pushIssue('p1', 'PON', 'in-progress', {
      title: 'Arreglar notificaciones iOS con tildes | y tab\tfinal',
      priority: 'urgent',
   });
   const blockedId = pushIssue('p1', 'PON', 'to-do', {
      title: 'Publicar versión 3.2 en App Store',
      priority: 'high',
   });
   pushIssue('p1', 'PON', 'technical-review', {
      title: 'Validar pagos web Pro',
      priority: 'high',
      humanAction: 'Define boletas y entrega credenciales\tde Mercado Pago\nen producción',
   });
   // Human action on a backlog issue must NEVER be hidden by active-first filtering.
   pushIssue('p1', 'PON', 'backlog', {
      title: 'Decidir alcance de plan anual',
      humanAction: 'Elegir precio anual en CLP',
   });

   for (let i = 0; i < 70 * scale; i++) {
      pushIssue('p1', 'PON', 'backlog');
   }
   for (let i = 0; i < 20 * scale; i++) {
      pushIssue('p1', 'PON', 'completed');
   }
   pushIssue('p2', 'TRI', 'in-progress', { title: 'Optimizar MCP de Triangle' });

   issueRelations.push({
      _id: 'r1',
      blockerIssueId: blockerId,
      blockedIssueId: blockedId,
      createdAt: now - 3600e3,
   });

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
      issueActivity: [],
      issueAutomations: [],
   };

   const db = {
      normalizeId: (table: string, id: string) =>
         tables[table]?.some((row) => row._id === id) ? id : null,
      get: async (id: string) =>
         Object.values(tables)
            .flat()
            .find((row) => row._id === id) ?? null,
      patch: async (id: string, patch: Record<string, unknown>) => {
         const row = await db.get(id);
         if (row) Object.assign(row, patch);
      },
      insert: async (table: string, doc: Record<string, unknown>) => {
         const rows = (tables[table] ??= []);
         const _id = `${table}_${rows.length + 1}`;
         rows.push({ ...doc, _id });
         return _id;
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
            order: (dir: string) => {
               if (dir === 'desc') rows = rows.toReversed();
               return q;
            },
            collect: async () => rows,
            take: async (count: number) => rows.slice(0, count),
            unique: async () => rows[0] ?? null,
            first: async () => rows[0] ?? null,
         };
         return q;
      },
   };

   return { ctx: { db } as any, tables, blockerId, blockedId };
}

test('agentView active-first keeps all Te toca, reports omitted counts + flags, and leaves dependent updatedAt untouched', async () => {
   const { ctx, tables, blockedId } = buildFixture(10); // 10x scale: 700+ backlog issues
   const raw = await (agentView as any)._handler(ctx, { projectSlug: 'ponderapp' });
   assert.ok(raw);
   assert.equal(raw.issues.length, 4); // 3 active + 1 backlog issue with humanAction
   assert.equal(raw.omittedBacklog, 700);
   assert.equal(raw.omittedClosed, 200);

   const text = formatProjectViewText({
      projectSlug: raw.projectSlug,
      project: withHealth(raw.project, raw.attentionOptions),
      areas: raw.areas,
      counts: raw.counts,
      issues: raw.issues,
      omittedBacklog: raw.omittedBacklog,
      omittedClosed: raw.omittedClosed,
   });
   // Even with 700 backlog issues, Task 1 stays under 1.5 KB and preserves both humanActions & Spanish accents.
   assert.ok(text.length < 1500, `Expected <1500 chars at 10x scale, got ${text.length}`);
   assert.match(text, /## Te toca \(2\)/);
   assert.match(text, /Mercado Pago/);
   assert.match(text, /Elegir precio anual en CLP/);
   assert.match(
      text,
      /omitidas: 700 backlog \(includeBacklog:true\), 200 cerradas \(includeClosed:true\)/
   );
   for (const line of text.split('\n')) {
      assert.ok(!line.includes('\r'));
   }

   // Completing a blocker by identifier must NOT alter the blocked dependent's updatedAt.
   const blockedBefore = tables.issues.find((issue) => issue._id === blockedId)!.updatedAt;
   const updated = await (setStatus as any)._handler(ctx, {
      issueId: 'PON-1',
      status: 'completed',
   });
   assert.equal(updated.status, 'completed');
   assert.equal(
      tables.issues.find((issue) => issue._id === blockedId)!.updatedAt,
      blockedBefore,
      'Completing a blocker must not mutate dependent updatedAt'
   );

   // Unknown status errors list valid statuses directly (avoiding a workspace lookup).
   await assert.rejects(
      () => (setStatus as any)._handler(ctx, { issueId: 'PON-2', status: 'not-a-status' }),
      /Valid statuses: .*in-progress/
   );

   // Blocker mutations accept human-readable identifiers directly and never mutate blocked.updatedAt.
   const blockedBeforeBlockerOps = tables.issues.find(
      (issue) => issue._id === blockedId
   )!.updatedAt;
   await (addBlocker as any)._handler(ctx, { blockedIssueId: 'PON-2', blockerIssueId: 'PON-5' });
   assert.equal(tables.issueRelations.length, 2);
   assert.equal(
      tables.issues.find((issue) => issue._id === blockedId)!.updatedAt,
      blockedBeforeBlockerOps,
      'addBlocker must not mutate blocked issue updatedAt'
   );
   await (removeBlocker as any)._handler(ctx, { blockedIssueId: 'PON-2', blockerIssueId: 'PON-5' });
   assert.equal(tables.issueRelations.length, 1);
   assert.equal(
      tables.issues.find((issue) => issue._id === blockedId)!.updatedAt,
      blockedBeforeBlockerOps,
      'removeBlocker must not mutate blocked issue updatedAt'
   );

   // Writes resolve project slugs, parent identifiers, and area names directly (no ID lookup needed).
   const created = await (create as any)._handler(ctx, {
      title: 'Subtarea creada sin buscar IDs',
      status: 'to-do',
      priority: 'high',
      projectId: 'ponderapp',
      areaId: 'App móvil',
      parentIssueId: 'PON-2',
   });
   assert.equal(created.project?.slug, 'ponderapp');
   assert.equal(created.area?.name, 'App móvil');
   assert.equal(created.parentIssue?.identifier, 'PON-2');

   const update = await (createUpdate as any)._handler(ctx, {
      projectId: 'PON',
      health: 'on-track',
      body: 'Avance sin buscar ID interno.',
   });
   assert.equal(update.projectId, 'p1');
});

test('execution path text carries full objective context and writes confirm in one line', () => {
   const pathText = formatExecutionPathText({
      objectives: [{ identifier: 'PON-167', title: 'Validar pagos', status: 'in-progress' }],
      summary:
         '2 issues conducen al objetivo: 0 completados y 2 pendientes. 1 se pueden ejecutar ahora.',
      readyNow: [{ identifier: 'PON-160', title: 'Configurar webhook', priority: 'high' }],
      recommendedStages: [['PON-160'], ['PON-167']],
      issues: [
         {
            identifier: 'PON-167',
            title: 'Validar pagos',
            description: 'Descripción completa del objetivo.',
            status: 'in-progress',
            priority: 'high',
            humanAction: 'Probar cobro en producción',
            resolution: null,
            state: 'blocked',
            objective: true,
            reason: 'Esperando a PON-160.',
            project: { slug: 'ponderapp' },
            area: { name: 'Pagos' },
            labels: [{ name: 'billing' }],
            parentIssue: null,
            subissues: [],
            pendingBlockers: [{ identifier: 'PON-160', status: 'to-do' }],
            unlocks: [],
            comments: [
               {
                  authorId: 'claude',
                  kind: 'comment',
                  body: 'Webhook probado en staging.',
                  createdAt: '2026-12-28T18:00:00.000Z',
               },
            ],
            artifacts: [
               {
                  kind: 'research',
                  title: 'PR #42',
                  url: 'https://github.com/example/pr/42',
                  description: 'Cambio de webhook',
               },
            ],
            documents: [{ id: 'doc1', title: 'Plan de pagos', path: 'docs/pagos.md' }],
         },
      ],
      diagnostics: null,
   });
   assert.match(pathText, /TE TOCA: Probar cobro en producción/);
   assert.match(pathText, /### Comments \(1\)/);
   assert.match(pathText, /Webhook probado en staging/);
   assert.match(pathText, /### Artifacts \(1\)/);
   assert.match(pathText, /### Documents \(1\)/);
   assert.match(pathText, /Plan de pagos \(docs\/pagos\.md\)/);

   const oneLine = formatOneLineIssueConfirmation({
      identifier: 'PON-167',
      title: 'Validar pagos\tcon salto\nde línea',
      status: 'technical-review',
      humanAction: 'Confirmar cobro',
   });
   assert.equal(
      oneLine,
      'PON-167: technical-review — Validar pagos con salto ↵ de línea. Te toca: Confirmar cobro'
   );

   const docs = Array.from({ length: 250 }, (_, index) => ({
      id: `doc_${index}`,
      title: `Documento ${index}`,
      source: (index % 2 === 0 ? 'repository' : 'triangle') as 'repository' | 'triangle',
      path: index % 2 === 0 ? `docs/file-${index}.md` : null,
      project: { slug: index % 3 === 0 ? 'ponderapp' : 'homelab', name: 'Project' },
      updatedAt: Date.UTC(2026, 11, 28),
   }));
   const docText = formatDocumentListText(docs);
   assert.match(docText, /## ponderapp/);
   assert.match(docText, /## homelab/);
   assert.ok(docText.length < 18000, `Expected compact 250-doc list, got ${docText.length}`);
});

test('search by project slug, query, and readyOnly + external consumer compatibility', async () => {
   const { ctx } = buildFixture(2);

   const found = await (search as any)._handler(ctx, {
      projectId: 'ponderapp',
      query: 'notificaciones iOS',
   });
   assert.equal(found.length, 1);
   assert.equal(found[0].identifier, 'PON-1');
   // today.ts contract: identifier, title, updatedAt are always present.
   assert.equal(typeof found[0].title, 'string');
   assert.equal(typeof found[0].updatedAt, 'string');

   // Text search (`query`) includes closed issues by default so duplicate checks never miss them.
   assert.equal(shouldDefaultExcludeClosed({ query: 'Tarea PON-150' }), false);
   assert.equal(shouldDefaultExcludeClosed({ statuses: ['completed'] }), false);
   assert.equal(shouldDefaultExcludeClosed({}), true);
   const closedMatch = await (search as any)._handler(ctx, {
      projectId: 'ponderapp',
      query: 'PON-150',
      excludeClosed: shouldDefaultExcludeClosed({ query: 'PON-150' }),
   });
   assert.equal(closedMatch.length, 1);
   assert.equal(closedMatch[0].status, 'completed');

   // Unfiltered list keeps content[0] as a pure JSON array and surfaces omitted closed count in content[1].
   const jsonBlocks = buildIssueListContent(found, {
      format: 'json',
      includeProject: false,
      omittedClosed: 40,
   });
   assert.equal(jsonBlocks.length, 2);
   assert.equal(JSON.parse(jsonBlocks[0]!.text)[0].identifier, 'PON-1');
   assert.match(jsonBlocks[1]!.text, /omitidas: 40 cerradas \(excludeClosed:false\)/);
   const textBlocks = buildIssueListContent(found, {
      format: 'text',
      includeProject: false,
      omittedClosed: 40,
   });
   assert.match(textBlocks[0]!.text, /omitidas: 40 cerradas \(excludeClosed:false\)/);

   const ready = await (search as any)._handler(ctx, {
      project: 'PON',
      readyOnly: true,
      limit: 5,
   });
   assert.equal(ready.length, 5);
   assert.equal(ready[0].identifier, 'PON-1');
   assert.ok(!ready.some((row: any) => row.identifier === 'PON-2'));
   assert.ok(!ready.some((row: any) => row.identifier === 'PON-3'));
   assert.ok(!ready.some((row: any) => row.status === 'completed'));

   // morning-brief.py contract: JSON parseable with required keys.
   const sparseJson = JSON.parse(JSON.stringify(toSparseIssueJson(ready)));
   assert.equal(sparseJson[0].identifier, 'PON-1');
   assert.equal(sparseJson[0].status, 'in-progress');
   assert.equal(sparseJson[0].priority, 'urgent');
   assert.ok(!('id' in sparseJson[0]));

   const textList = formatIssueListText(ready, false);
   assert.match(textList, /PON-1/);

   const ws = await (workspaceSnapshot as any)._handler(ctx, {});
   const hydratedProjects = ws.projects.map((project: any) =>
      withHealth(project, ws.projectAttentions)
   );
   const wsText = formatWorkspaceText({ ...ws, projects: hydratedProjects });
   assert.match(wsText, /ponderapp \(PON, PonderApp\)/);
   assert.match(wsText, /labels: mobile/);
   assert.match(wsText, /areas:App móvil/);
   // Editing labels, areas, and updates needs their IDs, and no other read returns them.
   assert.deepEqual(ws.labels, [{ id: 'l1', name: 'mobile' }]);
   assert.deepEqual(ponder(ws).areas, [{ id: 'a1', name: 'App móvil' }]);
   assert.equal(ponder(ws).latestUpdate.id, 'u1');

   const byName = await (search as any)._handler(ctx, { labelIds: ['Mobile'] });
   assert.deepEqual(byName, await (search as any)._handler(ctx, { labelIds: ['l1'] }));
   assert.ok(byName.length > 0);
   await assert.rejects(
      () => (search as any)._handler(ctx, { labelIds: ['mobil'] }),
      /Label not found: mobil/
   );
   const listProjectsJson = toCompactListProjectsJson(hydratedProjects);
   const ponderapp = listProjectsJson.projects.find((project) => project.id === 'p1');
   assert.ok(ponderapp);
   assert.equal(ponderapp.attention, 'en-foco');
   assert.ok(ponderapp.latestUpdate);
});

const ponder = (ws: any) => ws.projects.find((project: any) => project.id === 'p1');

function withHealth(
   project: any,
   attentions: Array<{ id: string; updateCadenceDays?: number | null }>
) {
   const effective = getEffectiveProjectHealth({
      declared: project.health,
      assessedAt: project.healthSetAt ?? project.latestUpdate?.createdAt ?? null,
      cadenceDays: attentions.find((option) => option.id === project.attention)?.updateCadenceDays,
   });
   return {
      ...project,
      health: effective.health,
      declaredHealth: effective.declared,
      daysSinceHealthAssessment: effective.daysSinceAssessment,
      healthIsStale: effective.isStale,
   };
}

test('unknown project or area references fail instead of clearing the issue', async () => {
   const { ctx, tables, blockedId } = buildFixture();
   const before = structuredClone(tables.issues!.find((issue) => issue._id === blockedId)!);
   const save = (input: Record<string, unknown>) =>
      (update as any)._handler(ctx, { issueId: 'PON-2', ...input });

   await assert.rejects(() => save({ projectId: 'ponderap' }), /Project not found: ponderap/);
   await assert.rejects(() => save({ projectName: 'Ponderap' }), /Project not found: Ponderap/);
   await assert.rejects(() => save({ areaId: 'Área inexistente' }), /Area not found/);
   await assert.rejects(
      () =>
         (create as any)._handler(ctx, {
            title: 'Con proyecto mal escrito',
            status: 'to-do',
            priority: 'medium',
            projectId: 'ponderap',
         }),
      /Project not found: ponderap/
   );
   assert.deepEqual(
      tables.issues!.find((issue) => issue._id === blockedId),
      before
   );
});
