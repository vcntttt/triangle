import assert from 'node:assert/strict';
import test from 'node:test';
import { threadUrl } from './t3-threads';

test('links any T3 thread, also launched and delegated ones, and nothing else', () => {
   const environment = 'af421be3-3307-441a-b4db-912550d83029';
   const url = (thread: string) => threadUrl(`t3-thread://v2/${environment}/${thread}`);
   for (const id of ['39340a2d-03f6', 'mcp:5d4f782e-db16', 'thread:delegated-task:command%3Amcp']) {
      const path = new URL(url(id) ?? '').pathname.split('/');
      assert.deepEqual(path.slice(1).map(decodeURIComponent), [environment, id]);
   }
   assert.equal(url('a/b'), null);
   assert.equal(threadUrl('t3-thread://v2/otro/a'), null);
   assert.equal(threadUrl('javascript:alert(1)'), null);
});
