import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'code-exam-account-'));
process.env.DB_PATH = path.join(dbDir, 'db.json');
process.env.PROCTOR_KEY = 'test-proctor-key';
process.env.EXAM_CODE = 'TESTCODE';

const { startServer } = await import('../src/index.js');

const { server } = startServer(0);
await new Promise((resolve) => server.once('listening', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

async function call(method, pathname, body) {
  const response = await fetch(base + pathname, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : null };
}

after(() => {
  server.close();
  fs.rmSync(dbDir, { recursive: true, force: true });
});

test('account: register, login, and weekly entries are private to the owner', async () => {
  const alice = await call('POST', '/api/account/register', {
    username: 'alice_test',
    password: 'secret123',
    displayName: '甲同学',
  });
  assert.equal(alice.status, 200);
  const bob = await call('POST', '/api/account/register', {
    username: 'bob_test',
    password: 'secret123',
    displayName: '乙同学',
  });
  assert.equal(bob.status, 200);

  const duplicate = await call('POST', '/api/account/register', {
    username: 'ALICE_TEST',
    password: 'secret123',
  });
  assert.equal(duplicate.status, 400);

  const login = await call('POST', '/api/account/login', {
    username: 'alice_test',
    password: 'secret123',
  });
  assert.equal(login.status, 200);
  const { accountId, token } = login.json;

  const saved = await call('PUT', '/api/account/weekly', {
    accountId,
    token,
    content: '这周把组成原理的进位链过了一遍。',
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.weeks.length, 1);

  const mine = await call(
    'GET',
    `/api/account/weekly?accountId=${accountId}&token=${token}`,
  );
  assert.equal(mine.status, 200);
  assert.equal(mine.json.weeks.length, 1);

  // 用 A 的令牌去读 B 的账号必须被拒绝
  const cross = await call(
    'GET',
    `/api/account/weekly?accountId=${bob.json.accountId}&token=${token}`,
  );
  assert.equal(cross.status, 401);

  const anon = await call('GET', '/api/proctor/weekly');
  assert.equal(anon.status, 401);
});

test('account: proctor can read every account weekly log', async () => {
  const login = await call('POST', '/api/proctor/login', { key: 'test-proctor-key' });
  assert.equal(login.status, 200);
  const token = login.json.token;

  const overview = await call('GET', `/api/proctor/weekly?token=${token}`);
  assert.equal(overview.status, 200);
  const alice = overview.json.accounts.find((item) => item.username === 'alice_test');
  const bob = overview.json.accounts.find((item) => item.username === 'bob_test');
  assert.ok(alice);
  assert.ok(bob);
  assert.equal(alice.weeks.length, 1);
  assert.equal(bob.weeks.length, 0);
  assert.match(alice.weeks[0].content, /组成原理/);
});

test('account: deleting the weekly entry removes it', async () => {
  const login = await call('POST', '/api/account/login', {
    username: 'alice_test',
    password: 'secret123',
  });
  const { accountId, token } = login.json;
  const view = await call('GET', `/api/account/weekly?accountId=${accountId}&token=${token}`);
  const entry = view.json.weeks[0];

  const removed = await call('DELETE', `/api/account/weekly/${entry.id}`, {
    accountId,
    token,
  });
  assert.equal(removed.status, 200);
  assert.equal(removed.json.weeks.length, 0);
});
