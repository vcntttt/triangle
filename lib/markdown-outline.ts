import { lexer, type Token, type TokensList } from 'marked';

export interface MarkdownHeading {
   id: string;
   text: string;
   level: number;
}

// Metadata some repository files open with. It has to start with a key, because a document can
// also open with a thematic break.
const frontMatter =
   /^\uFEFF?---[ \t]*\r?\n\w[\w-]*[ \t]*:.*\r?\n(?:(?:\w[\w-]*[ \t]*:|[ \t#-]).*\r?\n|\r?\n)*?---[ \t]*(?:\r?\n|$)/;

export function stripFrontMatter(markdown: string) {
   return markdown.replace(frontMatter, '');
}

// The outline and the body read the same text, and Bun takes around half a second on the longest
// documents, so the server keeps the last ones it parsed.
const parsedDocuments = new Map<string, TokensList>();
const maxParsedDocuments = 50;

export function parseMarkdown(markdown: string) {
   const known = parsedDocuments.get(markdown);
   if (known) return known;
   const tokens = lexer(stripFrontMatter(markdown));
   const [oldest] = parsedDocuments.keys();
   if (parsedDocuments.size >= maxParsedDocuments && oldest !== undefined) {
      parsedDocuments.delete(oldest);
   }
   parsedDocuments.set(markdown, tokens);
   return tokens;
}

export function plainText(tokens: Token[]): string {
   return tokens
      .map((token) => {
         if (token.type === 'html') return '';
         if ('tokens' in token && token.tokens) return plainText(token.tokens);
         return 'text' in token ? token.text : '';
      })
      .join('');
}

// Same anchors as GitHub, so the links inside a repository document keep working here.
export function getHeadingId(text: string, occurrences: Map<string, number>) {
   const base =
      text
         .toLowerCase()
         .trim()
         .replace(/[^\p{L}\p{M}\p{N}_\s-]/gu, '')
         .replace(/\s/g, '-') || 'section';
   const count = occurrences.get(base) ?? 0;
   occurrences.set(base, count + 1);
   return count === 0 ? base : `${base}-${count}`;
}

export function extractMarkdownHeadings(markdown: string): MarkdownHeading[] {
   const occurrences = new Map<string, number>();
   return parseMarkdown(markdown).flatMap((token) => {
      if (token.type !== 'heading') return [];
      const text = plainText(token.tokens ?? []).trim();
      return [{ id: getHeadingId(text, occurrences), text, level: token.depth as number }];
   });
}

export interface OutlineSection {
   id: string;
   number: string | null;
   title: string;
}

// What an outline lists: the main sections, or their subsections when there is only one. The
// number a heading opens with («3. Costos») goes apart.
export function outlineSections(headings: MarkdownHeading[]): OutlineSection[] {
   const topLevel = Math.min(...headings.map(({ level }) => level));
   const main = headings.filter(({ level }) => level === topLevel);
   const shown = main.length > 1 ? main : headings.filter(({ level }) => level <= topLevel + 1);
   return shown.map(({ id, text }) => {
      const [, number, title] = text.match(/^(\d{1,3})[.)]\s+(.+)$/) ?? [];
      return { id, number: number ?? null, title: title ?? text };
   });
}
