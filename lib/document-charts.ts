import { MAX_DOCUMENT_BYTES } from './document-markdown';

export const CHART_HEIGHT_MESSAGE = 'triangle-chart-height';

const CHART_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// A document places a chart with an image line: `![What it shows](chart:name)`.
export function chartNameFromHref(href: string) {
   const name = href.startsWith('chart:') ? href.slice('chart:'.length) : null;
   return name && CHART_NAME.test(name) ? name : null;
}

export function assertValidChart(chart: { name: string; html: string }, body: string) {
   if (!CHART_NAME.test(chart.name)) {
      throw new Error(`Chart name "${chart.name}" must use lowercase letters, digits and hyphens.`);
   }
   if (new TextEncoder().encode(chart.html).length > MAX_DOCUMENT_BYTES) {
      throw new Error(`Chart "${chart.name}" is over 900 KB.`);
   }
   if (!body.includes(`](chart:${chart.name})`)) {
      throw new Error(`Place the chart in the body with ![What it shows](chart:${chart.name}).`);
   }
}

// The names T3 Code gives its charts, so the same file follows the theme in both places.
export const CHART_THEME_VARIABLES = [
   '--foreground',
   '--muted',
   '--muted-foreground',
   '--card',
   '--card-foreground',
   '--border',
   '--ring',
   '--primary',
   '--primary-foreground',
   '--accent',
   '--accent-foreground',
   '--destructive',
   '--chart-1',
   '--chart-2',
   '--chart-3',
   '--chart-4',
   '--chart-5',
   '--font-sans',
   '--font-mono',
];

// The browser does not run observers in a frame that is off screen, so it also measures after
// loading: otherwise the text would jump when the reader reaches the chart. The first measures can
// come before the frame has its width, which goes along so the page can discard them.
const REPORT_HEIGHT = `{const report=()=>parent.postMessage({type:'${CHART_HEIGHT_MESSAGE}',width:innerWidth,height:Math.ceil(document.documentElement.getBoundingClientRect().height)},'*');addEventListener('load',()=>[0,100,400,1200].forEach((delay)=>setTimeout(report,delay)));new ResizeObserver(report).observe(document.documentElement)}`;

// The policy comes first so it governs everything in the file: inline code runs, nothing loads
// from the network. The frame also has an opaque origin, out of reach of the session.
export function buildChartPage(html: string, themeCss: string) {
   return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${themeCss}html{color:var(--foreground);font-family:var(--font-sans);font-size:14px;line-height:1.5;overflow-y:hidden}body{margin:0}html,body{background:transparent!important}:focus-visible{outline:2px solid var(--ring);outline-offset:-2px}</style><script>${REPORT_HEIGHT}</script>${html}`;
}
