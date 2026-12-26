export function checkpointTone(status) {
  if (status === 'valide') return 'done';
  if (status === 'saute') return 'skipped';
  return 'pending';
}

export function roundProgress(run = {}) {
  const checkpoints = run.checkpoints || [];
  const done = checkpoints.filter((row) => row.status && row.status !== 'en_attente').length;
  return { done, total: checkpoints.length, label: `${done}/${checkpoints.length || 0}` };
}

export function tracedPath(run = {}) {
  return (run.path || []).filter((point) => point.latitude != null && point.longitude != null);
}
