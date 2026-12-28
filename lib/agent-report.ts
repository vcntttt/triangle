// Pure text rules for agent reports, shared by the Convex mutation and its tests.

// Chile is UTC-3 or UTC-4; the one-hour doubt only matters around midnight.
const santiagoDate = (now: number) => new Date(now - 4 * 60 * 60 * 1000);

// Monday of the current week as YYYY-MM-DD: the key that groups a week of reports.
export function reportWeek(now: number): string {
   const date = santiagoDate(now);
   date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
   return date.toISOString().slice(0, 10);
}

function linkLabel(url: URL): string {
   const [, kind, id] = /\/(pull|commit|issues)\/(\w+)/.exec(url.pathname) ?? [];
   if (kind === 'pull') return `PR #${id}`;
   if (kind === 'commit') return id.slice(0, 7);
   if (kind === 'issues') return `#${id}`;
   return url.hostname;
}

// One paragraph with its links at the end, so every report reads as a single line.
export function reportText(summary: string, links: string[] = []): string {
   const text = summary.trim().replace(/\s*\n\s*/g, ' ');
   if (!text) throw new Error('Summary is required.');
   const rendered = links.map((link) => {
      if (!/^https?:\/\/\S+$/.test(link)) {
         throw new Error(`Link must be an absolute http(s) URL: ${link}`);
      }
      const url = new URL(link);
      return `[${linkLabel(url)}](${url})`;
   });
   return rendered.length > 0 ? `${text} (${rendered.join(', ')})` : text;
}

// Appends the report to the week's text; repeating the same report leaves it unchanged.
export function appendReport(body: string, text: string, now: number): string {
   const date = santiagoDate(now);
   const line = `${date.getUTCDate()}/${date.getUTCMonth() + 1}: ${text}`;
   if (body.split('\n').includes(line)) return body;
   return body ? `${body}\n${line}` : line;
}
