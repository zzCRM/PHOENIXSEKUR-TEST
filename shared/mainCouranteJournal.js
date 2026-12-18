const LABELS = {
  debut_service: ['service', 'Début de service', 'normal'],
  debut_service_retard: ['service', 'Début de service en retard', 'attention'],
  service_non_debute: ['service', 'Service non débuté', 'urgent'],
  fin_service: ['service', 'Fin de service', 'normal'],
  fin_service_anticipee: ['service', 'Fin de service anticipée', 'attention'],
  prolongation_service: ['service', 'Prolongation de service', 'normal'],
  debut_pause: ['pause', 'Début de pause', 'normal'],
  fin_pause: ['pause', 'Fin de pause', 'normal'],
  debut_ronde: ['ronde', 'Début de ronde', 'normal'],
  fin_ronde: ['ronde', 'Fin de ronde', 'normal'],
  ronde_non_realisee: ['ronde', 'Ronde non réalisée', 'urgent'],
  validation_point_controle: ['point_controle', 'Validation point de contrôle', 'normal'],
  point_controle_geolocalise: ['point_controle', 'Point de contrôle géolocalisé', 'normal'],
  point_controle_saute: ['point_controle', 'Point de contrôle sauté', 'attention'],
  incident: ['incident', 'Incident', 'attention'],
  pti_alerte: ['collaborateur', 'Alerte PTI', 'urgent'],
  arrivee: ['service', 'Début de service', 'normal'],
  depart: ['service', 'Fin de service', 'normal'],
};

const LEGACY_CATEGORY = {
  arrivee: 'service',
  depart: 'service',
  ronde: 'ronde',
  incident: 'incident',
  observation: 'autre',
  pti_alerte: 'collaborateur',
  pti_ok: 'collaborateur',
  autre: 'autre',
};

const MERGE_TYPES = new Set([
  'debut_service', 'debut_service_retard', 'fin_service', 'fin_service_anticipee',
  'prolongation_service', 'service_non_debute', 'debut_ronde', 'fin_ronde', 'ronde_non_realisee',
]);

