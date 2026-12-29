import { useRouter } from '@tanstack/react-router';
import { toast } from 'sonner';
import { getErrorMessage } from '@/lib/error-message';
import type { ExperimentItem, ExperimentStatus } from '@/lib/experiments';
import { useExperimentCommands } from '@/src/data/experiments';

export const copyText = (prompt: string) =>
   navigator.clipboard.writeText(prompt).then(
      () => toast.success('Prompt copied'),
      () => toast.error('Could not copy the prompt.')
   );

// Actions shared by the list, its context menu and the reading view.
export function useExperimentActions(experiment: ExperimentItem) {
   const router = useRouter();
   const { setExperimentStatus, removeExperiment } = useExperimentCommands();

   const run = async (action: () => Promise<unknown>, fallback: string) => {
      try {
         await action();
         await router.invalidate();
      } catch (caught) {
         toast.error(getErrorMessage(caught, fallback));
      }
   };

   return {
      changeStatus: (status: ExperimentStatus) =>
         run(
            () => setExperimentStatus({ experimentId: experiment.id, status }),
            'Could not change the status.'
         ),
      remove: () =>
         run(
            () => removeExperiment({ experimentId: experiment.id }),
            'Could not delete the experiment.'
         ),
      copyPrompt: () => copyText(experiment.prompt ?? ''),
   };
}
