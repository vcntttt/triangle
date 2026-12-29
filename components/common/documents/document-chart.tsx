'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { buildChartPage, CHART_HEIGHT_MESSAGE, CHART_THEME_VARIABLES } from '@/lib/document-charts';
import { documentChartQuery } from '@/src/data/documents';

// The frame cannot load the fonts of the page, so they travel inside it.
const chartFontsQuery = queryOptions({
   queryKey: ['chart-fonts'],
   staleTime: Infinity,
   retry: false,
   queryFn: async () => {
      const [regular, semibold] = await Promise.all([
         import('@fontsource/inter/files/inter-latin-400-normal.woff2?inline'),
         import('@fontsource/inter/files/inter-latin-600-normal.woff2?inline'),
      ]);
      const face = (weight: string, url: string) =>
         `@font-face{font-family:Inter;font-weight:${weight};src:url(${url}) format('woff2')}`;
      return face('400', regular.default) + face('600 700', semibold.default);
   },
});

const INITIAL_HEIGHT = 320;
const MAX_HEIGHT = 4000;

function subscribeToTheme(onChange: () => void) {
   const observer = new MutationObserver(onChange);
   observer.observe(document.documentElement, { attributes: true });
   return () => observer.disconnect();
}

function readThemeCss() {
   const styles = getComputedStyle(document.documentElement);
   const variables = CHART_THEME_VARIABLES.map(
      (name) => `${name}:${styles.getPropertyValue(name).trim()}`
   );
   // Documents are read over the container color, not over the page background.
   variables.push(`--background:${styles.getPropertyValue('--container').trim()}`);
   const scheme = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
   return `:root{color-scheme:${scheme};${variables.join(';')}}`;
}

// An interactive page an agent attached to the document. It is untrusted code: the frame gives it
// scripts and nothing else. Spans, because Markdown puts images inside paragraphs.
export function DocumentChart({
   documentId,
   name,
   title,
}: {
   documentId: string;
   name: string;
   title: string;
}) {
   const { data: html, isPending } = useQuery(documentChartQuery(documentId, name));
   const fonts = useQuery(chartFontsQuery);
   const fontCss = fonts.isPending ? null : (fonts.data ?? '');
   const themeCss = useSyncExternalStore(subscribeToTheme, readThemeCss, () => null);
   const page = useMemo(
      () =>
         html && themeCss && fontCss !== null ? buildChartPage(html, fontCss + themeCss) : null,
      [html, themeCss, fontCss]
   );
   const frameRef = useRef<HTMLIFrameElement>(null);
   const [height, setHeight] = useState(INITIAL_HEIGHT);

   useEffect(() => {
      const onMessage = ({ source, data }: MessageEvent) => {
         const frame = frameRef.current;
         if (!frame || source !== frame.contentWindow || data?.type !== CHART_HEIGHT_MESSAGE)
            return;
         if (data.width !== frame.clientWidth || !Number.isFinite(data.height)) return;
         setHeight(Math.min(Math.max(data.height, 1), MAX_HEIGHT));
      };
      window.addEventListener('message', onMessage);
      return () => window.removeEventListener('message', onMessage);
   }, []);

   if (!isPending && !html) {
      return (
         <span className="text-sm text-muted-foreground">Chart not found: {title || name}</span>
      );
   }
   if (!page) {
      return (
         <span
            role="status"
            aria-label={`Loading chart: ${title || name}`}
            className="block rounded-md bg-muted/40"
            style={{ height }}
         />
      );
   }
   return (
      <iframe
         ref={frameRef}
         title={title || name}
         srcDoc={page}
         sandbox="allow-scripts"
         className="block w-full"
         style={{ height }}
      />
   );
}
