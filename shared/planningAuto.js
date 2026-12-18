function overlaps(a, b) {
  if (!a?.date || a.date !== b?.date) return false;
  const startA = a.start_time || '00:00';
  const endA = a.end_time || '23:59';
  const startB = b.start_time || '00:00';
  const endB = b.end_time || '23:59';
  return startA < endB && startB < endA;
}

export function suggestAssignments(missions = [], agents = []) {
  const active = agents.filter((agent) => agent.status !== 'inactif' && agent.status !== 'archive');
  const planned = missions.filter((mission) => mission.status !== 'annulee');
  const suggestions = [];
  for (const mission of planned) {
    if (mission.agent_id) continue;
    const busy = new Set(
      planned
        .filter((other) => other.agent_id && overlaps(mission, other))
        .map((other) => other.agent_id),
    );
    const agent = active.find((item) => !busy.has(item.id));
    if (!agent) {
      suggestions.push({ mission_id: mission.id, date: mission.date, site_name: mission.site_name || '', agent_id: '', agent_name: '', reason: 'Aucun collaborateur libre' });
      continue;
    }
    suggestions.push({
      mission_id: mission.id,
      date: mission.date,
      site_name: mission.site_name || '',
      start_time: mission.start_time || '',
      end_time: mission.end_time || '',
      agent_id: agent.id,
      agent_name: `${agent.first_name || ''} ${agent.last_name || ''}`.trim() || agent.id,
      reason: 'Libre sur ce créneau',
    });
    planned.forEach((item) => {
      if (item.id === mission.id) {
        item.agent_id = agent.id;
      }
    });
  }
  return suggestions;
}
