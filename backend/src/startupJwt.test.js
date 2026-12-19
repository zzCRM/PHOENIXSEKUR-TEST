import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function runBoot(env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['src/index.js'], {
      cwd: root,
      env: { ...process.env, ...env, PORT: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
    }, 4000);
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.stderr.on('data', (chunk) => { out += chunk; });
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve({ code, out });
    });
  });
}

test('le serveur refuse de démarrer en production sans JWT_SECRET robuste', async () => {
  const missing = await runBoot({ NODE_ENV: 'production', JWT_SECRET: '' });
  assert.notEqual(missing.code, 0);
  assert.match(missing.out, /JWT_SECRET/);
  assert.doesNotMatch(missing.out, /dev-secret-change-me/);

  const weak = await runBoot({ NODE_ENV: 'production', JWT_SECRET: 'dev-secret-change-me' });
  assert.notEqual(weak.code, 0);
  assert.match(weak.out, /développement|JWT_SECRET/);

  const short = await runBoot({ NODE_ENV: 'production', JWT_SECRET: 'trop-court' });
  assert.notEqual(short.code, 0);
  assert.match(short.out, /trop court|JWT_SECRET/);
});

test('le domaine de production refuse aussi un secret absent, même sans NODE_ENV', async () => {
  const missing = await runBoot({
    NODE_ENV: '',
    DOMAIN: 'app.phoenixsekur.com',
    JWT_SECRET: '',
  });
  assert.notEqual(missing.code, 0);
  assert.match(missing.out, /JWT_SECRET/);
});

test('un JWT signé avec un secret n’est plus valide après changement de secret', async () => {
  const jwt = (await import('jsonwebtoken')).default;
  const { getJwtSecret } = await import('./lib/runtimeConfig.js');
  const secretA = getJwtSecret({ NODE_ENV: 'test', JWT_SECRET: 'lot0-test-secret-value-32chars!!' });
  const secretB = getJwtSecret({ NODE_ENV: 'test', JWT_SECRET: 'lot0-other-secret-value-32chars!' });
  const token = jwt.sign({ sub: 'u1', role: 'admin' }, secretA, { expiresIn: '7d' });
  assert.equal(jwt.verify(token, secretA).sub, 'u1');
  assert.throws(() => jwt.verify(token, secretB));
});
