'use client';

import {
   useCallback,
   useEffect,
   useLayoutEffect,
   useRef,
   useState,
   type KeyboardEvent,
   type PointerEvent,
} from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, X } from 'lucide-react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Dialog, DialogClose, DialogOverlay, DialogPortal } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

export interface ViewerImage {
   src: string;
   name: string;
}

const maxZoom = 8;
const panStep = 40;

const readWindowSize = () => ({ width: window.innerWidth, height: window.innerHeight });

// Fits the image to the window. Click or Enter toggles zoom, the wheel zooms at the pointer, and
// dragging or the arrows move around. It behaves like the image viewer of T3 Code.
function ZoomableImage({ image, onError }: { image: ViewerImage; onError: () => void }) {
   const viewportRef = useRef<HTMLDivElement>(null);
   const [natural, setNatural] = useState({ width: 0, height: 0 });
   const [windowSize, setWindowSize] = useState(readWindowSize);
   const [zoom, setZoom] = useState(1);
   const zoomRef = useRef(1);
   // The point of the image that has to stay under the pointer once the new size is drawn.
   const anchorRef = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
   const dragRef = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
   const draggedRef = useRef(false);
   const [isDragging, setIsDragging] = useState(false);

   const maxWidth = windowSize.width * 0.92 - (windowSize.width >= 640 ? 96 : 0);
   const maxHeight = Math.max(1, Math.min(windowSize.height * 0.86, windowSize.height - 160));
   const fit = Math.min(1, maxWidth / (natural.width || 1), maxHeight / (natural.height || 1));
   const size = natural.width
      ? { width: natural.width * fit * zoom, height: natural.height * fit * zoom }
      : undefined;

   const changeZoom = useCallback((next: number, point?: { x: number; y: number }) => {
      const viewport = viewportRef.current;
      const previous = zoomRef.current;
      const clamped = Math.min(maxZoom, Math.max(1, next));
      if (!viewport || previous === clamped) return;
      const bounds = viewport.getBoundingClientRect();
      const x = point ? point.x - bounds.left : viewport.clientWidth / 2;
      const y = point ? point.y - bounds.top : viewport.clientHeight / 2;
      anchorRef.current = {
         x: (viewport.scrollLeft + x) / previous,
         y: (viewport.scrollTop + y) / previous,
         left: bounds.left + x,
         top: bounds.top + y,
      };
      zoomRef.current = clamped;
      setZoom(clamped);
   }, []);

   useLayoutEffect(() => {
      const viewport = viewportRef.current;
      const anchor = anchorRef.current;
      if (!viewport || !anchor) return;
      const bounds = viewport.getBoundingClientRect();
      viewport.scrollLeft = anchor.x * zoom - (anchor.left - bounds.left);
      viewport.scrollTop = anchor.y * zoom - (anchor.top - bounds.top);
      anchorRef.current = null;
   }, [zoom]);

   useEffect(() => {
      const resize = () => {
         setWindowSize(readWindowSize());
         changeZoom(1);
      };
      window.addEventListener('resize', resize);
      return () => window.removeEventListener('resize', resize);
   }, [changeZoom]);

   // Walking with the arrows replaces the image that had the focus; a button that has it keeps it.
   useEffect(() => {
      if (!document.activeElement?.closest('button, a')) viewportRef.current?.focus();
   }, []);

   // React listens to the wheel passively, which would leave the page scrolling behind.
   useEffect(() => {
      const viewport = viewportRef.current;
      if (!viewport) return;
      const wheel = (event: WheelEvent) => {
         if (event.deltaY === 0) return;
         event.preventDefault();
         const unit = [1, 16, viewport.clientHeight][event.deltaMode] ?? 1;
         const speed = event.ctrlKey ? 0.01 : 0.002;
         changeZoom(zoomRef.current * Math.exp(-event.deltaY * unit * speed), {
            x: event.clientX,
            y: event.clientY,
         });
      };
      viewport.addEventListener('wheel', wheel, { passive: false });
      return () => viewport.removeEventListener('wheel', wheel);
   }, [changeZoom]);

   const toggleZoom = (point?: { x: number; y: number }) =>
      changeZoom(zoomRef.current > 1 ? 1 : 2, point);

   const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const viewport = event.currentTarget;
      const canPanAcross = viewport.scrollWidth > viewport.clientWidth;
      const isZoomed = zoomRef.current > 1;
      if (event.key === 'Enter' || event.key === ' ') {
         if (!event.repeat) toggleZoom();
      } else if (event.key === '+' || event.key === '=') changeZoom(zoomRef.current * 1.5);
      else if (event.key === '-') changeZoom(zoomRef.current / 1.5);
      else if (event.key === '0') changeZoom(1);
      else if (isZoomed && event.key === 'ArrowUp') viewport.scrollTop -= panStep;
      else if (isZoomed && event.key === 'ArrowDown') viewport.scrollTop += panStep;
      else if (isZoomed && canPanAcross && event.key === 'ArrowLeft')
         viewport.scrollLeft -= panStep;
      else if (isZoomed && canPanAcross && event.key === 'ArrowRight')
         viewport.scrollLeft += panStep;
      else return;
      event.preventDefault();
   };

   const startDrag = (event: PointerEvent<HTMLDivElement>) => {
      draggedRef.current = false;
      // A finger already scrolls the image by itself.
      if (event.pointerType !== 'mouse' || event.button !== 0 || zoomRef.current <= 1) return;
      const viewport = event.currentTarget;
      dragRef.current = {
         x: event.clientX,
         y: event.clientY,
         left: viewport.scrollLeft,
         top: viewport.scrollTop,
      };
      viewport.setPointerCapture(event.pointerId);
      setIsDragging(true);
   };

   const drag = (event: PointerEvent<HTMLDivElement>) => {
      const start = dragRef.current;
      if (!start) return;
      const x = event.clientX - start.x;
      const y = event.clientY - start.y;
      if (Math.hypot(x, y) > 4) draggedRef.current = true;
      event.currentTarget.scrollLeft = start.left - x;
      event.currentTarget.scrollTop = start.top - y;
   };

   const stopDrag = () => {
      dragRef.current = null;
      setIsDragging(false);
   };

   return (
      <>
         <div
            ref={viewportRef}
            role="application"
            aria-label={`${image.name || 'Image'}, zoomable`}
            aria-description="Click or press Enter to zoom, scroll to zoom in and out, drag to move, 0 to fit."
            tabIndex={0}
            data-autofocus
            style={{ ...size, maxWidth, maxHeight }}
            className={cn(
               'overflow-auto overscroll-contain rounded-lg shadow-2xl outline-none [scrollbar-width:none] focus-visible:ring-2 focus-visible:ring-white/60',
               zoom === 1 ? 'cursor-zoom-in' : isDragging ? 'cursor-grabbing' : 'cursor-grab'
            )}
            onClick={(event) => {
               // Letting go of a drag also clicks.
               if (draggedRef.current || event.detail > 1) return;
               toggleZoom({ x: event.clientX, y: event.clientY });
            }}
            onKeyDown={handleKeyDown}
            onPointerDown={startDrag}
            onPointerMove={drag}
            onLostPointerCapture={stopDrag}
         >
            <img
               src={image.src}
               alt={image.name}
               draggable={false}
               referrerPolicy="no-referrer"
               style={size ?? { maxWidth, maxHeight }}
               className="block max-w-none select-none"
               onLoad={(event) =>
                  setNatural({
                     width: event.currentTarget.naturalWidth,
                     height: event.currentTarget.naturalHeight,
                  })
               }
               onError={onError}
            />
         </div>
         <span className="sr-only" aria-live="polite">
            {Math.round(zoom * 100)}% zoom
         </span>
      </>
   );
}

