const ZONE = 'Europe/Paris';

function partsInZone(date, timeZone = ZONE) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const bag = Object.fromEntries(fmt.formatToParts(date).map((part) => [part.type, part.value]));
  return bag;
}

export function zonedLocalToUtc(dateStr, timeStr, timeZone = ZONE) {
  if (!dateStr || !timeStr) return null;
  const time = timeStr.length === 5 ? `${timeStr}:00` : timeStr;
  let utc = Date.parse(`${dateStr}T${time}Z`);
  if (!Number.isFinite(utc)) return null;
  for (let i = 0; i < 3; i += 1) {
    const shown = partsInZone(new Date(utc), timeZone);
    const asUtc = Date.parse(`${shown.year}-${shown.month}-${shown.day}T${shown.hour}:${shown.minute}:${shown.second}Z`);
    const wanted = Date.parse(`${dateStr}T${time}Z`);
    utc += wanted - asUtc;
  }
  return new Date(utc);
}

export function plannedWindow({ date, startTime, endTime, startsAt, endsAt }) {
  if (startsAt && endsAt) {
    return { start: new Date(startsAt), end: new Date(endsAt) };
  }
  const start = zonedLocalToUtc(date, startTime);
  let end = zonedLocalToUtc(date, endTime);
  if (start && end && end.getTime() <= start.getTime()) {
    end = new Date(end.getTime() + 24 * 60 * 60 * 1000);
  }
  return { start, end };
}

export function evaluateSchedule({ window, now = new Date(), earlyToleranceMinutes = 0, lateThresholdMinutes = 15 }) {
  if (!window?.start || !window?.end) {
    return { ok: false, code: 'horaires_incomplets', reason: 'Horodatage de vacation incomplet.' };
  }
  const earlyMs = Math.max(0, Number(earlyToleranceMinutes) || 0) * 60 * 1000;
  if (now.getTime() < window.start.getTime() - earlyMs) {
    return { ok: false, code: 'prise_trop_anticipee', reason: 'Prise de service trop anticipée.', late: false };
  }
  if (now.getTime() >= window.end.getTime()) {
    return { ok: false, code: 'vacation_terminee', reason: 'La vacation est déjà terminée.', late: true };
  }
  const lateMs = now.getTime() - window.start.getTime();
  const late = lateMs > Math.max(0, Number(lateThresholdMinutes) || 0) * 60 * 1000;
  return { ok: true, late, code: late ? 'retard' : 'ok' };
}
