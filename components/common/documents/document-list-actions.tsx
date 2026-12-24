'use client';

import { useRef } from 'react';
import { Link } from '@tanstack/react-router';
import { Plus, Search, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { usePendingAction } from '@/hooks/use-pending-action';
import { splitLeadingTitle } from '@/lib/document-markdown';
import { useDocumentCommands } from '@/src/data/documents';

export function DocumentListActions({
   projectId,
   query,
   onQueryChange,
}: {
   projectId?: string;
   query: string;
   onQueryChange: (query: string) => void;
}) {
   const { createDocument } = useDocumentCommands();
   const fileInputRef = useRef<HTMLInputElement>(null);
   const [isImporting, runImport] = usePendingAction();

   const importFiles = (files: File[]) =>
      runImport(async () => {
         const results = await Promise.allSettled(
            files.map(async (file) => {
               const { title, body } = splitLeadingTitle(await file.text());
               await createDocument({
                  title: title ?? file.name.replace(/\.(md|markdown)$/i, ''),
                  body,
                  projectId,
               });
            })
         );
         const failed = files.filter((_, index) => results[index].status === 'rejected');
         const imported = files.length - failed.length;
         if (imported > 0) {
            toast.success(imported === 1 ? 'Document imported' : `${imported} documents imported`);
         }
         if (failed.length > 0) {
            toast.error(`Could not import ${failed.map((file) => file.name).join(', ')}`);
         }
      });

   return (
      <div className="flex min-w-0 flex-wrap items-center gap-2">
         <div className="relative min-w-40 flex-1 basis-full sm:basis-0">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
               type="search"
               value={query}
               onChange={(event) => onQueryChange(event.target.value)}
               placeholder="Search documents…"
               aria-label="Search documents"
               className="h-8 pl-8 text-sm"
            />
         </div>
         <input
            ref={fileInputRef}
            type="file"
            accept=".md,.markdown,text/markdown"
            multiple
            className="hidden"
            aria-label="Markdown files to import"
            onChange={(event) => {
               const files = [...(event.target.files ?? [])];
               event.target.value = '';
               if (files.length > 0) void importFiles(files);
            }}
         />
         <Button
            size="sm"
            variant="ghost"
            disabled={isImporting}
            onClick={() => fileInputRef.current?.click()}
         >
            <Upload className="size-3.5" /> Import
         </Button>
         <Button size="sm" asChild>
            <Link to="/docs/new" search={{ project: projectId }}>
               <Plus className="size-3.5" /> New document
            </Link>
         </Button>
      </div>
   );
}
