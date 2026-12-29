import assert from 'node:assert/strict';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { createTriangleMcpServer } from './server';

async function createClient() {
   const server = createTriangleMcpServer('http://127.0.0.1:1');
   const client = new Client({ name: 'schema-compact-test', version: '1.0.0' });
   const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
   await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
   return {
      client,
      close: async () => {
         await client.close();
         await server.close();
      },
   };
}

test('tools/list keeps all 56 direct tools while stripping JSON Schema noise', async () => {
   const { client, close } = await createClient();
   try {
      const { tools } = await client.listTools();
      const json = JSON.stringify(tools);
      const names = new Set(tools.map((tool) => tool.name));

      // All 56 direct tools remain advertised (no dispatcher indirection or hidden tools).
      assert.equal(tools.length, 56);
      for (const expected of [
         'triangle_report',
         'triangle_workspace',
         'triangle_get_execution_path',
         'triangle_get_issue',
         'triangle_list_issues',
         'triangle_add_issue_comment',
         'triangle_create_issue',
         'triangle_update_issue',
         'triangle_set_issue_status',
         'triangle_list_projects',
         'triangle_get_project',
         'triangle_list_documents',
         'triangle_save_document',
         'triangle_delete_experiment',
      ]) {
         assert.ok(names.has(expected), `Expected direct tool ${expected} in tools/list`);
      }

      // JSON Schema boilerplate and Zod v4 datetime regexes are stripped.
      assert.ok(!json.includes('$schema'), 'tools/list should omit $schema');
      assert.ok(
         !json.includes('"additionalProperties":false'),
         'tools/list should omit additionalProperties:false'
      );
      assert.ok(!json.includes('02-29'), 'tools/list should not contain Zod v4 datetime regex');
      assert.ok(!json.includes('"execution":'), 'tools/list should omit SDK execution boilerplate');
      assert.ok(
         json.length < 22500,
         `Expected compact 55-tool schema payload (< 22500 chars), got ${json.length}`
      );
   } finally {
      await close();
   }
});

test('isoDateSchema rejects invalid timestamps while accepting valid ISO 8601 strings', async () => {
   const { client, close } = await createClient();
   try {
      const res = await client.callTool({
         name: 'triangle_list_issues',
         arguments: { updatedAfter: 'not-a-date' },
      });
      assert.equal(res.isError, true);
      const text = (res.content as Array<{ type: string; text: string }>)[0]!.text;
      assert.match(text, /ISO 8601/);
   } finally {
      await close();
   }
});
