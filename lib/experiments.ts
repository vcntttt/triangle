import type { FunctionReturnType } from 'convex/server';
import type { Doc } from '@convex/_generated/dataModel';
import type { api } from '@convex/_generated/api';

export type ExperimentStatus = Doc<'experiments'>['status'];
export type ExperimentCategory = Doc<'experiments'>['category'] & string;
export type ExperimentItem = FunctionReturnType<typeof api.experiments.page>[number];

// Order is the lifecycle order used by the filters and menus.
export const experimentStatusOptions: {
   id: ExperimentStatus;
   label: string;
   dot: string;
}[] = [
   { id: 'idea', label: 'Idea', dot: 'border-muted-foreground' },
   { id: 'ready', label: 'Ready', dot: 'border-violet-400' },
   { id: 'running', label: 'Running', dot: 'border-yellow-500 bg-yellow-500/50' },
   { id: 'review', label: 'Review', dot: 'border-green-500 bg-green-500/60' },
   { id: 'completed', label: 'Completed', dot: 'border-indigo-500 bg-indigo-500' },
   { id: 'discarded', label: 'Discarded', dot: 'border-zinc-500 bg-zinc-500' },
];

export const experimentCategoryOptions: { id: ExperimentCategory; label: string }[] = [
   { id: 'prompt', label: 'Prompt' },
   { id: 'other', label: 'Other' },
];
