import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeMainCourante, normalizeEntry } from '../../../shared/mainCouranteJournal.js';

test('une prise de service garde son type même sans catégorie', () => {
  const row = normalizeEntry({ type: 'arrivee', event_type: 'debut_service', content: 'Prise' });
  assert.equal(row.category, 'service');
  assert.equal(row.event_type, 'debut_service');
  assert.equal(row.event_label, 'Début de service');
  assert.equal(row.code, 'service:debut_service');
});

test('la ligne enregistrée et la ligne recalculée ne font qu’une', () => {
  const merged = mergeMainCourante({
    entries: [{
      id: 'mc-1',
      type: 'arrivee',
      event_type: 'debut_service',
      service_id: 'svc-1',
      agent_id: 'ag-1',
      date: '2026-12-18',
      time: '08:02',
      content: 'Prise de service certifiée',
      photo_url: '/uploads/prise.jpg',
    }],
    prises: [{
      id: 'svc-1',
      agent_id: 'ag-1',
      date: '2026-12-18',
      planned_start: '08:00',
      actual_start: '08:02',
      site_name: 'Nord',
      start_photo_url: '/uploads/prise.jpg',
    }],
  });
  const starts = merged.filter((row) => row.event_type === 'debut_service');
  assert.equal(starts.length, 1);
  assert.equal(starts[0].content, 'Prise de service certifiée');
  assert.equal(starts[0].photo_url, '/uploads/prise.jpg');
  assert.equal(starts[0].event_label, 'Début de service');
});
