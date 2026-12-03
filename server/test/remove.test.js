import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'code-exam-remove-'));
process.env.DB_PATH = path.join(dbDir, 'db.json');
process.env.PROCTOR_KEY = 'remove-proctor-key';
process.env.EXAM_CODE = 'REMOVE1';
process.env.SHARE_CODE = 'remove-share-code';
process.env.LOCAL_APPROVAL = '1';
delete process.env.OWNER_EMAIL;

const { startServer } = await import('../src/index.js');
const { store } = await import('../src/store.js');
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
  return { response, json: text ? JSON.parse(text) : null, text };
}

after(() => {
  server.close();
  try {
    store.flush();
  } catch {
    // ignore
  }
  fs.rmSync(dbDir, { recursive: true, force: true });
});

test('proctor can remove a student, block re-entry, and restore entry after reset', async () => {
  const login = await call('POST', '/api/proctor/login', { key: 'remove-proctor-key' });
  assert.equal(login.response.status, 200);
  const proctorToken = login.json.token;

  const joined = await call('POST', '/api/student/join', {
    name: '被剔除考生',
    studentNo: '202600000055',
    code: 'REMOVE1',
  });
  assert.equal(joined.response.status, 200);
  const { studentId, token: studentToken } = joined.json;

  const before = await call('GET', `/api/proctor/state?token=${proctorToken}`);
  assert.equal(before.json.students.length, 1);
  assert.equal(before.json.stats.total, 1);

  const removed = await call('POST', `/api/proctor/student/${studentId}/remove`, {
    token: proctorToken,
  });
  assert.equal(removed.response.status, 200);
  assert.equal(removed.json.state.students.length, 0);
  assert.equal(removed.json.state.stats.total, 0);
  assert.ok(removed.json.state.events.some((event) => event.type === 'removed'));
  assert.ok(
    removed.json.state.events.some(
      (event) => event.type === 'removed' && event.studentName === '被剔除考生',
    ),
  );

  const studentState = await call(
    'GET',
    `/api/student/state?studentId=${encodeURIComponent(studentId)}&token=${encodeURIComponent(studentToken)}`,
  );
  assert.equal(studentState.response.status, 401);

  const rejoin = await call('POST', '/api/student/join', {
    name: '被剔除考生',
    studentNo: '202600000055',
    code: 'REMOVE1',
  });
  assert.equal(rejoin.response.status, 400);
  assert.match(rejoin.json.error, /剔除/);

  const csvResponse = await fetch(
    `${base}/api/proctor/export?token=${encodeURIComponent(proctorToken)}`,
  );
  const csv = await csvResponse.text();
  assert.equal(csvResponse.status, 200);
  assert.equal(csv.includes('202600000055'), false);
  assert.equal(csv.includes('被剔除考生'), false);

  const reset = await call('POST', '/api/proctor/exam/reset', { token: proctorToken });
  assert.equal(reset.response.status, 200);
  const rejoined = await call('POST', '/api/student/join', {
    name: '被剔除考生',
    studentNo: '202600000055',
    code: 'REMOVE1',
  });
  assert.equal(rejoined.response.status, 200);
  assert.equal(rejoined.json.studentId !== studentId, true);
});