const controlClassName =
   'absolute z-10 inline-flex size-9 items-center justify-center rounded-full bg-black/50 text-white/80 transition-colors duration-100 hover:bg-black/80 hover:text-white focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:outline-none';

// Mount it with the images around the one that was clicked: the arrows walk through them.
export function ImageViewer({
   images,
   initialIndex,
   onClose,
}: {
   images: ViewerImage[];
   initialIndex: number;
   onClose: () => void;
}) {
   const [index, setIndex] = useState(initialIndex);
   const [failedSrc, setFailedSrc] = useState<string | null>(null);
   const [opener] = useState(() => document.activeElement as HTMLElement | null);
   const image = images[index];
   const hasSeveral = images.length > 1;
   const move = (step: number) =>
      setIndex((current) => (current + step + images.length) % images.length);

   if (!image) return null;
   return (
      <Dialog open onOpenChange={(open) => !open && onClose()}>
         <DialogPortal>
            <DialogOverlay className="bg-black/85" />
            <DialogPrimitive.Content
               aria-describedby={undefined}
               className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 outline-none"
               onOpenAutoFocus={(event) => {
                  event.preventDefault();
                  const content = event.currentTarget as HTMLElement;
                  content.querySelector<HTMLElement>('[data-autofocus]')?.focus();
               }}
               onCloseAutoFocus={(event) => {
                  event.preventDefault();
                  opener?.focus({ preventScroll: true });
               }}
               // React bubbles through the portal: whatever holds the image must not react to this.
               onClick={(event) => {
                  event.stopPropagation();
                  if (event.target === event.currentTarget) onClose();
               }}
               onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.defaultPrevented || !hasSeveral) return;
                  if (event.key === 'ArrowLeft') move(-1);
                  if (event.key === 'ArrowRight') move(1);
               }}
            >
               <DialogPrimitive.Title className="sr-only">
                  {image.name || 'Image'}
               </DialogPrimitive.Title>
               {failedSrc === image.src ? (
                  <p role="alert" className="text-sm text-white/80">
                     This image could not be loaded.
                  </p>
               ) : (
                  <ZoomableImage
                     key={`${index}:${image.src}`}
                     image={image}
                     onError={() => setFailedSrc(image.src)}
                  />
               )}
               <div className="flex max-w-[92vw] items-center gap-3 px-12 text-xs text-white/80 sm:px-0">
                  <span className="truncate" aria-live="polite">
                     {image.name}
                     {hasSeveral ? ` (${index + 1}/${images.length})` : null}
                  </span>
                  <a
                     href={image.src}
                     target="_blank"
                     rel="noreferrer"
                     className="inline-flex shrink-0 items-center gap-0.5 rounded-sm hover:text-white focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:outline-none"
                  >
                     Open original
                     <ArrowUpRight className="size-3" />
                  </a>
               </div>
               <DialogClose aria-label="Close" className={cn(controlClassName, 'top-3 right-3')}>
                  <X className="size-4" />
               </DialogClose>
               {hasSeveral ? (
                  <>
                     <button
                        type="button"
                        aria-label="Previous image"
                        onClick={() => move(-1)}
                        className={cn(
                           controlClassName,
                           'bottom-3 left-3 sm:top-1/2 sm:bottom-auto sm:-translate-y-1/2'
                        )}
                     >
                        <ChevronLeft className="size-5" />
                     </button>
                     <button
                        type="button"
                        aria-label="Next image"
                        onClick={() => move(1)}
                        className={cn(
                           controlClassName,
                           'right-3 bottom-3 sm:top-1/2 sm:bottom-auto sm:-translate-y-1/2'
                        )}
                     >
                        <ChevronRight className="size-5" />
                     </button>
                  </>
               ) : null}
            </DialogPrimitive.Content>
         </DialogPortal>
      </Dialog>
   );
}
