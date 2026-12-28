import assert from 'node:assert/strict';
import test from 'node:test';
import { addBlocker, removeBlocker, search, setStatus } from '../convex/issues';
import { agentView, workspaceSnapshot } from '../convex/projects';
import {
   formatIssueListText,
   formatProjectViewText,
   formatWorkspaceText,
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

test('Task 1 & 4: agentView active-first keeps all Te toca, handles bad chars, and supports coherent incremental deltas', async () => {
   const { ctx, tables } = buildFixture(10); // 10x scale: 700+ backlog issues!
   const raw = await (agentView as any)._handler(ctx, { projectSlug: 'ponderapp' });
   assert.ok(raw);
   assert.equal(raw.mode, 'full');
   assert.equal(raw.issues.length, 4); // 3 active + 1 backlog issue with humanAction
   assert.equal(raw.omittedBacklog, 700);
   assert.equal(raw.omittedClosed, 200);

   const text = formatProjectViewText({
      mode: raw.mode,
      rev: raw.rev,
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
   assert.match(text, /700 backlog/);
   // Newlines inside titles/humanAction are collapsed to ↵ so no row breaks across lines.
   for (const line of text.split('\n')) {
      assert.ok(!line.includes('\r'));
   }

   // Task 4a: Re-read with no changes -> single-line unchanged delta
   const unchanged = await (agentView as any)._handler(ctx, {
      projectSlug: 'ponderapp',
      since: raw.rev,
   });
   assert.equal(unchanged.unchanged, true);
   const unchangedText = formatProjectViewText({
      mode: unchanged.mode,
      unchanged: unchanged.unchanged,
      rev: unchanged.rev,
      projectSlug: unchanged.projectSlug,
      counts: unchanged.counts,
   });
   assert.ok(
      unchangedText.length < 150,
      `Expected tiny unchanged delta, got ${unchangedText.length}`
   );

   // Task 4b: Completing the blocker by identifier touches the blocked issue so delta reports BOTH!
   await (setStatus as any)._handler(ctx, { issueId: 'PON-1', status: 'completed' });
   const delta = await (agentView as any)._handler(ctx, {
      projectSlug: 'ponderapp',
      since: raw.rev,
   });
   assert.equal(delta.unchanged, false);
   const changedIdents = delta.updated.map((issue: any) => issue.identifier);
   assert.ok(changedIdents.includes('PON-1'));
   assert.ok(changedIdents.includes('PON-2'));
   assert.deepEqual(delta.updated.find((issue: any) => issue.identifier === 'PON-2').blockedBy, []);

   // Blocker mutations accept identifiers and touch blockedIssue.updatedAt.
   const revBeforeBlock = delta.rev;
   await (addBlocker as any)._handler(ctx, { blockedIssueId: 'PON-2', blockerIssueId: 'PON-5' });
   const afterBlock = await (agentView as any)._handler(ctx, {
      projectSlug: 'ponderapp',
      since: revBeforeBlock,
   });
   assert.ok(afterBlock.updated.some((issue: any) => issue.identifier === 'PON-2'));
   await (removeBlocker as any)._handler(ctx, { blockedIssueId: 'PON-2', blockerIssueId: 'PON-5' });
   assert.equal(tables.issueRelations.length, 1);
});

test('Task 2 & 3: search by project slug, query, and readyOnly + external consumer compatibility', async () => {
   const { ctx } = buildFixture(2);

   // Task 2: Find issue by text query without dumping 140+ backlog issues
   const found = await (search as any)._handler(ctx, {
      project: 'ponderapp',
      query: 'notificaciones iOS',
   });
   assert.equal(found.length, 1);
   assert.equal(found[0].identifier, 'PON-1');
   // today.ts contract: identifier, title, updatedAt are always present.
   assert.equal(typeof found[0].title, 'string');
   assert.equal(typeof found[0].updatedAt, 'string');

   // Task 3: Pick ready work (excludes blocked PON-2, humanAction PON-3/PON-4, and completed)
   const ready = await (search as any)._handler(ctx, {
      project: 'PON',
      readyOnly: true,
      limit: 5,
   });
   assert.equal(ready.length, 5);
   assert.equal(ready[0].identifier, 'PON-1'); // urgent comes first!
   assert.ok(!ready.some((row: any) => row.identifier === 'PON-2')); // blocked!
   assert.ok(!ready.some((row: any) => row.identifier === 'PON-3')); // humanAction!
   assert.ok(!ready.some((row: any) => row.status === 'completed'));

   // morning-brief.py contract: JSON parseable with required keys
   const sparseJson = JSON.parse(JSON.stringify(toSparseIssueJson(ready)));
   assert.equal(sparseJson[0].identifier, 'PON-1');
   assert.equal(sparseJson[0].status, 'in-progress');
   assert.equal(sparseJson[0].priority, 'urgent');
   assert.ok(!('id' in sparseJson[0]));

   // Text mode works cleanly for agent scans
   const textList = formatIssueListText(ready, false);
   assert.match(textList, /PON-1/);

   // Single-query workspace snapshot + compact list_projects JSON (morning-brief.py compatible)
   const ws = await (workspaceSnapshot as any)._handler(ctx, {});
   const hydratedProjects = ws.projects.map((project: any) =>
      withHealth(project, ws.projectAttentions)
   );
   const wsText = formatWorkspaceText({ ...ws, projects: hydratedProjects });
   assert.match(wsText, /ponderapp \(PON, PonderApp\)/);
   const listProjectsJson = toCompactListProjectsJson(hydratedProjects);
   const ponderapp = listProjectsJson.projects.find((project) => project.id === 'p1');
   assert.ok(ponderapp);
   assert.equal(ponderapp.attention, 'en-foco');
   assert.ok(ponderapp.latestUpdate);
});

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
