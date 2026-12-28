import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { ProjectUpdateAreaMention } from '@/lib/models';
import { normalizeInlineToken } from '@/lib/issue-inline-tokens';
import { InlineLinks } from '@/components/common/inline-links';

const issueIdentifierPattern = /\b([A-Z][A-Z0-9]{1,7}-\d+)\b/g;

function renderTextSegment(
   text: string,
   keyPrefix: string,
   linkIssues: boolean,
   allowedProjectKeys?: Set<string>
): ReactNode[] {
   if (!linkIssues || !text) {
      return [<InlineLinks key={keyPrefix} text={text} interactive={false} />];
   }

   const nodes: ReactNode[] = [];
   let lastIndex = 0;
   for (const match of text.matchAll(issueIdentifierPattern)) {
      const index = match.index ?? 0;
      const identifier = match[1];
      const prefix = identifier.split('-')[0];
      if (allowedProjectKeys && !allowedProjectKeys.has(prefix)) continue;
      if (index > lastIndex) {
         nodes.push(
            <InlineLinks key={`${keyPrefix}-${lastIndex}`} text={text.slice(lastIndex, index)} />
         );
      }
      nodes.push(
         <Link
            key={`${keyPrefix}-${identifier}-${index}`}
            to="/issues/$issueIdentifier"
            params={{ issueIdentifier: identifier }}
            className="mx-0.5 inline-flex items-center rounded bg-muted/75 px-1.5 py-0.5 align-baseline font-mono text-xs font-medium text-foreground transition-colors hover:bg-muted"
         >
            {identifier}
         </Link>
      );
      lastIndex = index + identifier.length;
   }
   if (lastIndex < text.length) {
      nodes.push(<InlineLinks key={`${keyPrefix}-${lastIndex}`} text={text.slice(lastIndex)} />);
   }
   return nodes;
}

export function ProjectUpdateMentionText({
   body,
   mentions,
   linkIssues = false,
   projectKeys,
}: {
   body: string;
   mentions: ProjectUpdateAreaMention[];
   linkIssues?: boolean;
   projectKeys?: string[];
}) {
   const allowedProjectKeys = projectKeys ? new Set(projectKeys) : undefined;
   const sorted = mentions
      .filter((mention) => mention.start >= 0 && mention.end <= body.length)
      .toSorted((a, b) => a.start - b.start);
   const parts: ReactNode[] = [];
   let cursor = 0;
   for (const mention of sorted) {
      if (mention.start < cursor) continue;
      parts.push(
         ...renderTextSegment(
            body.slice(cursor, mention.start),
            `seg-${cursor}`,
            linkIssues,
            allowedProjectKeys
         )
      );
      parts.push(
         <span
            key={`${mention.areaId}-${mention.start}`}
            style={{ color: mention.color }}
            className="font-medium"
         >
            @{normalizeInlineToken(mention.name)}
         </span>
      );
      cursor = mention.end;
   }
   parts.push(
      ...renderTextSegment(body.slice(cursor), `seg-end-${cursor}`, linkIssues, allowedProjectKeys)
   );
   return <>{parts}</>;
}
