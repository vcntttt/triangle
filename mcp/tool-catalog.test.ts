import assert from 'node:assert/strict';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { createTriangleMcpServer } from './server';
import { CORE_TOOL_NAMES } from './tool-catalog';

async function createClient() {
   const server = createTriangleMcpServer('http://127.0.0.1:1');
   const client = new Client({ name: 'catalog-test', version: '1.0.0' });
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

test('tools/list exposes only the 10 compact core tools without schema noise', async () => {
   const { client, close } = await createClient();
   try {
      const { tools } = await client.listTools();
      const json = JSON.stringify(tools);

      assert.equal(tools.length, CORE_TOOL_NAMES.size);
      assert.deepEqual(new Set(tools.map((tool) => tool.name)), CORE_TOOL_NAMES);
      assert.ok(!json.includes('$schema'), 'tools/list should omit $schema');
      assert.ok(
         !json.includes('"additionalProperties":false'),
         'tools/list should omit additionalProperties:false'
      );
      assert.ok(!json.includes('02-29'), 'tools/list should not contain Zod v4 datetime regex');
      assert.ok(
         json.length < 4800,
         `Expected compact tools/list (< 4800 chars), got ${json.length}`
      );
   } finally {
      await close();
   }
});

test('triangle_manage help lists all secondary actions and returns schemas on demand', async () => {
   const { client, close } = await createClient();
   try {
      const listRes = await client.callTool({
         name: 'triangle_manage',
         arguments: { action: 'help' },
      });
      const listText = (listRes.content as Array<{ type: string; text: string }>)[0]!.text;
      assert.equal(listRes.isError, undefined);
      assert.match(listText, /add_issue_comment/);
      assert.match(listText, /list_documents/);
      assert.match(listText, /update_preferences/);

      const docRes = await client.callTool({
         name: 'triangle_manage',
         arguments: { action: 'help', params: { query: 'save_document' } },
      });
      const docText = (docRes.content as Array<{ type: string; text: string }>)[0]!.text;
      const schemas = JSON.parse(docText) as Array<{
         action: string;
         params: { properties: Record<string, unknown> };
      }>;
      assert.equal(schemas.length, 1);
      assert.equal(schemas[0]!.action, 'save_document');
      assert.ok('expectedUpdatedAt' in schemas[0]!.params.properties);
   } finally {
      await close();
   }
});

test('triangle_manage validates params and legacy hidden tool names still route in tools/call', async () => {
   const { client, close } = await createClient();
   try {
      const invalidManage = await client.callTool({
         name: 'triangle_manage',
         arguments: { action: 'delete_label', params: {} },
      });
      assert.equal(invalidManage.isError, true);
      const invalidText = (invalidManage.content as Array<{ type: string; text: string }>)[0]!.text;
      assert.match(invalidText, /Invalid params for delete_label/);

      const unknownManage = await client.callTool({
         name: 'triangle_manage',
         arguments: { action: 'nonexistent_op' },
      });
      assert.equal(unknownManage.isError, true);
      assert.match(
         (unknownManage.content as Array<{ type: string; text: string }>)[0]!.text,
         /Unknown action/
      );

      // Direct legacy call to a tool omitted from tools/list still validates and routes.
      const legacyCall = await client.callTool({
         name: 'triangle_delete_label',
         arguments: {},
      });
      assert.equal(legacyCall.isError, true);
      assert.match(
         (legacyCall.content as Array<{ type: string; text: string }>)[0]!.text,
         /Invalid arguments for tool triangle_delete_label/
      );
   } finally {
      await close();
   }
});
