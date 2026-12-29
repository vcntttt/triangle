import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import markdown from 'highlight.js/lib/languages/markdown';
import python from 'highlight.js/lib/languages/python';
import rust from 'highlight.js/lib/languages/rust';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';
import { useMemo } from 'react';
import type { ElementType, ReactNode } from 'react';
import { extractMarkdownHeadings, getHeadingId } from '@/lib/markdown-outline';
import { cn } from '@/lib/utils';

const tableDividerCellPattern = /^:?-+:?$/;
const languageAliases: Record<string, string> = {
   bash: 'bash',
   cjs: 'javascript',
   css: 'css',
   html: 'xml',
   javascript: 'javascript',
   js: 'javascript',
   jsx: 'javascript',
   json: 'json',
   md: 'markdown',
   markdown: 'markdown',
   mjs: 'javascript',
   py: 'python',
   rs: 'rust',
   sh: 'bash',
   shell: 'bash',
   sql: 'sql',
   svg: 'xml',
   ts: 'typescript',
   tsx: 'typescript',
   typescript: 'typescript',
   xml: 'xml',
   yaml: 'yaml',
   yml: 'yaml',
};

hljs.registerLanguage('bash', bash);
hljs.registerLanguage('css', css);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('json', json);
hljs.registerLanguage('markdown', markdown);
hljs.registerLanguage('python', python);
hljs.registerLanguage('rust', rust);
hljs.registerLanguage('sql', sql);
hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('xml', xml);
hljs.registerLanguage('yaml', yaml);

function nextOccurrenceKey(prefix: string, value: string, occurrences: Map<string, number>) {
   const occurrence = occurrences.get(value) ?? 0;
   occurrences.set(value, occurrence + 1);
   return `${prefix}-${value}-${occurrence}`;
}

function resolveHref(href: string, baseUrl?: string) {
   if (!baseUrl || href.startsWith('#') || !URL.canParse(href, baseUrl)) return href;
   return new URL(href, baseUrl).toString();
}

function renderInline(text: string, baseUrl?: string): ReactNode[] {
   // An underscore inside a word, as in snake_case, is text.
   const tokenPattern =
      /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|(?<![\p{L}\p{N}_])(?:__[^_]+__|_[^_]+_)(?![\p{L}\p{N}_])|\[[^\]]+\]\([^\s)]+\))/gu;
   const tokenOccurrences = new Map<string, number>();
   return text.split(tokenPattern).map((token, index) => {
      // split() leaves the captured tokens at the odd positions.
      if (index % 2 === 0) return token;
      const key = nextOccurrenceKey('inline', token, tokenOccurrences);
      if (token.startsWith('`') && token.endsWith('`')) {
         return (
            <code key={key} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]">
               {token.slice(1, -1)}
            </code>
         );
      }
      if (
         (token.startsWith('**') && token.endsWith('**')) ||
         (token.startsWith('__') && token.endsWith('__'))
      ) {
         return <strong key={key}>{renderInline(token.slice(2, -2), baseUrl)}</strong>;
      }
      if (
         (token.startsWith('*') && token.endsWith('*')) ||
         (token.startsWith('_') && token.endsWith('_'))
      ) {
         return <em key={key}>{renderInline(token.slice(1, -1), baseUrl)}</em>;
      }
      const link = token.match(/^\[([^\]]+)\]\(([^\s)]+)\)$/);
      if (link) {
         return (
            <a
               key={key}
               href={resolveHref(link[2], baseUrl)}
               target={link[2].startsWith('#') ? undefined : '_blank'}
               rel="noreferrer"
               className="text-primary underline underline-offset-2"
            >
               {renderInline(link[1])}
            </a>
         );
      }
      return token;
   });
}

function parseTableRow(line: string): string[] {
   const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
   return trimmed.split('|').map((cell) => cell.trim());
}

function isTableDivider(line: string, columnCount: number): boolean {
   const cells = parseTableRow(line);
   return cells.length === columnCount && cells.every((cell) => tableDividerCellPattern.test(cell));
}