export function parisToday(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function parisMinutes(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Paris',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value || 0);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value || 0);
  return hour * 60 + minute;
}

const toMin = (hhmm) => {
  if (!hhmm) return null;
  const [h, m] = String(hhmm).split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
};

export function normalizeEntry(record) {
  const eventTypeKey = record.event_type || record.type || 'autre';
  const known = LABELS[eventTypeKey];
  const category = record.category || known?.[0] || LEGACY_CATEGORY[record.type] || 'autre';
  const label = record.event_label && !String(record.event_label).includes('_')
    ? record.event_label
    : (known?.[1] || eventTypeKey);
  return {
    ...record,
    category,
    event_type: eventTypeKey,
    event_label: label,
    auto: !!record.auto,
    severity: record.severity || known?.[2] || 'normal',
    code: `${category}:${eventTypeKey}`,
  };
}

const RETARD_MIN = 10;
const ANTICIPATION_MIN = 10;
const PROLONGATION_MIN = 10;

export function synthesizeAutoEvents({ prises = [], rondeExecs = [], now = new Date() } = {}) {
  const events = [];
  const today = parisToday(now);
  const minutesNow = parisMinutes(now);

  prises.forEach((prise) => {
    if (!prise) return;
    const base = {
      auto: true,
      site_id: prise.site_id,
      site_name: prise.site_name,
      client_name: prise.client_name,
      agent_id: prise.agent_id,
      agent_name: prise.agent_name,
      mission_id: prise.mission_id,
      service_id: prise.id,
      date: prise.date,
      source_ref: prise.id,
    };
    const plannedStart = toMin(prise.planned_start);
    const plannedEnd = toMin(prise.planned_end);
    const actualStart = toMin(prise.actual_start);
    const actualEnd = toMin(prise.actual_end);
    const isToday = prise.date === today;
    const past = prise.date < today || (isToday && plannedStart != null && minutesNow >= plannedStart);

    if (actualStart != null) {
      let key = 'debut_service';
      let content = `Pointage de début de service : ${prise.nfc_validated ? 'Badge NFC' : 'Pointage manuel'} — ${prise.site_name || ''}`;
      if (plannedStart != null && actualStart - plannedStart > RETARD_MIN) {
        key = 'debut_service_retard';
        content = `Début de service en retard (prévu ${prise.planned_start}, pointé ${prise.actual_start})`;
      }
      events.push(normalizeEntry({
        ...base,
        id: `auto-ps-start-${prise.id}`,
        event_type: key,
        time: prise.actual_start,
        content,
        latitude: prise.start_latitude,
        longitude: prise.start_longitude,
        photo_url: prise.start_photo_url,
      }));
    } else if (past && plannedStart != null) {
      events.push(normalizeEntry({
        ...base,
        id: `auto-ps-nostart-${prise.id}`,
        event_type: 'service_non_debute',
        time: prise.planned_start,
        content: `Service non débuté (heure prévue ${prise.planned_start})`,
        severity: 'urgent',
      }));
    }

    if (actualEnd != null) {
      let key = 'fin_service';
      let content = `Pointage de fin de service : ${prise.nfc_end_validated || prise.nfc_validated ? 'Badge NFC' : 'Pointage manuel'} — ${prise.site_name || ''}`;
      if (plannedEnd != null && plannedEnd - actualEnd > ANTICIPATION_MIN) {
        key = 'fin_service_anticipee';
        content = `Fin de service anticipée (prévue ${prise.planned_end}, pointée ${prise.actual_end})`;
      } else if (plannedEnd != null && actualEnd - plannedEnd > PROLONGATION_MIN) {
        key = 'prolongation_service';
        content = `Prolongation de service (prévue ${prise.planned_end}, pointée ${prise.actual_end})`;
      }
      events.push(normalizeEntry({
        ...base,
        id: `auto-ps-end-${prise.id}`,
        event_type: key,
        time: prise.actual_end,
        content,
        latitude: prise.end_latitude,
        longitude: prise.end_longitude,
        photo_url: prise.end_photo_url,
      }));
    }

    (prise.pauses || []).forEach((pause, index) => {
      if (pause.start) {
        events.push(normalizeEntry({
          ...base,
          id: `auto-pause-start-${prise.id}-${index}`,
          event_type: 'debut_pause',
          time: pause.start,
          content: `Début de pause à ${pause.start}`,
        }));
      }
      if (pause.end) {
        events.push(normalizeEntry({
          ...base,
          id: `auto-pause-end-${prise.id}-${index}`,
          event_type: 'fin_pause',
          time: pause.end,
          content: `Fin de pause à ${pause.end} — ${pause.minutes || 0} min`,
        }));
      }
    });
  });

  rondeExecs.forEach((execution) => {
    if (!execution) return;
    const base = {
      auto: true,
      site_id: execution.site_id,
      site_name: execution.site_name,
      client_name: execution.client_name,
      agent_id: execution.agent_id,
      agent_name: execution.agent_name,
      mission_id: execution.mission_id,
      service_id: execution.service_id,
      date: execution.date,
      source_ref: execution.id,
      ronde_name: execution.ronde_name,
    };
    if (execution.start_time) {
      events.push(normalizeEntry({
        ...base,
        id: `auto-rd-start-${execution.id}`,
        event_type: 'debut_ronde',
        time: execution.start_time,
        content: `Début de ronde : ${execution.ronde_name || ''}`,
      }));
    }
    if (execution.end_time && execution.status === 'terminee') {
      events.push(normalizeEntry({
        ...base,
        id: `auto-rd-end-${execution.id}`,
        event_type: 'fin_ronde',
        time: execution.end_time,
        content: `Fin de ronde : ${execution.ronde_name || ''}`,
      }));
    }
    if (execution.status === 'incomplete') {
      events.push(normalizeEntry({
        ...base,
        id: `auto-rd-no-${execution.id}`,
        event_type: 'ronde_non_realisee',
        time: execution.end_time || execution.start_time,
        content: `Ronde non réalisée : ${execution.ronde_name || ''}`,
        severity: 'urgent',
      }));
    }
    (execution.checkpoints_done || []).forEach((checkpoint, index) => {
      const key = checkpoint.nfc_validated ? 'validation_point_controle' : (checkpoint.latitude ? 'point_controle_geolocalise' : 'validation_point_controle');
      let content = `Point de contrôle validé : ${checkpoint.checkpoint_name || ''}`;
      if (checkpoint.anomaly) content += ' — Anomalie signalée';
      if (checkpoint.note) content += ` — ${checkpoint.note}`;
      events.push(normalizeEntry({
        ...base,
        id: `auto-cp-${execution.id}-${index}`,
        event_type: key,
        time: checkpoint.time || execution.start_time,
        content,
        checkpoint_name: checkpoint.checkpoint_name,
        latitude: checkpoint.latitude,
        longitude: checkpoint.longitude,
        severity: checkpoint.anomaly ? 'attention' : 'normal',
      }));
    });
  });

  return events;
}

function mergeKey(entry) {
  const time = String(entry.time || '').slice(0, 5);
  if (entry.category === 'point_controle') {
    return ['cp', entry.date, time, entry.source_ref || entry.service_id || '', entry.checkpoint_name || entry.content || ''].join('|');
  }
  if (MERGE_TYPES.has(entry.event_type)) {
    const anchor = entry.service_id || entry.site_id || '';
    return [entry.date, entry.event_type, anchor, entry.agent_id || '', time].join('|');
  }
  return `id:${entry.id}`;
}

export function mergeMainCourante({ entries = [], prises = [], rondeExecs = [], now = new Date() } = {}) {
  const stored = entries.map((entry) => ({ ...normalizeEntry(entry), stored: true, auto: false }));
  const auto = synthesizeAutoEvents({ prises, rondeExecs, now });
  const merged = new Map();
  for (const row of [...auto, ...stored]) {
    const key = mergeKey(row);
    const previous = merged.get(key);
    if (!previous) {
      merged.set(key, row);
      continue;
    }
    const storedRow = row.stored ? row : previous;
    const other = row.stored ? previous : row;
    merged.set(key, {
      ...other,
      ...storedRow,
      id: storedRow.id,
      content: storedRow.content || other.content,
      photo_url: storedRow.photo_url || other.photo_url,
      latitude: storedRow.latitude ?? other.latitude,
      longitude: storedRow.longitude ?? other.longitude,
      event_label: other.event_label || storedRow.event_label,
      category: other.category || storedRow.category,
      code: other.code || storedRow.code,
      auto: false,
      stored: true,
    });
  }
  return [...merged.values()];
}
