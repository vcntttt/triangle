import assert from 'node:assert/strict';
import test from 'node:test';

import { getEffectiveProjectHealth } from './project-health';

const now = Date.parse('2026-12-20T12:00:00.000Z');
const daysAgo = (days: number) => new Date(now - days * 24 * 60 * 60 * 1000).toISOString();

test('an on-track project decays to at risk after one cadence and off track after two', () => {
   const at = (days: number) =>
      getEffectiveProjectHealth({
         declared: 'on-track',
         assessedAt: daysAgo(days),
         cadenceDays: 7,
         now,
      });

   assert.deepEqual(at(7), {
      health: 'on-track',
      declared: 'on-track',
      daysSinceAssessment: 7,
      isStale: false,
   });
   assert.equal(at(8).health, 'at-risk');
   assert.equal(at(8).isStale, true);
   assert.equal(at(15).health, 'off-track');
});

test('decay never improves a worse declared health', () => {
   const result = getEffectiveProjectHealth({
      declared: 'off-track',
      assessedAt: daysAgo(9),
      cadenceDays: 7,
      now,
   });

   assert.equal(result.health, 'off-track');
   assert.equal(result.isStale, false);
});

test('attentions without cadence and projects without updates do not decay', () => {
   assert.equal(
      getEffectiveProjectHealth({
         declared: 'on-track',
         assessedAt: daysAgo(90),
         cadenceDays: null,
         now,
      }).health,
      'on-track'
   );
   assert.equal(
      getEffectiveProjectHealth({
         declared: 'no-update',
         assessedAt: daysAgo(90),
         cadenceDays: 7,
         now,
      }).health,
      'no-update'
   );
});
