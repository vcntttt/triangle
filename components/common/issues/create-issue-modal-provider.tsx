'use client';

import { CreateNewIssue } from '@/components/layout/sidebar/create-new-issue';
import { useCreateIssueStore } from '@/store/create-issue-store';

export function CreateIssueModalProvider() {
   const isOpen = useCreateIssueStore((state) => state.isOpen);

   if (!isOpen) {
      return null;
   }

   return (
      <div className="hidden">
         <CreateNewIssue />
      </div>
   );
}
