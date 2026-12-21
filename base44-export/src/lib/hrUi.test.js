import test from 'node:test';
import assert from 'node:assert/strict';
import { filterPlanning, vacantPosts } from './hrUi.js';

test('un poste vacant reste visible dans le planning', () => {
  const rows = [
    { id: 'v1', requiredHeadcount: 1, assignments: [] },
    { id: 'v2', requiredHeadcount: 1, assignments: [{ agentId: 'a1' }] },
  ];
  assert.equal(vacantPosts(rows).length, 1);
  assert.equal(filterPlanning(rows, { agentId: 'a1' }).length, 1);
});
