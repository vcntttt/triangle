import { extractMarkdownHeadings } from './markdown-outline';

// Convex rejects records over 1 MiB; this leaves room for the rest of the record.
export const MAX_DOCUMENT_BYTES = 900_000;

// Triangle keeps the title apart from the body, while a Markdown file opens with it as a heading.
export function splitLeadingTitle(markdown: string): { title: string | null; body: string } {
   const match = markdown.match(/^\uFEFF?\s*#[ \t]+(.+?)[ \t]*(?:\r?\n|$)/);
   if (!match) return { title: null, body: markdown };
   return { title: plainHeading(match[1]), body: markdown.slice(match[0].length).trimStart() };
}

// Agents often open the text with its title, which the page already shows above it.
export function dropRepeatedTitle(title: string, body: string) {
   const leading = splitLeadingTitle(body);
   return leading.title === plainHeading(title) ? leading.body : body;
}

export function toMarkdownFile(title: string, body: string) {
   return `# ${title}\n\n${body.trim()}\n`;
}

export function toMarkdownFileName(title: string) {
   const name = title
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
   return `${name || 'document'}.md`;
}

// Repository files are named by their first H1, wherever it is, because many open with front matter.
export function titleFromRepositoryFile(path: string, markdown: string) {
   const heading = extractMarkdownHeadings(markdown).find(({ level }) => level === 1);
   return (heading && plainHeading(heading.text)) || (path.split('/').at(-1) ?? path);
}

function plainHeading(text: string) {
   return text
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/[`*]/g, '')
      .trim();
}
