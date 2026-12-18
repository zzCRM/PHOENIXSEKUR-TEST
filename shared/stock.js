export function applyMovement(quantity, movement) {
  const current = Number(quantity) || 0;
  const amount = Number(movement?.quantity) || 0;
  if (amount <= 0) return current;
  if (movement.type === 'entree') return current + amount;
  if (movement.type === 'sortie' || movement.type === 'affectation') return Math.max(0, current - amount);
  if (movement.type === 'retour') return current + amount;
  return current;
}

export function stockLevel(article) {
  const quantity = Number(article?.quantity) || 0;
  const minimum = Number(article?.min_quantity) || 0;
  if (quantity <= 0) return 'rupture';
  if (minimum > 0 && quantity <= minimum) return 'bas';
  return 'ok';
}
