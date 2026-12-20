import { createFileRoute } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import Projects from '@/components/common/projects/projects';
import { projectsPageQuery } from '@/src/data/projects';
import { viewerPreferencesQuery } from '@/src/data/viewer';

export const Route = createFileRoute('/projects/')({
   // Preferences decide grouping and view type, so the first paint must not use the defaults.
   loader: async ({ context }) => {
      await Promise.all([
         context.queryClient.ensureQueryData(projectsPageQuery()),
         context.queryClient.ensureQueryData(viewerPreferencesQuery()),
      ]);
   },
   component: ProjectsIndexPage,
});

function ProjectsIndexPage() {
   const { data } = useSuspenseQuery(projectsPageQuery());
   const { projects, statusOptions, priorityOptions, attentionOptions, databaseError } = data;

   return (
      <Projects
         projects={projects}
         statusOptions={statusOptions}
         priorityOptions={priorityOptions}
         attentionOptions={attentionOptions}
         databaseError={databaseError}
      />
   );
}
