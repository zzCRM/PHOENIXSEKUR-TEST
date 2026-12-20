import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveClockingPolicy } from './clockingPolicy.js';

test('le poste ne peut pas affaiblir une exigence NFC obligatoire du site', () => {
  const policy = resolveClockingPolicy({
    site: { prise_service_mode: 'nfc' },
    sitePolicy: { prise_de_service: { nfcRequired: true, mandatory: { nfcRequired: true } } },
    postPolicy: { prise_de_service: { nfcRequired: false } },
  });
  assert.equal(policy.nfcRequired, true);
});

test('le mode libre ne retire pas une preuve obligatoire', () => {
  const policy = resolveClockingPolicy({
    sitePolicy: { prise_de_service: { gpsRequired: true, mandatory: { gpsRequired: true }, freeMode: true } },
  });
  assert.equal(policy.gpsRequired, true);
});

test('une exigence de lot 3 reste obligatoire même en mode libre', () => {
  const policy = resolveClockingPolicy({
    sitePolicy: { prise_de_service: { requireNonce: true, freeMode: true } },
  });
  assert.equal(policy.requireNonce, true);
});
