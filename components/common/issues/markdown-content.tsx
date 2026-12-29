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
import { useMemo, useRef, useState } from 'react';
import type { ElementType, ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { Token, Tokens } from 'marked';
import { Copy, Hash } from 'lucide-react';
import { ImageViewer, type ViewerImage } from '@/components/common/image-viewer';
import { DocumentChart } from '@/components/common/documents/document-chart';
import { chartNameFromHref } from '@/lib/document-charts';
import { findLinkedDocument, resolveHref, type DocumentLinks } from '@/lib/document-links';
import { copyIssueText } from '@/lib/issue-clipboard';
import { getHeadingId, parseMarkdown, plainText } from '@/lib/markdown-outline';
import { cn } from '@/lib/utils';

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

interface RenderOptions {
   variant: 'compact' | 'document' | 'comment';
   baseUrl?: string;
   documentLinks?: DocumentLinks;
   documentId?: string;
   onOpenImage?: (trigger: HTMLElement) => void;
}

const linkClassName = 'text-primary underline underline-offset-2 dark:text-foreground';

function MarkdownLink({
   href,
   children,
   options: { baseUrl, documentLinks },
}: {
   href: string;
   children: ReactNode;
   options: RenderOptions;
}) {
   if (href.startsWith('#')) {
      return (
         <a href={href} className={linkClassName}>
            {children}
         </a>
      );
   }
   const url = resolveHref(href, baseUrl);
   const linked = findLinkedDocument(url, documentLinks);
   if (linked) {
      return (
         <Link
            to="/docs/$documentId"
            params={{ documentId: linked.documentId }}
            hash={linked.hash || undefined}
            className={linkClassName}
         >
            {children}
         </Link>
      );
   }
   return (
      <a href={url} target="_blank" rel="noreferrer" className={linkClassName}>
         {children}
      </a>
   );
}

function renderInline(tokens: Token[] | undefined, options: RenderOptions): ReactNode[] {
   return (tokens ?? []).map((token, index) => {
      switch (token.type) {
         case 'codespan':
            return (
               <code key={index} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]">
                  {token.text}
               </code>
            );
         case 'strong':
            return <strong key={index}>{renderInline(token.tokens, options)}</strong>;
         case 'em':
            return <em key={index}>{renderInline(token.tokens, options)}</em>;
         case 'del':
            return <del key={index}>{renderInline(token.tokens, options)}</del>;
         case 'br':
            return <br key={index} />;
         case 'link':
            return (
               <MarkdownLink key={index} href={token.href} options={options}>
                  {/* An image inside a link follows the link. */}
                  {renderInline(token.tokens, { ...options, onOpenImage: undefined })}
               </MarkdownLink>
            );
         case 'image': {
            const chart = chartNameFromHref(token.href);
            if (chart) {
               return options.documentId ? (
                  <DocumentChart
                     key={index}
                     documentId={options.documentId}
                     name={chart}
                     title={token.text}
                  />
               ) : (
                  token.text
               );
            }
            const { onOpenImage } = options;
            const image = (
               <img
                  key={index}
                  // GitHub serves the file itself under /raw/, and its page under /blob/.
                  src={resolveHref(token.href, options.baseUrl?.replace('/blob/', '/raw/'))}
                  alt={token.text}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="inline-block h-auto max-w-full rounded-md"
               />
            );
            if (!onOpenImage) return image;
            return (
               <button
                  key={index}
                  type="button"
                  data-expand-image
                  aria-label={`Expand image: ${token.text}`}
                  // A description opens its editor when clicked, wherever the click lands.
                  onClick={(event) => {
                     event.stopPropagation();
                     onOpenImage(event.currentTarget);
                  }}
                  onKeyDown={(event) => event.stopPropagation()}
                  className="inline-block max-w-full cursor-zoom-in rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
               >
                  {image}
               </button>
            );
         }
         case 'html':
            if (/^<br\s*\/?>$/i.test(token.text)) return <br key={index} />;
            return token.text.startsWith('<!--') ? null : token.text;
         // The list item draws its own checkbox.
         case 'checkbox':
            return null;
         default:
            return 'text' in token ? token.text : token.raw;
      }
   });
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
      <div className="group/code relative">
         <pre className="markdown-code-block overflow-x-auto rounded-md bg-muted p-3 text-xs leading-5">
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
         <button
            type="button"
            aria-label="Copy code"
            title="Copy code"
            // A description opens its editor when clicked, wherever the click lands.
            onClick={(event) => {
               event.stopPropagation();
               void copyIssueText(code, 'Code');
            }}
            onKeyDown={(event) => event.stopPropagation()}
            className="absolute top-1.5 right-1.5 inline-flex size-7 items-center justify-center rounded-md bg-muted text-muted-foreground transition-opacity duration-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-fine:opacity-0 pointer-fine:group-hover/code:opacity-100 pointer-fine:focus-visible:opacity-100"
         >
            <Copy className="size-3.5" />
         </button>
      </div>
   );
}

