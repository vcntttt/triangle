import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MarkdownContent } from '../components/common/issues/markdown-content';
import { findLinkedDocument, indexDocumentLinks, resolveHref } from './document-links';
import { buildDocumentTree, findFolderTrail } from './document-tree';
import { extractMarkdownHeadings, outlineSections, stripFrontMatter } from './markdown-outline';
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

test('what was written in Triangle stays apart from the folders of the repository', () => {
   const file = (path: string, title = path.split('/').at(-1) ?? path) =>
      ({ id: path, title, path, source: 'repository' }) as const;
   const { written, files, fileCount } = buildDocumentTree([
      { id: 'plan', title: 'Plan', path: null, source: 'triangle' },
      file('CONTEXT.md', 'App'),
      file('PRODUCT.md', 'App'),
      file('assets/social/uno/guion.md', 'Uno'),
      file('assets/social/uno/publicacion.md', 'Uno'),
      file('assets/social/dos/guion.md', 'Dos'),
      file('docs/a.md', 'Costos (24 de julio de 2026)'),
      file('docs/adr/0002-b.md', 'ADR 0002: Usar Convex'),
      file('docs/adr/2026-07-10-mi-plan.md'),
   ]);
   assert.deepEqual(
      written.map(({ id }) => id),
      ['plan']
   );
   assert.equal(fileCount, 8);
   assert.deepEqual(
      files.folders.map(({ path, name }) => [path, name]),
      [
         ['docs', 'Docs'],
         ['assets/social', 'Assets / Social'],
      ]
   );
   const labels = (path: string) => {
      const trail = findFolderTrail(files, (folder) => folder.path === path);
      return trail.at(-1)?.files.map(({ number, label }) => [number, label]);
   };
   assert.deepEqual(labels(''), [
      [null, 'Context'],
      [null, 'Product'],
   ]);
   assert.deepEqual(labels('assets/social/uno'), [
      [null, 'Uno · guion'],
      [null, 'Uno · publicacion'],
   ]);
   assert.deepEqual(labels('assets/social/dos'), [[null, 'Dos']]);
   assert.deepEqual(labels('docs'), [[null, 'Costos']]);
   assert.deepEqual(labels('docs/adr'), [
      ['0002', 'Usar Convex'],
      [null, 'Mi plan'],
   ]);
   assert.deepEqual(
      findFolderTrail(files, ({ path }) => path === 'docs/adr').map(({ name }) => name),
      ['Repository files', 'Docs', 'Decisions']
   );
});

test('the outline lists the main sections, or the subsections of a single one', () => {
   const list = (text: string) =>
      outlineSections(extractMarkdownHeadings(text)).map(({ number, title }) => [number, title]);
   assert.deepEqual(list('## 1. Uno\n\n### Detalle\n\n## 2026 en cifras'), [
      ['1', 'Uno'],
      [null, '2026 en cifras'],
   ]);
   assert.deepEqual(list('# Título\n\n## Uno\n\n### Detalle'), [
      [null, 'Título'],
      [null, 'Uno'],
   ]);
   assert.deepEqual(list('Texto'), []);
});

test('counts the lines a version changed', () => {
   assert.deepEqual(countChangedLines('', 'a\nb'), { added: 2, removed: 0 });
   assert.deepEqual(countChangedLines('a\nb', 'a\nc\nd'), { added: 2, removed: 1 });
   assert.deepEqual(countChangedLines('a', 'a'), { added: 0, removed: 0 });
});

test('a chart is only text outside its document', () => {
   const html = render('![Clics por semana](chart:clics)\n\n![Foto](https://example.com/a.png)');
   assert.match(html, /Clics por semana/);
   assert.doesNotMatch(html, /chart:clics/);
   assert.match(html, /<img src="https:\/\/example\.com\/a\.png"/);
});
