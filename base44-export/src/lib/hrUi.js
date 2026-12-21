export function vacantPosts(vacations = []) {
  return vacations.filter((row) => (row.assignments || []).length < (row.requiredHeadcount || 1));
}

export function filterPlanning(vacations = [], { siteId, postId, agentId, query } = {}) {
  return vacations.filter((row) => {
    if (siteId && row.siteId !== siteId) return false;
    if (postId && row.postId !== postId) return false;
    if (agentId && !(row.assignments || []).some((item) => item.agentId === agentId)) return false;
    if (query) {
      const hay = `${row.id} ${row.siteId} ${row.postId} ${row.planningStatus}`.toLowerCase();
      if (!hay.includes(String(query).toLowerCase())) return false;
    }
    return true;
  });
}
