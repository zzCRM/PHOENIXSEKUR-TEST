import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import {
  RoundError,
  abandonRound,
  assignRound,
  cancelRound,
  correctRound,
  createTemplate,
  declareAnomaly,
  finishRound,
  listRuns,
  listSchedules,
  publishTemplateVersion,
  resumeRound,
  scanCheckpoint,
  scheduleRound,
  startRound,
  suspendRound,
} from '../lib/roundService.js';
import { buildXlsx } from '../lib/xlsxExport.js';
import { prisma } from '../lib/prisma.js';

const router = Router();
router.use(requireAuth);

function send(res, err) {
  if (err instanceof RoundError) return res.status(err.status).json({ error: err.message, code: err.code });
  if (err?.code && err?.status) return res.status(err.status).json({ error: err.message, code: err.code });
  console.error('Round error', err);
  return res.status(500).json({ error: err.message || 'Erreur de ronde' });
}

router.get('/templates', async (req, res) => {
  try {
    const rows = await prisma.roundTemplate.findMany({
      where: { companyId: req.user.companyId },
      orderBy: { name: 'asc' },
    });
    res.json(rows);
  } catch (err) { send(res, err); }
});
router.post('/templates', async (req, res) => {
  try { res.status(201).json(await createTemplate(req.user, req.body)); } catch (err) { send(res, err); }
});
router.post('/templates/:id/versions', async (req, res) => {
  try { res.status(201).json(await publishTemplateVersion(req.user, req.params.id, req.body)); } catch (err) { send(res, err); }
});
router.get('/schedules', async (req, res) => {
  try { res.json(await listSchedules(req.user)); } catch (err) { send(res, err); }
});
router.post('/schedules', async (req, res) => {
  try { res.status(201).json(await scheduleRound(req.user, req.body)); } catch (err) { send(res, err); }
});
router.post('/assignments', async (req, res) => {
  try { res.status(201).json(await assignRound(req.user, req.body)); } catch (err) { send(res, err); }
});
router.get('/runs', async (req, res) => {
  try { res.json(await listRuns(req.user, req.query)); } catch (err) { send(res, err); }
});
router.post('/runs/start', async (req, res) => {
  try {
    const result = await startRound(req.user, req.body);
    res.status(result.replayed ? 200 : 201).json(result);
  } catch (err) { send(res, err); }
});
router.post('/runs/:id/scan', async (req, res) => {
  try {
    const result = await scanCheckpoint(req.user, req.params.id, req.body);
    res.status(result.replayed ? 200 : 201).json(result);
  } catch (err) { send(res, err); }
});
router.post('/runs/:id/anomaly', async (req, res) => {
  try { res.status(201).json(await declareAnomaly(req.user, req.params.id, req.body)); } catch (err) { send(res, err); }
});
router.post('/runs/:id/suspend', async (req, res) => {
  try { res.json(await suspendRound(req.user, req.params.id, req.body)); } catch (err) { send(res, err); }
});
router.post('/runs/:id/resume', async (req, res) => {
  try { res.json(await resumeRound(req.user, req.params.id, req.body)); } catch (err) { send(res, err); }
});
router.post('/runs/:id/finish', async (req, res) => {
  try { res.json(await finishRound(req.user, req.params.id, req.body)); } catch (err) { send(res, err); }
});
router.post('/runs/:id/abandon', async (req, res) => {
  try { res.json(await abandonRound(req.user, req.params.id, req.body)); } catch (err) { send(res, err); }
});
router.post('/runs/:id/cancel', async (req, res) => {
  try { res.json(await cancelRound(req.user, req.params.id, req.body)); } catch (err) { send(res, err); }
});
router.post('/runs/:id/correct', async (req, res) => {
  try { res.json(await correctRound(req.user, req.params.id, req.body)); } catch (err) { send(res, err); }
});
router.get('/runs/:id/export.xlsx', async (req, res) => {
  try {
    const runs = await listRuns(req.user, {});
    const run = runs.find((row) => row.id === req.params.id);
    if (!run) return res.status(404).json({ error: 'Ronde introuvable' });
    const rows = [['id', 'statut', 'complete', 'agent', 'site', 'pointeau', 'scan', 'capture', 'reception']];
    for (const scan of run.scans || []) {
      rows.push([run.id, run.status, run.complete ? 'oui' : 'non', run.agent_id, run.site_id, scan.checkpointId, scan.status, scan.capturedAt, scan.receivedAt]);
    }
    if (!(run.scans || []).length) rows.push([run.id, run.status, run.complete ? 'oui' : 'non', run.agent_id, run.site_id, '', '', run.started_at, run.ended_at]);
    const buffer = buildXlsx(rows);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="ronde-${run.id.slice(0, 8)}.xlsx"`);
    res.send(buffer);
  } catch (err) { send(res, err); }
});
router.get('/export.xlsx', async (req, res) => {
  try {
    const runs = await listRuns(req.user, req.query);
    const rows = [['id', 'statut', 'agent', 'site', 'debut', 'fin', 'complete']];
    for (const run of runs) rows.push([run.id, run.status, run.agent_id, run.site_id, run.started_at, run.ended_at, run.complete ? 'oui' : 'non']);
    const buffer = buildXlsx(rows);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="rondes.xlsx"');
    res.send(buffer);
  } catch (err) { send(res, err); }
});

export default router;