function HeadingLink({ id }: { id: string }) {
   return (
      <button
         type="button"
         aria-label="Copy link to this section"
         title="Copy link to this section"
         onClick={() => {
            const url = new URL(window.location.href);
            url.hash = id;
            void copyIssueText(url.toString(), 'Link');
         }}
         className="ml-1.5 inline-flex size-6 items-center justify-center rounded-md align-middle text-muted-foreground opacity-0 transition-opacity duration-100 group-hover/heading:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
         <Hash className="size-3.5" />
      </button>
   );
}

const documentHeadingSizes = ['text-xl', 'text-lg', 'text-base'];

const alertPattern = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\n|$)/;
const alertColors: Record<string, string> = {
   NOTE: 'text-blue-700 dark:text-blue-400',
   TIP: 'text-green-700 dark:text-green-400',
   IMPORTANT: 'text-violet-700 dark:text-violet-400',
   WARNING: 'text-amber-700 dark:text-amber-400',
   CAUTION: 'text-red-700 dark:text-red-400',
};

function Blockquote({ token, options }: { token: Tokens.Blockquote; options: RenderOptions }) {
   const alert = token.text.match(alertPattern)?.[1];
   const tokens = alert ? parseMarkdown(token.text.replace(alertPattern, '')) : token.tokens;
   return (
      <blockquote className="space-y-3 rounded-md bg-muted/60 px-4 py-3">
         {alert ? (
            <p className={cn('text-sm font-medium', alertColors[alert])}>
               {alert[0] + alert.slice(1).toLowerCase()}
            </p>
         ) : null}
         {renderBlocks(tokens, options)}
      </blockquote>
   );
}

function MarkdownList({ token, options }: { token: Tokens.List; options: RenderOptions }) {
   const List = token.ordered ? 'ol' : 'ul';
   return (
      <List
         start={token.ordered && token.start !== 1 ? Number(token.start) : undefined}
         className={cn(
            'space-y-1 pl-6 marker:text-muted-foreground',
            token.ordered ? 'list-decimal' : 'list-disc'
         )}
      >
         {token.items.map((item, index) => {
            const content = (
               <div className={item.loose ? 'space-y-3' : 'space-y-1'}>
                  {renderBlocks(item.tokens, options)}
               </div>
            );
            if (!item.task) return <li key={index}>{content}</li>;
            return (
               <li key={index} className="-ml-5 flex list-none items-start gap-2">
                  <span
                     role="img"
                     aria-label={item.checked ? 'Done' : 'Pending'}
                     className="mt-[0.4em] inline-flex size-3.5 shrink-0 items-center justify-center rounded border border-muted-foreground/50 text-[10px] leading-none"
                  >
                     {item.checked ? '✓' : ''}
                  </span>
                  <div className="min-w-0 flex-1">{content}</div>
               </li>
            );
         })}
      </List>
   );
}

function MarkdownTable({ token, options }: { token: Tokens.Table; options: RenderOptions }) {
   // A row of screenshots: same width for all, instead of following the length of each heading.
   const isGallery =
      token.rows.length > 0 &&
      token.rows.every((row) =>
         row.every((cell) => cell.tokens.length === 1 && cell.tokens[0].type === 'image')
      );
   return (
      <div className="overflow-x-auto">
         <table
            className={cn(
               'w-full border-collapse text-left text-sm leading-6',
               isGallery && 'table-fixed'
            )}
            style={isGallery ? { minWidth: `${token.header.length * 8.5}rem` } : undefined}
         >
            <thead>
               <tr>
                  {token.header.map((cell, index) => (
                     <th
                        key={index}
                        style={{ textAlign: cell.align ?? undefined }}
                        className="px-3 py-1.5 align-bottom font-semibold first:pl-0"
                     >
                        {renderInline(cell.tokens, options)}
                     </th>
                  ))}
               </tr>
            </thead>
            <tbody>
               {token.rows.map((row, rowIndex) => (
                  <tr key={rowIndex}>
                     {row.map((cell, index) => (
                        <td
                           key={index}
                           style={{ textAlign: cell.align ?? undefined }}
                           className={cn(
                              'px-3 py-1.5 align-top first:pl-0',
                              cell.align === 'right' && 'whitespace-nowrap'
                           )}
                        >
                           {renderInline(cell.tokens, options)}
                        </td>
                     ))}
                  </tr>
               ))}
            </tbody>
         </table>
      </div>
   );
}

