import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { MarkdownContent } from '../components/common/issues/markdown-content';
import { extractMarkdownHeadings } from './markdown-outline';

const render = (content: string) =>
   renderToStaticMarkup(createElement(MarkdownContent, { content, variant: 'document' }));

test('identifiers with underscores stay literal while real emphasis works', () => {
   const html = render('usa mi_variable_local y _énfasis_, **`npm`** y [`a_b_c`](https://x.test)');
   assert.match(html, /mi_variable_local/);
   assert.match(html, /<em>énfasis<\/em>/);
   assert.match(html, /<strong><code[^>]*>npm<\/code><\/strong>/);
   assert.match(html, /<a [^>]*><code[^>]*>a_b_c<\/code><\/a>/);
});

test('short table dividers make a table', () => {
   assert.match(render('| a | b |\n|--|:-:|\n| 1 | 2 |'), /<table/);
});

test('anchors keep accents and headings follow the page title without gaps', () => {
   assert.equal(extractMarkdownHeadings('## Decisión de diseño')[0].id, 'decisión-de-diseño');
   assert.match(render('## Uno\n\n### Dos'), /<h2 id="uno"[^]*<h3 id="dos"/);
});
