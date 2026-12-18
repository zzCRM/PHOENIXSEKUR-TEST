import { getEntityDelegate, toApiRecord, generateId } from './prisma.js';
import { parisNow } from './mainCouranteReport.js';

const GRACE_MIN = 15;

function toMin(hhmm) {
  if (!hhmm) return null;
  const [h, m] = String(hhmm).split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

async function load(entity, companyId) {
  const rows = await getEntityDelegate(entity).findMany({ where: { companyId } });
  return rows.map(toApiRecord);
}

async function alreadyWritten(companyId, eventId) {
  const rows = await getEntityDelegate('MainCourante').findMany({ where: { companyId } });
  return rows.some((row) => row.data?.client_event_id === eventId);
}

async function writeEcart(companyId, payload) {
  if (await alreadyWritten(companyId, payload.client_event_id)) return false;
  await getEntityDelegate('MainCourante').create({
    data: {
      id: generateId(),
      companyId,
      data: { ...payload, company_id: companyId, auto: true },
      isSample: false,
    },
  });
  return true;
}

export async function recordDueEcarts(now = new Date()) {
  const clock = parisNow(now);
  const nowMin = clock.hour * 60 + clock.minute;
  const companies = await getEntityDelegate('Mission').findMany({ select: { companyId: true }, distinct: ['companyId'] });
  let written = 0;

  for (const { companyId } of companies) {
    if (!companyId) continue;
    const [missions, prises] = await Promise.all([
      load('Mission', companyId),
      load('PriseDeService', companyId),
    ]);
    const prisesToday = prises.filter((prise) => prise.date === clock.iso);

    for (const mission of missions) {
      if (mission.date !== clock.iso) continue;
      const start = toMin(mission.start_time);
      const end = toMin(mission.end_time);
      const prise = prisesToday.find((row) => row.mission_id === mission.id);
      if (start != null && nowMin >= start + GRACE_MIN && !prise?.actual_start) {
        const ok = await writeEcart(companyId, {
          client_event_id: `ecart:service-non-debute:${mission.id}:${clock.iso}`,
          event_type: 'service_non_debute',
          category: 'service',
          type: 'arrivee',
          site_id: mission.site_id || '',
          site_name: mission.site_name || '',
          client_name: mission.client_name || '',
          agent_id: mission.agent_id || '',
          agent_name: mission.agent_name || '',
          mission_id: mission.id,
          date: clock.iso,
          time: mission.start_time,
          content: `Service non débuté ${GRACE_MIN} min après l'heure prévue (${mission.start_time})`,
          severity: 'urgent',
        });
        if (ok) written += 1;
      }
      if (end != null && prise?.actual_start && !prise?.actual_end && nowMin >= end + GRACE_MIN) {
        const ok = await writeEcart(companyId, {
          client_event_id: `ecart:service-non-termine:${mission.id}:${clock.iso}`,
          event_type: 'prolongation_service',
          category: 'service',
          type: 'depart',
          site_id: mission.site_id || prise.site_id || '',
          site_name: mission.site_name || prise.site_name || '',
          agent_id: prise.agent_id || mission.agent_id || '',
          agent_name: prise.agent_name || mission.agent_name || '',
          mission_id: mission.id,
          service_id: prise.id,
          date: clock.iso,
          time: mission.end_time,
          content: `Service non terminé ${GRACE_MIN} min après l'heure de fin prévue (${mission.end_time})`,
          severity: 'attention',
        });
        if (ok) written += 1;
      }
    }
  }
  return written;
}

export function startEcartScheduler() {
  const tick = () => recordDueEcarts().catch((err) => console.error('[main-courante] écarts', err.message));
  tick();
  setInterval(tick, 60 * 1000);
}
