import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'code-exam-blank-'));
process.env.DB_PATH = path.join(dbDir, 'db.json');
process.env.PROCTOR_KEY = 'k';
process.env.EXAM_CODE = 'C';

const { store } = await import('../src/store.js');

after(() => fs.rmSync(dbDir, { recursive: true, force: true }));

test('填空题：答案不下发学生端', () => {
  store.updateExam({
    questions: [
      {
        id: 'q1',
        type: 'blank',
        title: '继电器',
        statement: 'CPU 中的运算器负责 ___。',
        compare: 'ignoreCase',
        blanks: [
          { label: '第 1 空', answer: '算术运算' },
          { label: '第 2 空', answer: 'logical' },
        ],
        sampleTests: [],
        hiddenTests: [],
      },
    ],
  });
  const publicQuestion = store.publicExam().questions[0];
  assert.equal(publicQuestion.type, 'blank');
  assert.equal(publicQuestion.blanks.length, 2);
  assert.equal(publicQuestion.blanks[0].answer, undefined);
  assert.equal(publicQuestion.blanks[0].label, '第 1 空');
});

test('填空题：一个空都不能少，答案会被裁剪', () => {
  assert.throws(() =>
    store.updateExam({
      questions: [{ id: 'q1', type: 'blank', title: 't', blanks: [{ answer: '   ' }] }],
    }),
  );
});

test('多次提交：成绩取最高，记录尝试次数', () => {
  const student = store.joinStudent({ name: '张三', studentNo: '202500000001', code: 'C' });
  const run = (score) => ({
    phase: 'done',
    passed: score === 100,
    passedCount: score === 100 ? 2 : 1,
    totalCount: 2,
    score,
    durationMs: 10,
    diagnostics: [],
    tests: [],
    stdout: '',
    stderr: '',
    message: '',
  });

  store.recordSubmission(student, { questionId: 'q1', language: 'blank', code: '[]', result: run(50) });
  assert.equal(student.results.q1.score, 50);
  assert.equal(student.results.q1.attempts, 1);

  store.recordSubmission(student, { questionId: 'q1', language: 'blank', code: '[]', result: run(100) });
  assert.equal(student.results.q1.score, 100, '更好的成绩会覆盖');
  assert.equal(student.results.q1.attempts, 2);

  store.recordSubmission(student, { questionId: 'q1', language: 'blank', code: '[]', result: run(0) });
  assert.equal(student.results.q1.score, 100, '更差的成绩不覆盖');
  assert.equal(student.results.q1.attempts, 3);
  assert.equal(student.results.q1.lastScore, 0);

  assert.equal(store.scoreStudent(student), 100);
});