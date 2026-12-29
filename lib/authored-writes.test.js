import assert from 'node:assert/strict';
import test from 'node:test';
import { addToDocument, setResolved } from '../convex/comments';
import {
   chart as getChart,
   create as createDocument,
   get as getDocument,
   list as listDocuments,
   update as updateDocument,
} from '../convex/documents';
import { addComment, update as updateIssue } from '../convex/issues';
import { get as getVersion, list as listVersions } from '../convex/textVersions';
import { memoryDb } from './memory-db';

const claude = { agent: 'claude', model: 'claude-opus-5-6', effort: 'high', verified: true };
const codex = { agent: 'codex', model: 'gpt-6', effort: 'medium' };

function fixture() {
   const tables = {
      documents: ['d1', 'd2'].map((_id) => ({
         _id,
         title: 'Plan',
         source: 'triangle',
         createdAt: 1,
         updatedAt: 1,
      })),
      documentContents: [{ _id: 'c1', documentId: 'd1', body: 'uno' }],
      documentComments: [],
      issues: [
         {
            _id: 'i1',
            identifier: 'TRI-1',
            title: 'Issue',
            description: 'viejo',
            status: 'backlog',
            labelIds: [],
            rank: '1',
            createdAt: 1,
            updatedAt: 1,
         },
      ],
      issueComments: [],
   };
   return { ctx: { db: memoryDb(tables) }, tables };
}

test('the first edit keeps the old text, and every agent signs its own version', async () => {
   const { ctx } = fixture();
   const edit = (body, source) => updateDocument._handler(ctx, { documentId: 'd1', body, source });
   await edit('dos', claude);
   await edit('dos', codex);
   await edit('tres', codex);

   const versions = await listVersions._handler(ctx, { target: 'd1' });
   assert.deepEqual(
      versions.map(({ number, actorId, source }) => [number, actorId, source]),
      [
         [3, 'codex', codex],
         [2, 'claude', claude],
         [1, 'unknown', null],
      ]
   );
   const second = await getVersion._handler(ctx, { target: 'd1', number: 2 });
   assert.equal(second.previous.body, 'uno');
   assert.equal(second.body, 'dos');
   assert.equal(await getVersion._handler(ctx, { target: 'd1', number: 4 }), null);
});

test('a document keeps the agent that created it, and an old one does not invent it', async () => {
   const { ctx } = fixture();
   const documentId = await createDocument._handler(ctx, {
      title: 'Nuevo',
      body: 'uno',
      source: claude,
   });
   const edit = (id) =>
      updateDocument._handler(ctx, { documentId: id, body: 'dos', source: codex });
   const read = (id) => getDocument._handler(ctx, { documentId: id });
   await edit(documentId);
   const created = await read(documentId);
   assert.deepEqual([created.origin.source, created.latestVersion.source], [claude, codex]);

   // d1 had a text and d2 was empty: neither first edit is its creation.
   for (const id of ['d1', 'd2']) {
      await edit(id);
      assert.equal((await read(id)).origin, null);
   }
});

test('autosaves share a version, but never swallow the text of an agent or a restore', async () => {
   const { ctx, tables } = fixture();
   const edit = (description, extra) =>
      updateIssue._handler(ctx, { issueId: 'TRI-1', description, ...extra });
   const bodies = async () => {
      const versions = await listVersions._handler(ctx, { target: 'tri-1' });
      const read = ({ number }) => getVersion._handler(ctx, { target: 'tri-1', number });
      return (await Promise.all(versions.map(read))).map(({ body }) => body);
   };
   await edit('de claude', { source: claude });
   await edit('h', { autosave: true });
   await edit('hola', { autosave: true });
   assert.deepEqual(await bodies(), ['hola', 'de claude', 'viejo']);

   await edit('de claude');
   assert.deepEqual(await bodies(), ['de claude', 'hola', 'de claude', 'viejo']);
   assert.deepEqual(
      tables.issueActivity.map(({ actorId, version }) => [actorId, version]),
      [
         ['claude', 2],
         ['me', 3],
         ['me', 4],
      ]
   );
});

