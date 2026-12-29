import assert from 'node:assert/strict';
import test from 'node:test';
import { diffTexts, type DiffLine } from './text-diff';

const show = ({ type, parts }: DiffLine) =>
   `${type[0]} ${parts.map(({ text, changed }) => (changed ? `[${text}]` : text)).join('')}`;

test('marks the changed words of an edited paragraph and leaves replaced lines whole', () => {
   const edited = diffTexts('# Plan\n\nLanzar en marzo.', '# Plan\n\nLanzar en abril.')!;
   assert.deepEqual(edited.flat().map(show), [
      'c # Plan',
      'c ',
      'r Lanzar en [marzo].',
      'a Lanzar en [abril].',
   ]);
   const replaced = diffTexts('Lanzar en marzo.', 'Otra cosa totalmente distinta')!;
   assert.deepEqual(replaced.flat().map(show), [
      'r Lanzar en marzo.',
      'a Otra cosa totalmente distinta',
   ]);
   assert.deepEqual(diffTexts('igual', 'igual'), []);
});