function isClosingFence(line: string, openingFence: string): boolean {
   const closingFence = line.match(/^\s{0,3}(`{3,}|~{3,})\s*$/);
   return Boolean(
      closingFence &&
      closingFence[1][0] === openingFence[0] &&
      closingFence[1].length >= openingFence.length
   );
}

function nextNonEmptyLineIsIndented(lines: string[], lineIndex: number): boolean {
   for (let nextIndex = lineIndex + 1; nextIndex < lines.length; nextIndex += 1) {
      if (!lines[nextIndex].trim()) continue;
      return /^\s{2,}\S/.test(lines[nextIndex]);
   }
   return false;
}

function normalizeLanguage(language: string): string {
   const normalized = language.toLowerCase();
   return languageAliases[normalized] ?? normalized;
}

function CodeBlock({ code, language }: { code: string; language?: string }) {
   const highlightedCode = useMemo(() => {
      if (!language) return null;

      const normalizedLanguage = normalizeLanguage(language);
      if (!hljs.getLanguage(normalizedLanguage)) return null;

      try {
         return hljs.highlight(code, { language: normalizedLanguage, ignoreIllegals: true }).value;
      } catch {
         return null;
      }
   }, [code, language]);

   return (
      <pre className="markdown-code-block overflow-x-auto rounded-md border border-border bg-muted/50 p-3 text-xs leading-5">
         {highlightedCode ? (
            <code
               className="hljs font-mono"
               data-language={language}
               dangerouslySetInnerHTML={{ __html: highlightedCode }}
            />
         ) : (
            <code className="font-mono" data-language={language}>
               {code}
            </code>
         )}
      </pre>
   );
}

const documentHeadingSizes = ['text-xl', 'text-lg', 'text-base'];

// `variant="document"` sizes headings by level, for texts long enough to need the hierarchy.
// `variant="comment"` is smaller, keeps the line breaks of a message, and gives its headings no id
// because they would answer to the outline of the document they comment on.
// `baseUrl` is where the text lives, so its relative links keep working.
export function MarkdownContent({
   content,
   variant = 'compact',
   baseUrl,
}: {
   content: string;
   variant?: 'compact' | 'document' | 'comment';
   baseUrl?: string;
}) {
   // In a document the first level used goes right below the page title, whichever it is.
   const levelShift =
      variant === 'document'
         ? 2 - Math.min(...extractMarkdownHeadings(content).map(({ level }) => level), 6)
         : 1;
   const isComment = variant === 'comment';
   const textSize = isComment ? 'text-sm leading-6' : 'text-[15px] leading-7';
   const lines = content.replace(/\r\n?/g, '\n').split('\n');
   const blocks: ReactNode[] = [];
   const headingOccurrences = new Map<string, number>();
   let paragraph: string[] = [];
   let list: { ordered: boolean; items: string[] } | null = null;

   const flushParagraph = () => {
      if (!paragraph.length) return;
      blocks.push(
         <p
            key={`paragraph-${blocks.length}`}
            className={cn(textSize, isComment && 'whitespace-pre-line')}
         >
            {renderInline(paragraph.join(isComment ? '\n' : ' '), baseUrl)}
         </p>
      );
      paragraph = [];
   };
   const flushList = () => {
      if (!list) return;
      const List = list.ordered ? 'ol' : 'ul';
      const itemOccurrences = new Map<string, number>();
      blocks.push(
         <List
            key={`list-${blocks.length}`}
            className={cn(
               'space-y-1 pl-6 marker:text-muted-foreground',
               textSize,
               list.ordered ? 'list-decimal' : 'list-disc'
            )}
         >
            {list.items.map((item) => {
               const key = nextOccurrenceKey('item', item, itemOccurrences);
               const checked = /^\[[ xX]\]\s+/.test(item);
               const itemText = checked ? item.replace(/^\[[ xX]\]\s+/, '') : item;
               return (
                  <li
                     key={key}
                     className={checked ? 'list-none -ml-5 flex items-start gap-2' : undefined}
                  >
                     {checked && (
                        <span
                           aria-hidden="true"
                           className="mt-1 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border border-muted-foreground/50 text-[10px]"
                        >
                           {item.startsWith('[x]') || item.startsWith('[X]') ? '✓' : ''}
                        </span>
                     )}
                     <span>{renderInline(itemText, baseUrl)}</span>
                  </li>
               );
            })}
         </List>
      );
      list = null;
   };

   for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
      const line = lines[lineIndex];
      const trimmed = line.trim();
      const heading = trimmed.match(/^(#{1,6})\s+(.+)$/);
      const blockquote = trimmed.match(/^>\s?(.*)$/);
      const fencedCode = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
      const listContinuation = Boolean(list && list.items.length && /^\s{2,}\S/.test(line));
      const unordered = trimmed.match(/^[-*+]\s+(.+)$/);
      const ordered = trimmed.match(/^\d+[.)]\s+(.+)$/);
      const tableHeader = parseTableRow(trimmed);
      const hasTable =
         trimmed.includes('|') &&
         lineIndex + 1 < lines.length &&
         isTableDivider(lines[lineIndex + 1], tableHeader.length);

      if (!trimmed) {
         flushParagraph();
         if (!listContinuation && !nextNonEmptyLineIsIndented(lines, lineIndex)) {
            flushList();
         }
      } else if (fencedCode) {
         flushParagraph();
         flushList();

         const codeLines: string[] = [];
         const openingFence = fencedCode[1];
         const language = fencedCode[2].trim().split(/\s+/)[0] || undefined;
         lineIndex += 1;
         while (lineIndex < lines.length && !isClosingFence(lines[lineIndex], openingFence)) {
            codeLines.push(lines[lineIndex]);
            lineIndex += 1;
         }

         blocks.push(
            <CodeBlock
               key={`code-${blocks.length}`}
               code={codeLines.join('\n')}
               language={language}
            />
         );
      } else if (listContinuation && list) {
         list.items[list.items.length - 1] += ` ${trimmed}`;
      } else if (hasTable) {
         flushParagraph();
         flushList();

         const rows: string[][] = [];
         lineIndex += 2;
         while (lineIndex < lines.length && lines[lineIndex].trim().includes('|')) {
            const row = parseTableRow(lines[lineIndex]);
            if (row.length !== tableHeader.length) break;
            rows.push(row);
            lineIndex += 1;
         }
         lineIndex -= 1;

         const headerCellOccurrences = new Map<string, number>();
         const rowOccurrences = new Map<string, number>();

         blocks.push(
            <div key={`table-${blocks.length}`} className="overflow-x-auto">
               <table className="w-full border-collapse text-left text-sm">
                  <thead>
                     <tr className="border-b border-border">
                        {tableHeader.map((cell) => (
                           <th
                              key={nextOccurrenceKey('header-cell', cell, headerCellOccurrences)}
                              className="px-3 py-2 font-semibold first:pl-0"
                           >
                              {renderInline(cell, baseUrl)}
                           </th>
                        ))}
                     </tr>
                  </thead>
                  <tbody>
                     {rows.map((row) => {
                        const rowKey = nextOccurrenceKey('row', row.join('\u0000'), rowOccurrences);
                        const cellOccurrences = new Map<string, number>();
                        return (
                           <tr key={rowKey} className="border-b border-border/60 last:border-0">
                              {row.map((cell) => (
                                 <td
                                    key={nextOccurrenceKey('cell', cell, cellOccurrences)}
                                    className="px-3 py-2 align-top first:pl-0"
                                 >
                                    {renderInline(cell, baseUrl)}
                                 </td>
                              ))}
                           </tr>
                        );
                     })}
                  </tbody>
               </table>
            </div>
         );
      } else if (heading) {
         flushParagraph();
         flushList();
         const Tag = `h${Math.min(heading[1].length + levelShift, 6)}` as ElementType;
         const headingId = getHeadingId(heading[2], headingOccurrences);
         blocks.push(
            <Tag
               key={`heading-${blocks.length}`}
               id={isComment ? undefined : headingId}
               className={cn(
                  'mt-6 scroll-mt-6 text-base font-semibold leading-tight tracking-tight first:mt-0',
                  isComment && 'mt-4 text-sm',
                  variant === 'document' && documentHeadingSizes[heading[1].length - 1],
                  variant === 'document' && heading[1].length < 3 && 'mt-9'
               )}
            >
               {renderInline(heading[2], baseUrl)}
            </Tag>
         );
      } else if (blockquote) {
         flushParagraph();
         flushList();

         const quoteLines = [blockquote[1]];
         while (lineIndex + 1 < lines.length) {
            const nextQuote = lines[lineIndex + 1].match(/^\s{0,3}>\s?(.*)$/);
            if (!nextQuote) break;
            quoteLines.push(nextQuote[1]);
            lineIndex += 1;
         }

         blocks.push(
            <blockquote
               key={`blockquote-${blocks.length}`}
               className="rounded-r-md border-l-2 border-primary/60 bg-primary/[0.04] px-4 py-3 text-muted-foreground"
            >
               <MarkdownContent
                  content={quoteLines.join('\n')}
                  variant={variant}
                  baseUrl={baseUrl}
               />
            </blockquote>
         );
      } else if (unordered || ordered) {
         flushParagraph();
         const isOrdered = Boolean(ordered);
         if (!list || list.ordered !== isOrdered) {
            flushList();
            list = { ordered: isOrdered, items: [] };
         }
         list.items.push((unordered ?? ordered)![1]);
      } else if (/^ {0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
         flushParagraph();
         flushList();
         blocks.push(<hr key={`separator-${blocks.length}`} className="border-border" />);
      } else {
         flushList();
         paragraph.push(trimmed);
      }
   }

   flushParagraph();
   flushList();

   return (
      <div
         className={cn(
            'break-words text-foreground/90',
            isComment ? 'space-y-2 text-sm' : 'space-y-5 text-[15px]'
         )}
      >
         {blocks}
      </div>
   );
}
