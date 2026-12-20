export type ProjectHealthId = 'no-update' | 'on-track' | 'at-risk' | 'off-track';

export interface ProjectHealthInput {
   declared: ProjectHealthId;
   // When the declared health was last set, as an ISO timestamp.
   assessedAt: string | null;
   // Days the project's attention expects between updates; null means it expects none.
   cadenceDays: number | null | undefined;
   now?: number;
}

export interface EffectiveProjectHealth {
   health: ProjectHealthId;
   declared: ProjectHealthId;
   // Whole days since the declared health was set, when it is known.
   daysSinceAssessment: number | null;
   // True when the shown health is worse than the declared one because no update arrived in time.
   isStale: boolean;
}

const severity: Record<ProjectHealthId, number> = {
   'no-update': 0,
   'on-track': 1,
   'at-risk': 2,
   'off-track': 3,
};

const dayMs = 24 * 60 * 60 * 1000;

// Health shown for a project: what its last assessment declared, worsened once that assessment
// outlives the attention's cadence (one cadence late → at risk, two → off track). A project
// without any assessment keeps "no update", which already signals the missing information.
export function getEffectiveProjectHealth({
   declared,
   assessedAt,
   cadenceDays,
   now = Date.now(),
}: ProjectHealthInput): EffectiveProjectHealth {
   const assessedAtMs = assessedAt ? Date.parse(assessedAt) : Number.NaN;
   const daysSinceAssessment = Number.isNaN(assessedAtMs)
      ? null
      : Math.max(0, Math.floor((now - assessedAtMs) / dayMs));

   if (declared === 'no-update' || !cadenceDays || daysSinceAssessment === null) {
      return { health: declared, declared, daysSinceAssessment, isStale: false };
   }

   const decayed: ProjectHealthId =
      daysSinceAssessment > cadenceDays * 2
         ? 'off-track'
         : daysSinceAssessment > cadenceDays
           ? 'at-risk'
           : declared;
   const health = severity[decayed] > severity[declared] ? decayed : declared;

   return { health, declared, daysSinceAssessment, isStale: health !== declared };
}
