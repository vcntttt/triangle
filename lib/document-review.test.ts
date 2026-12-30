import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findSameSubject, reviewDocumentBody } from './document-review';

test('images left as links are reported, and embedded ones are not', () => {
   const links =
      '- **Hoy:** [Escritorio](https://cdn.test/a.png) · [Móvil](https://cdn.test/b.png)';
   assert.match(reviewDocumentBody(links).join(), /^2 linked/);
   const embedded =
      '| ![A](https://cdn.test/a.png) | [![B](https://cdn.test/b.png)](https://cdn.test/b.png) |\n| --- | --- |';
   assert.deepEqual(reviewDocumentBody(embedded), []);
   assert.deepEqual(reviewDocumentBody('Usa `[a](b.png)` o [la web](https://a.test/).'), []);
});

test('an opening title, date or author is reported, and a date inside the text is not', () => {
   for (const body of [
      '**24 de diciembre de 2026 · Search Console y Hub**\n\nTexto',
      '# Otro título\n\nTexto',
      '**Autor:** Astra\n\nTexto',
      '---\ntitle: Estudio\n---\n\nTexto',
   ]) {
      assert.match(reviewDocumentBody(body).join(), /opens with/, body);
   }
   assert.deepEqual(reviewDocumentBody('Los clics cayeron el 24 de diciembre de 2026.'), []);
   assert.deepEqual(reviewDocumentBody('## Resumen\n\nTexto'), []);
});

test('a second study of the same subject is found, and another study of the project is not', () => {
   const documents = [
      { title: 'Estudio de posicionamiento de PonderApp' },
      { title: 'Estudio de GradeHub y comparación con PonderApp' },
      { title: 'Investigación competitiva de UnIA e ideas para la 3.2' },
   ];
   const find = (title: string) => findSameSubject(title, 'PonderApp', documents);
   assert.deepEqual(
      find('Primer análisis de posicionamiento, antes de Search Console (Astra, 24 de diciembre)'),
      [documents[0]]
   );
   assert.deepEqual(find('Estudio de precios de PonderApp'), []);
   assert.deepEqual(find('Informe de PonderApp'), []);
});
