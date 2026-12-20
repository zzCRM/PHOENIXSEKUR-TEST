const EARTH_RADIUS_M = 6371000;

export function isValidLatitude(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= -90 && n <= 90;
}

export function isValidLongitude(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= -180 && n <= 180;
}

export function haversineMeters(lat1, lon1, lat2, lon2) {
  if (![lat1, lon1, lat2, lon2].every((value) => Number.isFinite(Number(value)))) return null;
  const toRad = (value) => (Number(value) * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return EARTH_RADIUS_M * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function toLocalMeters(lat, lng, originLat, originLng) {
  const y = haversineMeters(originLat, originLng, lat, originLng) * (lat >= originLat ? 1 : -1);
  const x = haversineMeters(originLat, originLng, originLat, lng) * (lng >= originLng ? 1 : -1);
  return { x, y };
}

function segmentsIntersect(a, b, c, d) {
  const cross = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = cross(a, b, c);
  const d2 = cross(a, b, d);
  const d3 = cross(c, d, a);
  const d4 = cross(c, d, b);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

export function validatePolygon(points) {
  if (!Array.isArray(points) || points.length < 3) {
    return { ok: false, code: 'polygone_invalide', reason: 'Un polygone exige au moins trois sommets.' };
  }
  const normalized = [];
  for (const point of points) {
    const lat = Number(point.lat ?? point.latitude);
    const lng = Number(point.lng ?? point.longitude);
    if (!isValidLatitude(lat) || !isValidLongitude(lng)) {
      return { ok: false, code: 'polygone_invalide', reason: 'Coordonnée de polygone invalide.' };
    }
    normalized.push({ lat, lng });
  }
  const origin = normalized[0];
  const local = normalized.map((point) => toLocalMeters(point.lat, point.lng, origin.lat, origin.lng));
  for (let i = 0; i < local.length; i += 1) {
    const a = local[i];
    const b = local[(i + 1) % local.length];
    for (let j = i + 1; j < local.length; j += 1) {
      if (Math.abs(i - j) <= 1 || (i === 0 && j === local.length - 1)) continue;
      const c = local[j];
      const d = local[(j + 1) % local.length];
      if (segmentsIntersect(a, b, c, d)) {
        return { ok: false, code: 'polygone_auto_intersecte', reason: 'Le polygone est auto-intersecté.' };
      }
    }
  }
  return { ok: true, points: normalized };
}

export function pointInPolygon(lat, lng, points) {
  const local = points.map((point) => toLocalMeters(point.lat, point.lng, lat, lng));
  let inside = false;
  for (let i = 0, j = local.length - 1; i < local.length; j = i, i += 1) {
    const yi = local[i].y;
    const xi = local[i].x;
    const yj = local[j].y;
    const xj = local[j].x;
    const intersect = ((yi > 0) !== (yj > 0))
      && (0 < ((xj - xi) * (0 - yi)) / ((yj - yi) || Number.EPSILON) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function distanceToSegmentMeters(lat, lng, a, b) {
  const origin = { lat, lng };
  const p = toLocalMeters(lat, lng, origin.lat, origin.lng);
  const pa = toLocalMeters(a.lat, a.lng, origin.lat, origin.lng);
  const pb = toLocalMeters(b.lat, b.lng, origin.lat, origin.lng);
  const dx = pb.x - pa.x;
  const dy = pb.y - pa.y;
  const length2 = dx * dx + dy * dy;
  const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - pa.x) * dx + (p.y - pa.y) * dy) / length2));
  const proj = { x: pa.x + t * dx, y: pa.y + t * dy };
  return Math.hypot(p.x - proj.x, p.y - proj.y);
}

export function distanceToPolygonMeters(lat, lng, points) {
  let min = Infinity;
  for (let i = 0; i < points.length; i += 1) {
    const dist = distanceToSegmentMeters(lat, lng, points[i], points[(i + 1) % points.length]);
    if (dist < min) min = dist;
  }
  return min;
}

export function classifyCircle({ lat, lng, accuracyM, centerLat, centerLng, radiusM }) {
  const distance = haversineMeters(lat, lng, centerLat, centerLng);
  if (distance == null) return { status: 'unavailable', distance: null };
  const accuracy = Number.isFinite(Number(accuracyM)) ? Number(accuracyM) : null;
  if (accuracy == null) {
    if (distance <= radiusM) return { status: 'uncertain', distance, reason: 'precision_absente' };
    return { status: 'outside', distance };
  }
  if (distance + accuracy <= radiusM) return { status: 'inside', distance, accuracy };
  if (distance - accuracy > radiusM) return { status: 'outside', distance, accuracy };
  if (Math.abs(distance - radiusM) <= 0.5 && accuracy <= 1) return { status: 'boundary', distance, accuracy };
  return { status: 'uncertain', distance, accuracy };
}

export function classifyPolygon({ lat, lng, accuracyM, points }) {
  const inside = pointInPolygon(lat, lng, points);
  const distance = distanceToPolygonMeters(lat, lng, points);
  const accuracy = Number.isFinite(Number(accuracyM)) ? Number(accuracyM) : null;
  if (accuracy == null) {
    return { status: inside ? 'uncertain' : 'outside', distance, reason: 'precision_absente' };
  }
  if (distance <= 0.5 && accuracy <= 1) return { status: 'boundary', distance, accuracy, inside };
  if (inside && distance > accuracy) return { status: 'inside', distance, accuracy };
  if (!inside && distance > accuracy) return { status: 'outside', distance, accuracy };
  return { status: 'uncertain', distance, accuracy, inside };
}
