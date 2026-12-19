#!/usr/bin/env node
import { assertLocalTestDatabase } from '../src/lib/localDbGuard.js';
import { runHistoricalRecovery } from '../src/lib/historicalRecovery.js';
import { prisma } from '../src/lib/prisma.js';

assertLocalTestDatabase();
const report = await runHistoricalRecovery();
console.log(JSON.stringify(report, null, 2));
await prisma.$disconnect();
