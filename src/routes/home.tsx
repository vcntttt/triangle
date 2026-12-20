import { createFileRoute } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { WorkspaceHome } from '@/components/common/home/workspace-home';
import MainLayout from '@/components/layout/main-layout';
import { issuesPageQuery } from '@/src/data/issues';
import { projectsPageQuery, projectUpdatesPageQuery } from '@/src/data/projects';

export const Route = createFileRoute('/home')({
   loader: async ({ context }) => {
      await Promise.all([
         context.queryClient.ensureQueryData(issuesPageQuery()),
         context.queryClient.ensureQueryData(projectsPageQuery()),
         context.queryClient.ensureQueryData(projectUpdatesPageQuery()),
      ]);
   },
   head: () => ({
      meta: [
         { title: 'Home | Triangle' },
         {
            name: 'description',
            content: 'Personal overview of focused issues, active projects, and recent updates.',
         },
      ],
   }),
   component: HomePage,
});

function HomePage() {
   const { data: issuesData } = useSuspenseQuery(issuesPageQuery());
   const { data: projectsData } = useSuspenseQuery(projectsPageQuery());
   const { data: updatesData } = useSuspenseQuery(projectUpdatesPageQuery());

   return (
      <MainLayout headersNumber={1}>
         <WorkspaceHome
            issues={issuesData.issues}
            issueStatuses={issuesData.statusOptions}
            issuePriorities={issuesData.priorityOptions}
            projects={projectsData.projects}
            projectStatuses={projectsData.statusOptions}
            projectPriorities={projectsData.priorityOptions}
            projectAttentions={projectsData.attentionOptions}
            updates={updatesData.updates}
         />
      </MainLayout>
   );
}
