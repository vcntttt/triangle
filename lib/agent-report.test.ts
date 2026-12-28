import assert from 'node:assert/strict';
import test from 'node:test';
import { reportText, reportWeek } from './agent-report';

test('a week runs from Monday to Sunday night in Chile', () => {
   assert.equal(reportWeek(Date.parse('2026-12-28T12:00:00Z')), '2026-12-28');
   assert.equal(reportWeek(Date.parse('2027-01-03T23:00:00Z')), '2026-12-28');
   // Monday in UTC, still Sunday in Santiago.
   assert.equal(reportWeek(Date.parse('2027-01-04T02:00:00Z')), '2026-12-28');
});

test('a report is one line and only accepts web links', () => {
   assert.equal(
      reportText(' a\n b ', ['https://github.com/a/b/commit/0123456789abc']),
      'a b ([0123456](https://github.com/a/b/commit/0123456789abc))'
   );
   assert.throws(() => reportText('a', ['javascript:alert(1)']));
   assert.throws(() => reportText('  '));
});
