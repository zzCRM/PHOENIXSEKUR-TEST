import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestAssignments } from '../../../shared/planningAuto.js';

test('un service sans agent reçoit un collaborateur libre', () => {
  const suggestions = suggestAssignments(
    [
      { id: 'm1', date: '2026-12-18', start_time: '08:00', end_time: '16:00', agent_id: 'ag-1' },
      { id: 'm2', date: '2026-12-18', start_time: '08:00', end_time: '12:00', site_name: 'Nord' },
    ],
    [
      { id: 'ag-1', first_name: 'Alice', last_name: 'Martin' },
      { id: 'ag-2', first_name: 'Bruno', last_name: 'Petit' },
    ],
  );
  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].agent_id, 'ag-2');
});
