export class HrError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function minutesBetween(start, end) {
  return Math.round((new Date(end).getTime() - new Date(start).getTime()) / 60000);
}

export function overlaps(aStart, aEnd, bStart, bEnd) {
  return new Date(aStart) < new Date(bEnd) && new Date(bStart) < new Date(aEnd);
}

export function roundHalfUpCents(value) {
  return Math.round(Number(value));
}

export function moneyFromMinutes(minutes, rateCents) {
  return roundHalfUpCents((Number(minutes) / 60) * Number(rateCents || 0));
}
