import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'code-exam-multi-'));
process.env.DB_PATH = path.join(dbDir, 'db.json');
process.env.PROCTOR_KEY = 'multi-proctor-key';
process.env.EXAM_CODE = 'MULTI1';
process.env.SHARE_CODE = 'multi-share-code';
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
  return { response, json: text ? JSON.parse(text) : null };
}

const questions = [
  {
    id: 'q-sum',
    title: '两数之和',
    statement: '输出两个整数的和。',
    inputFormat: '两个整数',
    outputFormat: '一个整数',
    constraints: '绝对值不超过 10^9',
    sampleTests: [{ name: '样例 1', input: '1 2\n', output: '3\n' }],
    hiddenTests: [{ name: '隐藏 1', input: '-5 8\n', output: '3\n' }],
  },
  {
    id: 'q-product',
    title: '两数之积',
    statement: '输出两个整数的积。',
    inputFormat: '两个整数',
    outputFormat: '一个整数',
    constraints: '绝对值不超过 10^9',
    sampleTests: [{ name: '样例 1', input: '3 4\n', output: '12\n' }],
    hiddenTests: [{ name: '隐藏 1', input: '-2 6\n', output: '-12\n' }],
  },
];

const sumSolution = `a, b = map(int, input().split())
print(a + b)
`;
const productSolution = `a, b = map(int, input().split())
print(a * b)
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

test('multi-question exam: authoring limit, switching, separate submissions, aggregate score', async () => {
  const login = await call('POST', '/api/proctor/login', { key: 'multi-proctor-key' });
  assert.equal(login.response.status, 200);
  const proctorToken = login.json.token;

  const tooMany = Array.from({ length: 101 }, (_, index) => ({
    id: `q-${index + 1}`,
    title: `题 ${index + 1}`,
    statement: 'x',
    inputFormat: '',
    outputFormat: '',
    constraints: '',
    sampleTests: [],
    hiddenTests: [],
  }));
  const rejected = await call('PUT', '/api/proctor/exam', {
    token: proctorToken,
    questions: tooMany,
  });
  assert.equal(rejected.response.status, 400);
  assert.match(rejected.json.error, /100/);

  const exactlyHundred = await call('PUT', '/api/proctor/exam', {
    token: proctorToken,
    questions: tooMany.slice(0, 100),
  });
  assert.equal(exactlyHundred.response.status, 200);
  assert.equal(exactlyHundred.json.state.exam.questions.length, 100);

  const updated = await call('PUT', '/api/proctor/exam', {
    token: proctorToken,
    title: '多题考试',
    durationMinutes: 90,
    joinCode: 'MULTI1',
    allowedLanguages: ['python'],
    questions,
  });
  assert.equal(updated.response.status, 200);
  assert.equal(updated.json.state.exam.questions.length, 2);
  assert.equal(updated.json.state.exam.questions[0].id, 'q-sum');

  const publicConfig = await call('GET', '/api/config');
  assert.equal(publicConfig.response.status, 200);
  assert.equal(publicConfig.json.exam.questions.length, 2);
  assert.equal(publicConfig.json.exam.questions[0].hiddenTests, undefined);

  const started = await call('POST', '/api/proctor/exam/start', { token: proctorToken });
  assert.equal(started.response.status, 200);
  assert.equal(started.json.state.exam.status, 'running');

  const joined = await call('POST', '/api/student/join', {
    name: '多题学生',
    studentNo: '202600000099',
    code: 'MULTI1',
  });
  assert.equal(joined.response.status, 200);
  const { studentId, token } = joined.json;
  assert.equal(joined.json.state.exam.questions.length, 2);

  const firstRun = await call('POST', '/api/student/run', {
    studentId,
    token,
    questionId: 'q-sum',
    language: 'python',
    code: sumSolution,
  });
  assert.equal(firstRun.response.status, 200);
  assert.equal(firstRun.json.result.passedCount, 1);

  const firstSubmit = await call('POST', '/api/student/submit', {
    studentId,
    token,
    questionId: 'q-sum',
    language: 'python',
    code: sumSolution,
  });
  assert.equal(firstSubmit.response.status, 200);
  assert.equal(firstSubmit.json.state.student.status, 'partial');
  assert.equal(firstSubmit.json.state.student.answeredCount, 1);
  assert.equal(firstSubmit.json.state.student.score, 50);

  const repeat = await call('POST', '/api/student/submit', {
    studentId,
    token,
    questionId: 'q-sum',
    language: 'python',
    code: sumSolution,
  });
  // 允许重复提交：第二次仍然 200，并记一次尝试
  assert.equal(repeat.response.status, 200);
  assert.equal(repeat.json.result.attempts, 2);
  assert.equal(repeat.json.state.student.score, 50);

  const secondRun = await call('POST', '/api/student/run', {
    studentId,
    token,
    questionId: 'q-product',
    language: 'python',
    code: productSolution,
  });
  assert.equal(secondRun.response.status, 200);

  const secondSubmit = await call('POST', '/api/student/submit', {
    studentId,
    token,
    questionId: 'q-product',
    language: 'python',
    code: productSolution,
  });
  assert.equal(secondSubmit.response.status, 200);
  assert.equal(secondSubmit.json.state.student.status, 'submitted');
  assert.equal(secondSubmit.json.state.student.answeredCount, 2);
  assert.equal(secondSubmit.json.state.student.score, 100);
  assert.equal(secondSubmit.json.state.student.submittedQuestionIds.length, 2);

  const proctorState = await call('GET', `/api/proctor/state?token=${proctorToken}`);
  assert.equal(proctorState.response.status, 200);
  const student = proctorState.json.students.find((item) => item.id === studentId);
  assert.equal(student.score, 100);
  assert.equal(student.answeredCount, 2);
  assert.equal(student.results['q-sum'].score, 100);
  assert.equal(student.results['q-product'].score, 100);
  assert.equal(proctorState.json.stats.totalQuestions, 2);
});

test('multi-question exam: code is stored separately for each question', async () => {
  const login = await call('POST', '/api/proctor/login', { key: 'multi-proctor-key' });
  const proctorToken = login.json.token;
  const joined = await call('POST', '/api/student/join', {
    name: '分题代码学生',
    studentNo: '202600000098',
    code: 'MULTI1',
  });
  assert.equal(joined.response.status, 200);
  const { studentId, token } = joined.json;

  const first = await call('POST', '/api/student/save', {
    studentId,
    token,
    questionId: 'q-sum',
    language: 'python',
    code: 'print("sum")\n',
  });
  assert.equal(first.response.status, 200);
  const second = await call('POST', '/api/student/save', {
    studentId,
    token,
    questionId: 'q-product',
    language: 'python',
    code: 'print("product")\n',
  });
  assert.equal(second.response.status, 200);

  const state = await call('GET', `/api/proctor/state?token=${proctorToken}`);
  const student = state.json.students.find((item) => item.id === studentId);
  assert.equal(student.codes['q-sum'].python, 'print("sum")\n');
  assert.equal(student.codes['q-product'].python, 'print("product")\n');
});