test('an answer joins the thread, reopens it, and stays inside its document', async () => {
   const { ctx, tables } = fixture();
   const comment = (input) =>
      addToDocument._handler(ctx, { documentId: 'd1', body: 'Opino', source: claude, ...input });
   const root = await comment();
   const reply = await comment({ replyTo: root, source: codex });
   await setResolved._handler(ctx, { commentId: reply, resolved: true });
   assert.equal(tables.documentComments[0].resolved.actorId, 'me');

   await updateDocument._handler(ctx, { documentId: 'd1', body: 'dos', source: codex });
   await comment({ replyTo: reply });
   const { comments, revision } = await getDocument._handler(ctx, { documentId: 'd1' });
   assert.deepEqual(
      comments.map(({ replyTo, revision: read }) => [replyTo, read]),
      [
         [null, '1'],
         [root, '1'],
         [root, '2'],
      ]
   );
   assert.equal(revision, '2');
   assert.equal(comments[0].resolved, null);
   await assert.rejects(comment({ documentId: 'd2', replyTo: root }), /not in this document/);

   await assert.rejects(
      addComment._handler(ctx, {
         issueId: 'TRI-1',
         body: 'x',
         source: { ...claude, agent: 'me' },
      }),
      /cannot sign as the user/
   );
});

test('the list says who wrote each document, and nothing about the files', async () => {
   const { ctx, tables } = fixture();
   const documentId = await createDocument._handler(ctx, {
      title: 'Nuevo',
      body: 'uno',
      source: codex,
   });
   await updateDocument._handler(ctx, { documentId, body: 'dos', source: claude });
   tables.documents[0].source = 'repository';
   const origins = new Map(
      (await listDocuments._handler(ctx, {})).map(({ id, origin }) => [id, origin?.source?.model])
   );
   assert.equal(origins.get(documentId), 'gpt-6');
   assert.equal(origins.get('d1'), undefined);
   assert.equal(origins.get('d2'), undefined);
});

test('an agent does not repeat the title in the text, and the user keeps what they type', async () => {
   const { ctx } = fixture();
   const text = async (documentId) => (await getDocument._handler(ctx, { documentId })).body;
   const create = (body) =>
      createDocument._handler(ctx, { title: 'Plan `v2`', body, source: claude });
   assert.equal(await text(await create('# Plan `v2`\n\n## Alcance')), '## Alcance');
   assert.equal(await text(await create('# Otro\n\nTexto')), '# Otro\n\nTexto');

   const edit = (source) =>
      updateDocument._handler(ctx, { documentId: 'd1', body: '# Plan\n\ndos', source });
   await edit(claude);
   assert.equal(await text('d1'), 'dos');
   await edit(undefined);
   assert.equal(await text('d1'), '# Plan\n\ndos');
});

test('a chart stays with its document, and an older text never loses the one it shows', async () => {
   const { ctx } = fixture();
   const line = '![Clics](chart:clics)';
   const save = (html, body = line, name = 'clics') =>
      updateDocument._handler(ctx, { documentId: 'd1', body, charts: [{ name, html }] });
   const read = (documentId) => getChart._handler(ctx, { documentId, name: 'clics' });

   await save('<b>1</b>');
   assert.equal(await read('d1'), '<b>1</b>');
   assert.equal(await read('d2'), null);
   await save('<b>1</b>');
   await assert.rejects(save('<b>2</b>'), /already has a chart/);
   assert.equal(await read('d1'), '<b>1</b>');
   await assert.rejects(save('<b>1</b>', 'Sin gráfico'), /Place the chart/);
   await assert.rejects(save('<b>1</b>', '![x](chart:../x)', '../x'), /lowercase/);
});
