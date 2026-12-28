import type { ReactNode } from 'react';

const linkPattern = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;

// Plain text whose [label](url) links are clickable. Set interactive to false inside another link.
export function InlineLinks({ text, interactive = true }: { text: string; interactive?: boolean }) {
   const nodes: ReactNode[] = [];
   let lastIndex = 0;
   for (const match of text.matchAll(linkPattern)) {
      const [source, label, href] = match;
      nodes.push(text.slice(lastIndex, match.index));
      nodes.push(
         interactive ? (
            <a
               key={match.index}
               href={href}
               target="_blank"
               rel="noreferrer"
               className="underline underline-offset-2 transition-colors hover:text-muted-foreground"
            >
               {label}
            </a>
         ) : (
            label
         )
      );
      lastIndex = match.index + source.length;
   }
   nodes.push(text.slice(lastIndex));
   return <>{nodes}</>;
}
