export function scoreQualityPreview(criteria, answers) {
  let weighted = 0;
  let max = 0;
  for (const criterion of criteria || []) {
    const answer = (answers || []).find((row) => row.criterion_id === criterion.id);
    if (!answer || answer.not_applicable) continue;
    const coefficient = Number(criterion.coefficient || 1);
    const maxScore = Number(criterion.maxScore || 1);
    const yes = answer.value === true || answer.value?.yes === true;
    weighted += coefficient * (yes ? maxScore : 0);
    max += coefficient * maxScore;
  }
  return { score: max ? weighted / max : null };
}
