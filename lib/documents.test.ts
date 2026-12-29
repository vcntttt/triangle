import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MarkdownContent } from '../components/common/issues/markdown-content';
import { findLinkedDocument, indexDocumentLinks, resolveHref } from './document-links';
import { buildDocumentTree, documentLabel } from './document-tree';
import { extractMarkdownHeadings, stripFrontMatter } from './markdown-outline';
import { countChangedLines } from './text-diff';

const render = (content: string) =>
   renderToStaticMarkup(createElement(MarkdownContent, { content, variant: 'document' }));

test('links between files of a repository open in Triangle, with their section', () => {
   const base = 'https://github.com/me/app/blob/HEAD/docs/README.md';
   const links = indexDocumentLinks([
      { id: 'adr', url: 'https://github.com/me/app/blob/HEAD/docs/adr/0001-dise%C3%B1o.md' },
      { id: 'own', url: null },
   ]);
   const open = (href: string) => findLinkedDocument(resolveHref(href, base), links);
   assert.deepEqual(open('./adr/0001-diseño.md#decisi%C3%B3n'), {
      documentId: 'adr',
      hash: 'decisión',
   });
   assert.equal(
      open('https://github.com/me/app/blob/main/docs/adr/0001-diseño.md')?.documentId,
      'adr'
   );
   assert.equal(open('../src/index.ts'), null);
   assert.equal(open('https://github.com/other/app/blob/HEAD/docs/adr/0001-diseño.md'), null);
});

test('front matter is hidden and a document opening with a rule keeps its text', () => {
   const file = '---\nname: x\ntags:\n  - a\n- b: c\n---\n\n# Título\n';
   assert.equal(stripFrontMatter(file).trim(), '# Título');
   assert.deepEqual(
      extractMarkdownHeadings(file).map(({ text }) => text),
      ['Título']
   );
   const rule = '---\n\n# Título\n\n---\n\nTexto';
   assert.equal(stripFrontMatter(rule), rule);
});

test('the outline names the same anchors the text has', () => {
   const text = '## Uno `dos`\n\n> ## Cita\n\n```sh\n# comentario\n```\n\n## Uno dos\n\n## A / B\n';
   const ids = extractMarkdownHeadings(text).map(({ id }) => id);
   assert.deepEqual(ids, ['uno-dos', 'uno-dos-1', 'a--b']);
   assert.deepEqual(
      [...render(text).matchAll(/<h\d id="([^"]+)"/g)].map(([, id]) => id),
      ids
   );
});

test('nested lists, tasks, alerts and raw HTML', () => {
   assert.match(render('- a\n  - b\n    - c'), /<ul[^]*<ul[^]*<ul[^]*c/);
   assert.match(render('- [x] hecho\n- [ ] no'), /aria-label="Done"[^]*aria-label="Pending"/);
   const alert = render('> [!WARNING]\n> Cuidado');
   assert.match(alert, /Warning[^]*Cuidado/);
   assert.doesNotMatch(alert, /\[!/);
   assert.doesNotMatch(render('<img src=x onerror=alert(1)>\n\na <b>b</b>'), /<img|<b>/);
});

test('the tree follows the folders and numbers the decision records', () => {
   const file = (path: string, title = path) =>
      ({ id: path, title, path, source: 'repository' }) as const;
   const { documents, folders } = buildDocumentTree([
      { id: 'plan', title: 'Plan', path: null, source: 'triangle' },
      file('README.md'),
      file('docs/adr/0002-b.md'),
      file('docs/a.md'),
      file('assets/social/uno/x.md'),
      file('assets/social/dos/y.md'),
   ]);
   assert.deepEqual(
      documents.map(({ id }) => id),
      ['plan', 'README.md']
   );
   assert.deepEqual(
      folders.map(({ name, count, folders: inner }) => [name, count, inner.map((f) => f.path)]),
      [
         ['assets/social', 2, ['assets/social/dos', 'assets/social/uno']],
         ['docs', 2, ['docs/adr']],
      ]
   );
   assert.deepEqual(documentLabel(file('docs/adr/0002-b.md', 'ADR 0002: Usar Convex')), {
      number: '0002',
      title: 'Usar Convex',
   });
   assert.equal(documentLabel(file('plans/2026-07-10-x.md', 'Plan')).number, null);
});

test('counts the lines a version changed', () => {
   assert.deepEqual(countChangedLines('', 'a\nb'), { added: 2, removed: 0 });
   assert.deepEqual(countChangedLines('a\nb', 'a\nc\nd'), { added: 2, removed: 1 });
   assert.deepEqual(countChangedLines('a', 'a'), { added: 0, removed: 0 });
});
