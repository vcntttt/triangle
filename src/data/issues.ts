import { convexQuery } from '@convex-dev/react-query';
import { queryOptions } from '@tanstack/react-query';
import type { FunctionReturnType } from 'convex/server';
import { useMutation } from 'convex/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { hydrateIssueList } from '@/lib/issue-wire';
import { asConvexId } from './id-guard';

export interface IssuesPageArgs {
   projectId?: Id<'projects'> | string | null;
}

type IssuesPageWire = FunctionReturnType<typeof api.issues.page>;
type MyWorkWire = FunctionReturnType<typeof api.issues.myWork>;

export function issuesPageQuery(args: IssuesPageArgs = {}) {
   return queryOptions({
      ...convexQuery(api.issues.page, {
         projectId: asConvexId(args.projectId ?? undefined),
      }),
      select: (data: IssuesPageWire) => ({
         ...data,
         issues: hydrateIssueList(data),
      }),
   });
}

export function myWorkQuery(tab: 'assigned' | 'activity') {
   return queryOptions({
      ...convexQuery(api.issues.myWork, { tab }),
      select: (data: MyWorkWire) => ({
         ...data,
         issues: hydrateIssueList(data),
      }),
   });
}

export function globalIssueSearchQuery(query: string) {
   return convexQuery(api.issues.globalSearch, { query });
}

export function issueDetailQuery(issueIdentifier: string) {
   return convexQuery(api.issues.detail, { issueIdentifier });
}

export function useIssueCommands() {
   const createIssue = useMutation(api.issues.create);
   const createIssueWithSubissues = useMutation(api.issues.createWithSubissues);
   const updateIssue = useMutation(api.issues.update);
   const setIssueStatus = useMutation(api.issues.setStatus);
   const archiveIssue = useMutation(api.issues.archive);
   const deleteIssue = useMutation(api.issues.remove);
   const setIssueParent = useMutation(api.issues.setParent);
   const addIssueBlocker = useMutation(api.issues.addBlocker);
   const removeIssueBlocker = useMutation(api.issues.removeBlocker);
   const addIssueComment = useMutation(api.issues.addComment);
   const generateAttachmentUploadUrl = useMutation(api.issues.generateAttachmentUploadUrl);
   const addIssueAttachment = useMutation(api.issues.addAttachment);
   const deleteIssueAttachment = useMutation(api.issues.deleteAttachment);

   return {
      createIssue,
      createIssueWithSubissues,
      updateIssue,
      setIssueStatus,
      archiveIssue,
      deleteIssue,
      setIssueParent,
      addIssueBlocker,
      removeIssueBlocker,
      addIssueComment,
      generateAttachmentUploadUrl,
      addIssueAttachment,
      deleteIssueAttachment,
   };
}
