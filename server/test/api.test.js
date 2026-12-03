import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'code-exam-api-'));
process.env.DB_PATH = path.join(dbDir, 'db.json');
process.env.PROCTOR_KEY = 'test-proctor-key';
process.env.EXAM_CODE = 'TESTCODE';
process.env.SHARE_CODE = 'test-share-code';
process.env.LOCAL_APPROVAL = '1';
delete process.env.OWNER_EMAIL;

const { startServer } = await import('../src/index.js');
const { store } = await import('../src/store.js');

const { server } = startServer(0);
await new Promise((resolve) => server.once('listening', resolve));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

async function call(method, pathname, body, token) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(base + pathname, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  const json = text ? JSON.parse(text) : null;
  return { response, json, text };
}

const pythonSolution = `import sys

data = list(map(int, sys.stdin.read().split()))
n = data[0]
a = data[1:1 + n]
best = cur = a[0]
for value in a[1:]:
    cur = max(value, cur + value)
    best = max(best, cur)
print(best)
`;

after(() => {
  server.close();
  try {
    store.flush();
  } catch {
    // ignore
  }
  fs.rmSync(dbDir, { recursive: true, force: true });
});

test('exam API: auth, run, submit, hidden-test redaction, proctor view', async () => {
  const login = await call('POST', '/api/proctor/login', { key: 'test-proctor-key' });
  assert.equal(login.response.status, 200);
  const proctorToken = login.json.token;

  const started = await call('POST', '/api/proctor/exam/start', { token: proctorToken });
  assert.equal(started.response.status, 200);
  assert.equal(started.json.state.exam.status, 'running');

  const joined = await call('POST', '/api/student/join', {
    name: '测试学生',
    studentNo: '202600000001',
    code: 'TESTCODE',
  });
  assert.equal(joined.response.status, 200);
  const { studentId, token } = joined.json;

  const unauthorized = await call('POST', '/api/student/run', {
    studentId,
    token: 'wrong-token',
    language: 'python',
    code: pythonSolution,
  });
  assert.equal(unauthorized.response.status, 401);

  const run = await call('POST', '/api/student/run', {
    studentId,
    token,
    language: 'python',
    code: pythonSolution,
  });
  assert.equal(run.response.status, 200);
  assert.equal(run.json.result.passedCount, 2);

  const submitted = await call('POST', '/api/student/submit', {
    studentId,
    token,
    language: 'python',
    code: pythonSolution,
  });
  assert.equal(submitted.response.status, 200);
  assert.equal(submitted.json.result.score, 100);
  assert.equal(submitted.json.state.student.status, 'submitted');

  const hiddenTests = submitted.json.result.tests.filter((item) => item.hidden);
  assert.equal(hiddenTests.length, 5);
  for (const item of hiddenTests) {
    assert.equal(item.expected, undefined);
    assert.equal(item.actual, undefined);
    assert.equal(item.input, undefined);
    assert.equal(item.stderr, undefined);
  }
  assert.equal(submitted.json.result.stderr, '');

  const state = await call('GET', `/api/proctor/state?token=${proctorToken}`);
  assert.equal(state.response.status, 200);
  assert.equal(state.json.students.length, 1);
  assert.equal(state.json.students[0].score, 100);
  const questionId = submitted.json.state.exam.questions[0].id;
  assert.equal(
    state.json.students[0].results[questionId].tests.filter((item) => item.hidden)[0].expected.length > 0,
    true,
  );
  assert.ok(state.json.events.some((event) => event.type === 'submit'));

  const config = await call('GET', '/api/config');
  assert.equal(config.json.exam.questions[0].hiddenTests, undefined);
  assert.equal(config.json.exam.questions.length > 0, true);
});

