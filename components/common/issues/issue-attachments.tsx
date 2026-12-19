'use client';

import { useState, type RefObject } from 'react';
import { Download, FileText, Paperclip, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export interface IssueAttachmentItem {
   id: string;
   fileName: string;
   contentType: string;
   size: number;
   url: string | null;
   createdAt: string;
}

function formatFileSize(bytes: number): string {
   if (bytes < 1024) return `${bytes} B`;
   if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
   return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isImageType(contentType: string): boolean {
   return contentType.startsWith('image/');
}

// Displays issue attachments stored in Convex Storage with image preview,
// file download, and deletion. Drag-and-drop is handled by IssueDetail so the
// first attachment can also be dropped when this list is empty.
export function IssueAttachments({
   attachments,
   uploading,
   fileInputRef,
   onFilesSelected,
   onDelete,
}: {
   attachments: IssueAttachmentItem[];
   uploading: boolean;
   fileInputRef: RefObject<HTMLInputElement | null>;
   onFilesSelected: (files: FileList | File[]) => void;
   onDelete: (attachmentId: string) => void;
}) {
   const [previewAttachment, setPreviewAttachment] = useState<IssueAttachmentItem | null>(null);

   const imageAttachments = attachments.filter(
      (item) => isImageType(item.contentType) && item.url !== null
   );
   const fileAttachments = attachments.filter(
      (item) => !isImageType(item.contentType) || item.url === null
   );

   if (attachments.length === 0 && !uploading) {
      return (
         <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(event) => {
               if (event.target.files && event.target.files.length > 0) {
                  onFilesSelected(event.target.files);
                  event.target.value = '';
               }
            }}
         />
      );
   }

   return (
      <section className="space-y-3">
         <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(event) => {
               if (event.target.files && event.target.files.length > 0) {
                  onFilesSelected(event.target.files);
                  event.target.value = '';
               }
            }}
         />

         <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">
               <Paperclip className="-mt-0.5 mr-1 inline-block size-3.5" />
               Attachments
               {attachments.length > 0 ? (
                  <span className="text-muted-foreground/70"> ({attachments.length})</span>
               ) : null}
               {uploading ? <span className="ml-2 text-muted-foreground">Uploading...</span> : null}
            </span>
            <Button
               type="button"
               variant="ghost"
               size="xs"
               className="h-6 text-xs text-muted-foreground hover:text-foreground"
               disabled={uploading}
               onClick={() => fileInputRef.current?.click()}
            >
               Add file
            </Button>
         </div>

         {imageAttachments.length > 0 ? (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
               {imageAttachments.map((attachment) => (
                  <div
                     key={attachment.id}
                     className="group relative overflow-hidden rounded-lg bg-muted/40"
                  >
                     <button
                        type="button"
                        className="block aspect-video w-full overflow-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        onClick={() => setPreviewAttachment(attachment)}
                     >
                        <img
                           src={attachment.url ?? ''}
                           alt={attachment.fileName}
                           className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-[1.02]"
                           loading="lazy"
                        />
                     </button>
                     <div className="flex items-center justify-between gap-1.5 px-2 py-1.5 text-xs">
                        <span className="min-w-0 truncate text-foreground">
                           {attachment.fileName}
                        </span>
                        <div className="flex shrink-0 items-center gap-0.5">
                           {attachment.url ? (
                              <a
                                 href={attachment.url}
                                 target="_blank"
                                 rel="noreferrer"
                                 download={attachment.fileName}
                                 className="inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                                 aria-label={`Download ${attachment.fileName}`}
                                 title="Download"
                              >
                                 <Download className="size-3.5" />
                              </a>
                           ) : null}
                           <button
                              type="button"
                              onClick={() => onDelete(attachment.id)}
                              className="inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-destructive"
                              aria-label={`Delete ${attachment.fileName}`}
                              title="Delete attachment"
                           >
                              <Trash2 className="size-3.5" />
                           </button>
                        </div>
                     </div>
                  </div>
               ))}
            </div>
         ) : null}

         {fileAttachments.length > 0 ? (
            <div className="space-y-1">
               {fileAttachments.map((attachment) => (
                  <div
                     key={attachment.id}
                     className="flex items-center justify-between gap-2 rounded-md bg-muted/35 px-2.5 py-1.5 text-xs transition-colors hover:bg-muted/60"
                  >
                     <div className="flex min-w-0 items-center gap-2">
                        <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className="truncate font-medium text-foreground">
                           {attachment.fileName}
                        </span>
                        <span className="shrink-0 text-muted-foreground tabular-nums">
                           {formatFileSize(attachment.size)}
                        </span>
                     </div>
                     <div className="flex shrink-0 items-center gap-0.5">
                        {attachment.url ? (
                           <a
                              href={attachment.url}
                              target="_blank"
                              rel="noreferrer"
                              download={attachment.fileName}
                              className="inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                              aria-label={`Download ${attachment.fileName}`}
                              title="Download"
                           >
                              <Download className="size-3.5" />
                           </a>
                        ) : null}
                        <button
                           type="button"
                           onClick={() => onDelete(attachment.id)}
                           className="inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-destructive"
                           aria-label={`Delete ${attachment.fileName}`}
                           title="Delete attachment"
                        >
                           <Trash2 className="size-3.5" />
                        </button>
                     </div>
                  </div>
               ))}
            </div>
         ) : null}

         <Dialog
            open={previewAttachment !== null}
            onOpenChange={(open) => {
               if (!open) setPreviewAttachment(null);
            }}
         >
            <DialogContent className="sm:max-w-4xl">
               <DialogHeader>
                  <DialogTitle className="truncate text-sm font-medium">
                     {previewAttachment?.fileName}
                  </DialogTitle>
               </DialogHeader>
               {previewAttachment?.url ? (
                  <div className="flex flex-col gap-3">
                     <img
                        src={previewAttachment.url}
                        alt={previewAttachment.fileName}
                        className="max-h-[75vh] w-full rounded-md bg-muted/30 object-contain"
                     />
                     <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span>{formatFileSize(previewAttachment.size)}</span>
                        <Button variant="outline" size="xs" asChild>
                           <a
                              href={previewAttachment.url}
                              target="_blank"
                              rel="noreferrer"
                              download={previewAttachment.fileName}
                           >
                              <Download className="size-3.5" />
                              Open / Download
                           </a>
                        </Button>
                     </div>
                  </div>
               ) : null}
            </DialogContent>
         </Dialog>
      </section>
   );
}
