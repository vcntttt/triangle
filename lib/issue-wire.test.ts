import assert from 'node:assert/strict';
import test from 'node:test';
import { page as issuesPage } from '../convex/issues';
import { detail as projectDetail } from '../convex/projects';
import { hydrateIssueList } from './issue-wire';

function buildWebFixture(count = 200) {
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
         attention: 'en-foco',
         iconType: 'lucide',
         iconValue: 'compass',
         createdAt: now,
         updatedAt: now,
      },
      {
         _id: 'p2',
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
   ];
   const projectAreas = [
      {
         _id: 'a1',
         projectId: 'p1',
         name: 'App móvil',
         color: '#22c55e',
         position: 0,
         createdAt: now,
         updatedAt: now,
      },
   ];
   const labels = [
      { _id: 'l1', name: 'mobile', color: '#38bdf8', createdAt: now },
      { _id: 'l2', name: 'perf', color: '#f97316', createdAt: now },
   ];
   const issues = Array.from({ length: count }, (_, i) => ({
      _id: `i_${i}`,
      identifier: i < count - 5 ? `PON-${i + 1}` : `TRI-${i + 1}`,
      projectIssueNumber: i + 1,
      projectId: i < count - 5 ? 'p1' : 'p2',
      areaId: i < count - 5 && i % 3 === 0 ? 'a1' : undefined,
      parentIssueId: i > 0 && i < count - 5 && i % 4 === 0 ? `i_${i - 1}` : undefined,
      title: `Issue #${i + 1}: flujo de prueba`,
      description: 'Descripción larga\n'.repeat(50),
      resolution: i % 2 === 0 ? 'Resuelto y verificado en producción con pruebas.' : undefined,
      resolvedAt: i % 2 === 0 ? now : undefined,
      status: i % 2 === 0 ? 'completed' : 'backlog',
      priority: 'high',
      environment: 'development',
      assigneeId: 'me',
      rank: String(i).padStart(5, '0'),
      labelIds: ['l1', 'l2'],
      createdAt: now - i * 1000,
      updatedAt: now - i * 1000,
   }));
   const issueRelations = [
      // Cross-project blocker: TRI issue blocks PON-1
      { _id: 'r_cross', blockerIssueId: `i_${count - 1}`, blockedIssueId: 'i_0', createdAt: now },
      // Intra-project blocker: PON-1 blocks PON-2
      { _id: 'r_local', blockerIssueId: 'i_0', blockedIssueId: 'i_1', createdAt: now },
   ];

   const tables: Record<string, Array<Record<string, any>>> = {
      projects,
      projectAreas,
      projectUpdates: [],
      projectStatuses: [],
      projectPriorities: [],
      projectAttentions: [],
      issueStatuses: [],
      labels,
      issues,
      issueRelations,
   };

   const db = {
      get: async (id: string) =>
         Object.values(tables)
            .flat()
            .find((row) => row._id === id) ?? null,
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
            order: () => q,
            collect: async () => rows,
            take: async (n: number) => rows.slice(0, n),
            unique: async () => rows[0] ?? null,
         };
         return q;
      },
   };

   return { ctx: { db } as any };
}

test('normalized issues:page and projects:detail hydrate identically with >3x smaller wire payloads', async () => {
   const { ctx } = buildWebFixture(200);

   const rawPage = await (issuesPage as any)._handler(ctx, {});
   const wireSize = JSON.stringify(rawPage).length;
   const hydrated = hydrateIssueList(rawPage);
   const denormalizedSize = JSON.stringify({
      issues: hydrated,
      statusOptions: rawPage.statusOptions,
      priorityOptions: rawPage.priorityOptions,
      databaseError: null,
      isConnected: true,
   }).length;

   assert.equal(hydrated.length, 200);
   assert.equal(hydrated[0]!.project?.slug, 'ponderapp');
   assert.equal(hydrated[0]!.labels.length, 2);
   assert.equal(hydrated[0]!.blockedBy[0]!.identifier, 'TRI-200');
   assert.equal(hydrated[0]!.blocks[0]!.identifier, 'PON-2');
   assert.equal(hydrated[3]!.subissues[0]!.identifier, 'PON-5');
   assert.equal(hydrated[4]!.parentIssue?.identifier, 'PON-4');
   assert.ok(
      denormalizedSize / wireSize > 3,
      `Expected >3x wire reduction on issues:page, got ${(denormalizedSize / wireSize).toFixed(2)}x (${wireSize} vs ${denormalizedSize})`
   );

   // Project tab surface (`/projects/$projectSlug?tab=issues`) must hydrate external blockers too.
   const rawProject = await (projectDetail as any)._handler(ctx, { projectSlug: 'ponderapp' });
   const projectWireSize = JSON.stringify(rawProject).length;
   const hydratedProjectIssues = hydrateIssueList(rawProject.issuesBundle);
   const projectDenormSize = JSON.stringify({
      ...rawProject,
      issuesBundle: undefined,
      issues: hydratedProjectIssues,
   }).length;

   assert.equal(hydratedProjectIssues.length, 195);
   assert.equal(hydratedProjectIssues[0]!.blockedBy[0]!.identifier, 'TRI-200');
   assert.equal(hydratedProjectIssues[0]!.blocks[0]!.identifier, 'PON-2');
   assert.ok(
      projectDenormSize / projectWireSize > 3,
      `Expected >3x wire reduction on projects:detail, got ${(projectDenormSize / projectWireSize).toFixed(2)}x`
   );
});
