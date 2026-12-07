// 走完整 HTTP 流程：进场 → 逐题运行/提交，确认判题与打分
const BASE = 'http://127.0.0.1:4418';
const post = async (p, body) => {
  const r = await fetch(BASE + p, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  return { s: r.status, d: await r.json().catch(() => null) };
};

const login = await post('/api/proctor/login', { key: 'proctor2026' });
const token = login.d.token;
await post('/api/proctor/exam/reset', { token });
await post('/api/proctor/exam/start', { token });

const join = await post('/api/student/join', {
  name: '验证同学',
  studentNo: '202501702069',
  code: 'EXAM2026',
});
const { studentId, token: stoken } = join.d;

const answers = {
  'q-ab': `a, b = map(int, input().split())\nprint(a + b)`,
  'q-sum': `n = int(input())\nprint(n * (n + 1) // 2)`,
  'q-circle': `r = int(input())\nprint(f"{3.141592653589793 * r * r:.7f}")`,
  'q-fib': `n = int(input())\na = b = 1\nif n <= 2:\n    print(1)\nelse:\n    for _ in range(3, n + 1):\n        a, b = b, (a + b) % 10007\n    print(b)`,
  'q-leap': `y = int(input())\nprint("yes" if (y % 4 == 0 and y % 100 != 0) or y % 400 == 0 else "no")`,
};

for (const [questionId, code] of Object.entries(answers)) {
  const r = await post('/api/student/submit', {
    studentId,
    token: stoken,
    questionId,
    language: 'python',
    code,
  });
  console.log(questionId, '→', r.s, `${r.d?.result?.passedCount}/${r.d?.result?.totalCount}`, 'score', r.d?.result?.score);
}

const state = await fetch(`${BASE}/api/student/state?studentId=${studentId}&token=${stoken}`).then((r) => r.json());
console.log('总分:', state.student.score, '| 状态:', state.student.status, '| 已提交:', state.student.submittedQuestionIds.length);