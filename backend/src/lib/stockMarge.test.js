import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMovement, stockLevel } from '../../../shared/stock.js';
import { computeMarge } from '../../../shared/marge.js';

test('une sortie de stock ne descend pas sous zéro', () => {
  assert.equal(applyMovement(2, { type: 'sortie', quantity: 5 }), 0);
  assert.equal(applyMovement(2, { type: 'entree', quantity: 3 }), 5);
  assert.equal(stockLevel({ quantity: 1, min_quantity: 2 }), 'bas');
});

test('la marge client retire le coût des heures du montant facturé', () => {
  const result = computeMarge({
    sites: [{ id: 'site-1', name: 'Nord', client_id: 'cl-1' }],
    clients: [{ id: 'cl-1', company_name: 'Client A', tarification: { taux_horaire_base: 20 } }],
    agents: [{ id: 'ag-1', hourly_rate: 12 }],
    prises: [{ site_id: 'site-1', agent_id: 'ag-1', date: '2026-12-18', actual_start: '08:00', actual_end: '12:00' }],
    invoices: [{ client_id: 'cl-1', doc_type: 'facture', date: '2026-12-18', total_ht: 100 }],
  });
  const withoutFiche = computeMarge({
    sites: [{ id: 'site-1', name: 'Nord', client_id: 'cl-1', client_name: 'Client A' }],
    invoices: [{ client_id: 'cl-1', client_name: 'Client A', doc_type: 'facture', date: '2026-12-18', total_ttc: 120 }],
  });
  assert.equal(withoutFiche.byClient[0].billed, 120);
  assert.equal(result.bySite[0].hours, 4);
  assert.equal(result.bySite[0].cost, 48);
  assert.equal(result.bySite[0].revenue, 80);
  assert.equal(result.byClient[0].billed, 100);
  assert.equal(result.byClient[0].marge, 52);
});