test('exam API: force submit and CSV export', async () => {
  const joined = await call('POST', '/api/student/join', {
    name: '被强制交卷',
    studentNo: '202600000002',
    code: 'TESTCODE',
  });
  assert.equal(joined.response.status, 200);

  const login = await call('POST', '/api/proctor/login', { key: 'test-proctor-key' });
  const proctorToken = login.json.token;
  const forced = await call('POST', `/api/proctor/student/${joined.json.studentId}/force-submit`, {
    token: proctorToken,
  });
  assert.equal(forced.response.status, 200);
  assert.equal(forced.json.state.students.find((item) => item.id === joined.json.studentId).status, 'forced');

  const csv = await fetch(`${base}/api/proctor/export?token=${proctorToken}`);
  const text = await csv.text();
  assert.equal(csv.status, 200);
  assert.match(text, /学号/);
  assert.match(text, /202600000002/);
});

test('exam API: rejects a non-12-digit student number and a name over 12 characters', async () => {
  const badNumber = await call('POST', '/api/student/join', {
    name: '测试学生',
    studentNo: '20260000001',
    code: 'TESTCODE',
  });
  assert.equal(badNumber.response.status, 400);
  assert.match(badNumber.json.error, /12/);

  const badName = await call('POST', '/api/student/join', {
    name: '一二三四五六七八九十一二三',
    studentNo: '202600000004',
    code: 'TESTCODE',
  });
  assert.equal(badName.response.status, 400);
  assert.match(badName.json.error, /姓名/);
});

test('exam API: code and submit are accepted in the short end-of-exam grace window', async () => {
  const joined = await call('POST', '/api/student/join', {
    name: '自动交卷学生',
    studentNo: '202600000003',
    code: 'TESTCODE',
  });
  assert.equal(joined.response.status, 200);

  const login = await call('POST', '/api/proctor/login', { key: 'test-proctor-key' });
  const proctorToken = login.json.token;
  const ended = await call('POST', '/api/proctor/exam/end', { token: proctorToken });
  assert.equal(ended.response.status, 200);
  assert.equal(ended.json.state.exam.status, 'ended');

  const saved = await call('POST', '/api/student/save', {
    studentId: joined.json.studentId,
    token: joined.json.token,
    language: 'python',
    code: pythonSolution,
  });
  assert.equal(saved.response.status, 200);

  const submitted = await call('POST', '/api/student/submit', {
    studentId: joined.json.studentId,
    token: joined.json.token,
    language: 'python',
    code: pythonSolution,
  });
  assert.equal(submitted.response.status, 200);
  assert.equal(submitted.json.result.score, 100);
  assert.equal(submitted.json.state.student.status, 'submitted');
});

test('exam API: local approval rotates credentials without sending email', async () => {
  const login = await call('POST', '/api/proctor/login', { key: 'test-proctor-key' });
  const proctorToken = login.json.token;

  const requested = await call('POST', '/api/proctor/credentials/request', {
    token: proctorToken,
    currentKey: 'test-proctor-key',
    joinCode: 'newcode1',
    proctorKey: 'new-proctor-key',
    confirmKey: 'new-proctor-key',
  });
  assert.equal(requested.response.status, 200);
  assert.equal(requested.json.localApproval, true);
  assert.equal(typeof requested.json.approvePath, 'string');
  assert.equal(typeof requested.json.rejectPath, 'string');
  assert.equal(requested.json.state.credentialRequests[0].status, 'pending');
  assert.equal(store.checkProctorKey('new-proctor-key'), false);

  const noShareCode = await fetch(`${base}${requested.json.approvePath.replace(/&sharecode=[^&]+$/, '')}`);
  assert.equal(noShareCode.status, 403);

  const approvedResponse = await fetch(`${base}${requested.json.approvePath}`);
  assert.equal(approvedResponse.status, 200);
  assert.match(await approvedResponse.text(), /已批准修改/);
  assert.equal(store.data.exam.joinCode, 'NEWCODE1');
  assert.equal(store.checkProctorKey('new-proctor-key'), true);
  assert.equal(store.checkProctorKey('test-proctor-key'), false);
  assert.equal(store.data.proctorTokens.length, 0);
  assert.equal(store.proctorView().credentialRequests[0].status, 'approved');
});