// Headings inside quotes and lists are not sections of the text, so they get no anchor.
function renderBlocks(
   tokens: Token[],
   options: RenderOptions,
   sections?: { levelShift: number }
): ReactNode[] {
   const occurrences = new Map<string, number>();
   const isComment = options.variant === 'comment';
   const isDocument = options.variant === 'document';
   return tokens.map((token, index) => {
      switch (token.type) {
         case 'space':
         case 'def':
         case 'checkbox':
            return null;
         case 'heading': {
            const Tag = `h${Math.min(token.depth + (sections?.levelShift ?? 1), 6)}` as ElementType;
            const id =
               sections && !isComment
                  ? getHeadingId(plainText(token.tokens ?? []), occurrences)
                  : undefined;
            return (
               <Tag
                  key={index}
                  id={id}
                  className={cn(
                     'group/heading mt-6 scroll-mt-6 text-base font-semibold leading-tight tracking-tight first:mt-0',
                     isComment && 'mt-4 text-sm',
                     isDocument && documentHeadingSizes[token.depth - 1],
                     isDocument && token.depth < 3 && 'mt-10'
                  )}
               >
                  {renderInline(token.tokens, options)}
                  {id && isDocument ? <HeadingLink id={id} /> : null}
               </Tag>
            );
         }
         case 'code':
            return (
               <CodeBlock
                  key={index}
                  code={token.text}
                  language={token.lang?.trim().split(/\s+/)[0] || undefined}
               />
            );
         case 'list':
            return <MarkdownList key={index} token={token as Tokens.List} options={options} />;
         case 'table':
            return <MarkdownTable key={index} token={token as Tokens.Table} options={options} />;
         case 'blockquote':
            return <Blockquote key={index} token={token as Tokens.Blockquote} options={options} />;
         case 'hr':
            return <hr key={index} className="border-border" />;
         // Raw HTML stays as text: documents come from other places.
         case 'html': {
            const text = token.text.replace(/<!--[^]*?-->/g, '').trim();
            return text ? <p key={index}>{text}</p> : null;
         }
         // The text of a list item without blank lines around it.
         case 'text':
            return (
               <div key={index} className={cn(isComment && 'whitespace-pre-line')}>
                  {token.tokens ? renderInline(token.tokens, options) : token.text}
               </div>
            );
         default:
            return (
               <p key={index} className={cn(isComment && 'whitespace-pre-line')}>
                  {'tokens' in token ? renderInline(token.tokens, options) : token.raw}
               </p>
            );
      }
   });
}

// `variant="document"` sizes headings by level, for texts long enough to need the hierarchy.
// `variant="comment"` is smaller, keeps the line breaks of a message, and gives its headings no id
// because they would answer to the outline of the document they comment on.
// `baseUrl` is where the text lives, so its relative links keep working, and `documentLinks` the
// files that open in Triangle instead. `documentId` is the document whose charts the text places.
export function MarkdownContent({
   content,
   variant = 'compact',
   baseUrl,
   documentLinks,
   documentId,
}: {
   content: string;
   variant?: 'compact' | 'document' | 'comment';
   baseUrl?: string;
   documentLinks?: DocumentLinks;
   documentId?: string;
}) {
   const tokens = useMemo(() => parseMarkdown(content), [content]);
   // In a document the first level used goes right below the page title, whichever it is.
   const levelShift =
      variant === 'document'
         ? 2 - Math.min(...tokens.map((token) => (token.type === 'heading' ? token.depth : 6)), 6)
         : 1;

   const rootRef = useRef<HTMLDivElement>(null);
   const [viewer, setViewer] = useState<{ images: ViewerImage[]; index: number } | null>(null);
   const onOpenImage = (trigger: HTMLElement) => {
      const triggers = [
         ...(rootRef.current?.querySelectorAll<HTMLElement>('[data-expand-image]') ?? []),
      ];
      setViewer({
         images: triggers.map((element) => {
            const image = element.querySelector('img');
            return { src: image?.src ?? '', name: image?.alt ?? '' };
         }),
         index: triggers.indexOf(trigger),
      });
   };

   return (
      <div
         ref={rootRef}
         className={cn(
            'break-words text-foreground/90',
            variant === 'comment'
               ? 'space-y-2 text-sm leading-6'
               : 'space-y-5 text-[15px] leading-7'
         )}
      >
         {renderBlocks(
            tokens,
            { variant, baseUrl, documentLinks, documentId, onOpenImage },
            { levelShift }
         )}
         {viewer ? (
            <ImageViewer
               images={viewer.images}
               initialIndex={viewer.index}
               onClose={() => setViewer(null)}
            />
         ) : null}
      </div>
   );
}
