#!/usr/bin/env node
import { assertLocalTestDatabase } from '../src/lib/localDbGuard.js';

const info = assertLocalTestDatabase(process.env.DATABASE_URL);
console.log(`Base locale autorisée : hôte=${info.host} port=${info.port} base=${info.database} user=${info.user}`);
