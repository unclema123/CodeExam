// 用参考解验证 5 道题的样例与隐藏用例是否真的能过
import fs from 'node:fs';
import { runCode } from '../server/src/runner.js';

const db = JSON.parse(fs.readFileSync('server/data/db.json', 'utf8'));

const solutions = {
  'q-ab': `a, b = map(int, input().split())
print(a + b)`,
  'q-sum': `n = int(input())
print(n * (n + 1) // 2)`,
  'q-circle': `r = int(input())
print(f"{3.141592653589793 * r * r:.7f}")`,
  'q-fib': `n = int(input())
if n <= 2:
    print(1)
else:
    a = b = 1
    for _ in range(3, n + 1):
        a, b = b, (a + b) % 10007
    print(b)`,
  'q-leap': `y = int(input())
print("yes" if (y % 4 == 0 and y % 100 != 0) or y % 400 == 0 else "no")`,
};

for (const question of db.exam.questions) {
  const code = solutions[question.id];
  const tests = [...question.sampleTests, ...question.hiddenTests].map((t) => ({
    ...t,
    input: t.input ?? '',
  }));
  const result = await runCode('python', code, tests, { compare: question.compare });
  const bad = result.tests.filter((t) => !t.passed);
  console.log(
    `${question.id.padEnd(9)} ${question.compare.padEnd(12)} ${result.passedCount}/${result.totalCount}` +
      (bad.length ? `  FAIL: ${bad.map((t) => `${t.name}=${t.status}(${JSON.stringify(t.firstDiff)})`).join(', ')}` : '  OK'),
  );
  if (bad.length) {
    for (const t of bad) {
      console.log('   期望:', JSON.stringify(t.expected), '实际:', JSON.stringify(t.actual));
    }
  }
}