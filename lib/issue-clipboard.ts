import { toast } from 'sonner';

// Shared clipboard helpers for issue actions across IssueDetail and CommandPalette.
export function buildIssueBranchName(identifier: string, title: string): string {
   const slug = title
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
   const base = identifier.toLowerCase();
   return slug ? `${base}-${slug.slice(0, 48).replace(/-+$/, '')}` : base;
}

export function buildIssueUrl(identifier: string): string {
   if (typeof window === 'undefined') {
      return `/issues/${identifier}`;
   }
   return `${window.location.origin}/issues/${identifier}`;
}

export function buildIssueMarkdown(identifier: string, title: string): string {
   return `[${identifier}: ${title}](${buildIssueUrl(identifier)})`;
}

export async function copyIssueText(value: string, label: string): Promise<void> {
   try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copied`);
   } catch {
      toast.error(`Could not copy ${label.toLowerCase()}`);
   }
}
