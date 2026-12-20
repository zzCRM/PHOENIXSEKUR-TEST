import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreQualityPreview } from './opsUi.js';

test('un critère non applicable ne fausse pas le calcul affiché', () => {
  const result = scoreQualityPreview(
    [{ id: 'a', coefficient: 1, maxScore: 1 }, { id: 'b', coefficient: 3, maxScore: 1 }],
    [{ criterion_id: 'a', value: { yes: true } }, { criterion_id: 'b', not_applicable: true }],
  );
  assert.equal(result.score, 1);
});
