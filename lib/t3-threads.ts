// Where each T3 Code environment serves its web app.
const environmentOrigins: Record<string, string> = {
   '8153a5f9-33c5-47d1-8baf-3f6d8d7ded05': 'https://vrhome.tailf8b14c.ts.net',
   'af421be3-3307-441a-b4db-912550d83029': 'https://caburgua.tailf8b14c.ts.net:10050',
};

// Turns t3-thread://v2/<environment>/<thread> into a web address, or null if nothing serves it.
// The ids of launched and delegated threads carry «:» and a literal «%3A», so they need encoding.
export function threadUrl(link: string | undefined) {
   const [, environment, thread] = link?.match(/^t3-thread:\/\/v2\/([\w-]+)\/([^/?#\s]+)$/) ?? [];
   const origin = environment && environmentOrigins[environment];
   return origin ? `${origin}/${environment}/${encodeURIComponent(thread)}` : null;
}
