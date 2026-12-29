import { diffLines, diffWordsWithSpace, structuredPatch } from 'diff';

export interface DiffPart {
   text: string;
   changed: boolean;
}

export interface DiffLine {
   type: 'context' | 'added' | 'removed';
   parts: DiffPart[];
}

// Under this share of words in common, two lines are a replacement and marking words is noise.
const MIN_SHARED = 0.3;

const wholeLine = (type: DiffLine['type'], text: string): DiffLine => ({
   type,
   parts: [{ text, changed: false }],
});

// Splits word changes back into the lines one side of the diff shows.
function linesOf(type: 'added' | 'removed', changes: ReturnType<typeof diffWordsWithSpace>) {
   const hidden = type === 'added' ? 'removed' : 'added';
   const lines: DiffLine[] = [{ type, parts: [] }];
   for (const change of changes) {
      if (change[hidden]) continue;
      change.value.split('\n').forEach((text, index) => {
         if (index > 0) lines.push({ type, parts: [] });
         if (text) lines.at(-1)!.parts.push({ text, changed: change[type] });
      });
   }
   return lines;
}

function compareBlocks(removed: string[], added: string[]): DiffLine[] {
   if (removed.length > 0 && added.length > 0) {
      const before = removed.join('\n');
      const after = added.join('\n');
      const changes = diffWordsWithSpace(before, after, { timeout: 200 });
      const shared = changes
         ?.filter((change) => !change.added && !change.removed)
         .reduce((total, change) => total + change.value.length, 0);
      if (changes && shared! / Math.max(before.length, after.length) >= MIN_SHARED) {
         return [...linesOf('removed', changes), ...linesOf('added', changes)];
      }
   }
   return [
      ...removed.map((text) => wholeLine('removed', text)),
      ...added.map((text) => wholeLine('added', text)),
   ];
}

// Groups of changed lines with some context, marking the words that changed inside them: in prose
// a line is a whole paragraph. Null when the texts are too different to compare in time.
export function diffTexts(before: string, after: string): DiffLine[][] | null {
   const patch = structuredPatch('', '', `${before}\n`, `${after}\n`, undefined, undefined, {
      context: 2,
      timeout: 1000,
   });
   if (!patch) return null;
   return patch.hunks.map((hunk) => {
      const lines: DiffLine[] = [];
      let removed: string[] = [];
      let added: string[] = [];
      const flush = () => {
         lines.push(...compareBlocks(removed, added));
         removed = [];
         added = [];
      };
      for (const line of hunk.lines) {
         const text = line.slice(1);
         if (line.startsWith('-')) removed.push(text);
         else if (line.startsWith('+')) added.push(text);
         else {
            flush();
            lines.push(wholeLine('context', text));
         }
      }
      flush();
      return lines;
   });
}

// Lines added and removed, or undefined when the texts are too different to be worth comparing.
// The limit is a number of edits because time stands still inside a Convex mutation.
export function countChangedLines(before: string, after: string) {
   const lines = (text: string) => (text ? text.replace(/\n*$/, '\n') : '');
   if (!before || !after) {
      const count = (text: string) => (text ? lines(text).split('\n').length - 1 : 0);
      return { added: count(after), removed: count(before) };
   }
   const changes = diffLines(lines(before), lines(after), { maxEditLength: 2000 });
   if (!changes) return undefined;
   const total = (side: 'added' | 'removed') =>
      changes.reduce((sum, change) => sum + (change[side] ? change.count : 0), 0);
   return { added: total('added'), removed: total('removed') };
}
