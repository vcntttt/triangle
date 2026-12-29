import React from 'react';
import { cn } from '@/lib/utils';

interface MainLayoutProps {
   children: React.ReactNode;
   header?: React.ReactNode;
   headersNumber?: 1 | 2;
}

const isEmptyHeader = (header: React.ReactNode | undefined): boolean => {
   if (!header) return true;

   if (React.isValidElement(header) && header.type === React.Fragment) {
      const props = header.props as { children?: React.ReactNode };

      if (!props.children) return true;

      if (Array.isArray(props.children) && props.children.length === 0) {
         return true;
      }
   }

   return false;
};

const height = {
   1: 'h-[calc(100svh-40px)] md:h-[calc(100svh-56px)]',
   2: 'h-[calc(100svh-80px)] md:h-[calc(100svh-96px)]',
};

export default function MainLayout({ children, header, headersNumber = 2 }: MainLayoutProps) {
   return (
      <div className="h-svh w-full overflow-hidden bg-sidebar md:p-2 md:pl-0">
         <div className="@container/main flex h-full w-full flex-col items-center justify-start overflow-hidden bg-container md:rounded-xl md:border md:border-border md:shadow-[0_0.5px_1px_1px_rgba(0,0,0,0.3)]">
            {header}
            <div
               className={cn(
                  'overflow-auto w-full',
                  isEmptyHeader(header) ? 'h-full' : height[headersNumber as keyof typeof height]
               )}
            >
               {children}
            </div>
         </div>
      </div>
   );
}
