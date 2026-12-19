#!/usr/bin/env node
/**
 * Inventaire local des fichiers. N'attribue aucun propriétaire sans référence unique.
 * Usage : DATABASE_URL=... node scripts/inventory-uploads.js
 */
import { readdirSync, statSync } from 'fs';
import { join, relative } from 'path';
import { assertLocalTestDatabase } from '../src/lib/localDbGuard.js';
import { UPLOAD_DIR } from '../src/lib/upload.js';
import { findFileReferences } from '../src/lib/fileAccess.js';
import { prisma } from '../src/lib/prisma.js';

assertLocalTestDatabase();

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const stat = statSync(full);
    if (stat.isDirectory()) walk(full, acc);
    else acc.push(relative(UPLOAD_DIR, full).replace(/\\/g, '/'));
  }
  return acc;
}

const files = existsUploads() ? walk(UPLOAD_DIR) : [];
const report = [];

for (const storageKey of files) {
  const refs = await findFileReferences(storageKey);
  const companies = [...new Set(refs.map((hit) => hit.companyId).filter(Boolean))];
  let ownerStatus = 'unowned';
  let companyId = null;
  if (companies.length === 1) {
    ownerStatus = 'referenced';
    companyId = companies[0];
  } else if (companies.length > 1) {
    ownerStatus = 'ambiguous';
  }
  report.push({
    storageKey,
    ownerStatus,
    companyId,
    references: refs.map((hit) => ({ entity: hit.entity, id: hit.record.id, companyId: hit.companyId })),
  });
}

console.log(JSON.stringify({ uploadDir: UPLOAD_DIR, count: report.length, files: report }, null, 2));
await prisma.$disconnect();

function existsUploads() {
  try {
    return statSync(UPLOAD_DIR).isDirectory();
  } catch {
    return false;
  }
}
