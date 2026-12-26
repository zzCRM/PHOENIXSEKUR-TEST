import test from 'node:test';
import assert from 'node:assert/strict';
import { applyClientChoice, applySiteChoice, sitesForClient } from './rondeClientSite.js';

const clients = [
  { id: 'c1', company_name: 'Client Nord' },
  { id: 'c2', company_name: 'Client Sud' },
];
const sites = [
  { id: 's1', name: 'Site Nord', client_id: 'c1', client_name: 'Client Nord' },
  { id: 's2', name: 'Site Sud', client_id: 'c2', client_name: 'Client Sud' },
];

test('le choix du client ne garde que ses sites', () => {
  assert.deepEqual(sitesForClient(sites, 'c1').map((site) => site.id), ['s1']);
  assert.deepEqual(sitesForClient(sites, ''), []);
});

test('changer de client retire un site qui ne lui appartient pas', () => {
  const next = applyClientChoice({ client_id: 'c1', site_id: 's1', site_name: 'Site Nord' }, clients[1]);
  assert.equal(next.client_id, 'c2');
  assert.equal(next.client_name, 'Client Sud');
  assert.equal(next.site_id, '');
});

test('choisir un site renseigne le client concerné', () => {
  const next = applySiteChoice({ client_id: '', client_name: '' }, sites[0], clients);
  assert.equal(next.site_id, 's1');
  assert.equal(next.client_id, 'c1');
  assert.equal(next.client_name, 'Client Nord');
});
