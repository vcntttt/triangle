import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitLeadingTitle, titleFromRepositoryFile, toMarkdownFile } from './document-markdown';
import {
   parseRepositoryName,
   planRepositorySync,
   selectRepositoryDocuments,
} from './repository-sync';

test('a moved file keeps its document, and only changed files are saved', () => {
   const plan = planRepositorySync(
      [
         { documentId: 'same', path: 'README.md', sha: 'a' },
         { documentId: 'edited', path: 'docs/api.md', sha: 'b' },
         { documentId: 'moved', path: 'old.md', sha: 'c' },
         { documentId: 'gone', path: 'gone.md', sha: 'd' },
      ],
      [
         { path: 'README.md', sha: 'a' },
         { path: 'docs/api.md', sha: 'b2' },
         { path: 'docs/new.md', sha: 'c' },
         { path: 'docs/added.md', sha: 'e' },
      ]
   );
   assert.deepEqual(plan, {
      save: [
         { path: 'docs/api.md', sha: 'b2', documentId: 'edited' },
         { path: 'docs/new.md', sha: 'c', documentId: 'moved' },
         { path: 'docs/added.md', sha: 'e', documentId: null },
      ],
      remove: ['gone'],
   });
});

test('hidden folders, other files and oversized files are left out', () => {
   const blob = (path: string, size = 10) => ({ path, type: 'blob', sha: path, size });
   const { files, skipped } = selectRepositoryDocuments([
      blob('README.md'),
      blob('.agents/skills/x.md'),
      blob('docs/.drafts/x.md'),
      blob('src/index.ts'),
      { path: 'folder.md', type: 'tree', sha: 't' },
      blob('huge.md', 2_000_000),
   ]);
   assert.deepEqual(
      files.map(({ path }) => path),
      ['README.md']
   );
   assert.equal(skipped, 1);
});

test('repositories are accepted by name or by any GitHub address', () => {
   for (const value of ['me/app', 'https://github.com/me/app/', 'git@github.com:me/app.git']) {
      assert.equal(parseRepositoryName(value), 'me/app');
   }
   assert.throws(() => parseRepositoryName('app'));
   assert.throws(() => parseRepositoryName('me/app/../../user'));
});

test('a document survives being exported and imported', () => {
   const file = toMarkdownFile('Plan', '## Step\n\nText');
   assert.deepEqual(splitLeadingTitle(file), { title: 'Plan', body: '## Step\n\nText\n' });
   assert.deepEqual(splitLeadingTitle('## Only a section'), {
      title: null,
      body: '## Only a section',
   });
});

test('repository titles skip front matter and fall back to the file name', () => {
   assert.equal(titleFromRepositoryFile('docs/a.md', '---\nx: 1\n---\n# The `API`\n'), 'The API');
   assert.equal(titleFromRepositoryFile('docs/a.md', 'No headings'), 'a.md');
});
