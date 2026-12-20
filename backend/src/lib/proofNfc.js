import { nfcTagsMatch } from '../../../shared/pointeaux.js';
import { prisma } from './prisma.js';

function expectedStartNfc(site) {
  if (site?.nfc_tag_id) return site.nfc_tag_id;
  const hit = (site?.checkpoints_service || []).find((item) => item.actif !== false && item.role === 'debut' && item.nfc_tag_id);
  return hit?.nfc_tag_id || '';
}

function expectedEndNfc(site) {
  if (site?.nfc_tag_fin_id) return site.nfc_tag_fin_id;
  const hit = (site?.checkpoints_service || []).find((item) => item.actif !== false && item.role === 'fin' && item.nfc_tag_id);
  return hit?.nfc_tag_id || site?.nfc_tag_id || '';
}

export async function verifyNfcProof({ companyId, site, postId, proofs, moment }) {
  if (proofs.nfc_source === 'manual' || proofs.nfc_manual === true) {
    return { ok: false, code: 'preuve_nfc_manuelle', reason: 'La saisie manuelle d’un identifiant NFC n’est pas une preuve de scan.' };
  }
  if (!proofs.nfc_tag_id) return { ok: false, code: 'preuve_nfc_absente', reason: 'Badge NFC obligatoire absent.' };

  const expected = moment === 'end' ? expectedEndNfc(site) : expectedStartNfc(site);
  const pointeaux = await prisma.pointeau.findMany({ where: { companyId } });
  const match = pointeaux.find((row) => row.tagKey && nfcTagsMatch(row.tagKey, proofs.nfc_tag_id));
  if (match) {
    if (match.status !== 'actif') return { ok: false, code: 'preuve_nfc_inactif', reason: 'Pointeau NFC désactivé.' };
    if (match.siteId !== site.id) return { ok: false, code: 'preuve_nfc_autre_site', reason: 'Pointeau d’un autre site.' };
    const data = match.data && typeof match.data === 'object' ? match.data : {};
    if (postId && data.post_id && data.post_id !== postId) {
      return { ok: false, code: 'preuve_nfc_autre_poste', reason: 'Pointeau d’un autre poste.' };
    }
    return {
      ok: true,
      assurance: proofs.nfc_source === 'native' ? 'native_declared' : 'browser_declared',
      note: 'Un identifiant NFC statique ou une lecture déclarée par le navigateur ne garantit pas une lecture physique réelle.',
    };
  }

  if (!expected) {
    return { ok: false, code: 'preuve_nfc_non_verifiable', reason: 'NFC obligatoire non vérifiable : aucun tag de référence sur le site.' };
  }
  if (!nfcTagsMatch(expected, proofs.nfc_tag_id)) {
    const foreign = await prisma.site.findMany({ where: { companyId } });
    const other = foreign
      .map((row) => ({ id: row.id, ...(row.data && typeof row.data === 'object' ? row.data : {}) }))
      .find((row) => row.id !== site.id && nfcTagsMatch(row.nfc_tag_id, proofs.nfc_tag_id));
    if (other) return { ok: false, code: 'preuve_nfc_autre_site', reason: 'Badge NFC d’un autre site.' };
    return { ok: false, code: 'preuve_nfc_invalide', reason: 'Badge NFC incorrect.' };
  }
  return {
    ok: true,
    assurance: proofs.nfc_source === 'native' ? 'native_declared' : 'browser_declared',
    note: 'Un identifiant NFC statique ne garantit pas une lecture physique réelle.',
  };
}
