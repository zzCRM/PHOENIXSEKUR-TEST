import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyCircle, classifyPolygon, haversineMeters, validatePolygon } from './geo.js';

test('la distance GPS utilise une méthode géographique réelle', () => {
  const distance = haversineMeters(48.8566, 2.3522, 48.8576, 2.3522);
  assert.ok(distance > 100 && distance < 130);
});

test('une position intérieure, extérieure, limite et incertaine sont distinguées', () => {
  const inside = classifyCircle({
    lat: 48.8566, lng: 2.3522, accuracyM: 5,
    centerLat: 48.8566, centerLng: 2.3522, radiusM: 200,
  });
  assert.equal(inside.status, 'inside');
  const outside = classifyCircle({
    lat: 48.8666, lng: 2.3522, accuracyM: 5,
    centerLat: 48.8566, centerLng: 2.3522, radiusM: 50,
  });
  assert.equal(outside.status, 'outside');
  const uncertain = classifyCircle({
    lat: 48.8566, lng: 2.3522, accuracyM: 80,
    centerLat: 48.8566, centerLng: 2.3522, radiusM: 50,
  });
  assert.equal(uncertain.status, 'uncertain');
  const boundary = classifyCircle({
    lat: 48.8566, lng: 2.3522, accuracyM: 1,
    centerLat: 48.8566, centerLng: 2.3522, radiusM: 0.2,
  });
  assert.equal(boundary.status, 'boundary');
});

test('un polygone invalide ou auto-intersecté est refusé', () => {
  assert.equal(validatePolygon([{ lat: 48.85, lng: 2.35 }]).ok, false);
  const bowtie = validatePolygon([
    { lat: 0, lng: 0 },
    { lat: 1, lng: 1 },
    { lat: 0, lng: 1 },
    { lat: 1, lng: 0 },
  ]);
  assert.equal(bowtie.ok, false);
  assert.equal(bowtie.code, 'polygone_auto_intersecte');
});

test('un point dans un polygone valide est intérieur', () => {
  const polygon = validatePolygon([
    { lat: 48.85, lng: 2.34 },
    { lat: 48.85, lng: 2.36 },
    { lat: 48.86, lng: 2.36 },
    { lat: 48.86, lng: 2.34 },
  ]);
  assert.equal(polygon.ok, true);
  const inside = classifyPolygon({ lat: 48.855, lng: 2.35, accuracyM: 5, points: polygon.points });
  assert.equal(inside.status, 'inside');
});
