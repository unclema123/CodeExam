// 生成 5 道蓝桥杯入门题，写入开发库和发布包数据库
import fs from 'node:fs';
import path from 'node:path';
import { createSeed } from '../server/src/seed.js';

const ROOT = process.cwd();

const fibMod = (n, mod = 10007) => {
  let a = 1n;
  let b = 1n;
  if (n === 1 || n === 2) return 1;
  for (let i = 3; i <= n; i += 1) {
    const c = (a + b) % BigInt(mod);
    a = b;
    b = c;
  }
  return Number(b);
};

const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const circleArea = (r) => (Math.PI * r * r).toFixed(7);

const questions = [
  {
    id: 'q-ab',
    title: 'A+B 问题',
    statement: '输入两个整数 a 和 b，输出它们的和。',
    inputFormat: '一行两个整数 a 和 b，中间用一个空格分隔。',
    outputFormat: '一个整数，表示 a + b 的值。',
    constraints:
      '−10^9 ≤ a, b ≤ 10^9。结果可能超出 32 位整数范围，C/C++ 请用 long long，Java 请用 long。',
    compare: 'strict',
    sampleTests: [
      { name: '样例 1', input: '3 5\n', output: '8\n' },
      { name: '样例 2', input: '-5 12\n', output: '7\n' },
    ],
    hiddenTests: [
      { name: '隐藏 1 · 全零', input: '0 0\n', output: '0\n', hidden: true },
      { name: '隐藏 2 · 正数上界', input: '1000000000 1000000000\n', output: '2000000000\n', hidden: true },
      { name: '隐藏 3 · 负数下界', input: '-1000000000 -1000000000\n', output: '-2000000000\n', hidden: true },
    ],
  },
  {
    id: 'q-sum',
    title: '序列求和',
    statement: '求 1 + 2 + 3 + … + n 的值。',
    inputFormat: '一行一个整数 n。',
    outputFormat: '一个整数，表示 1 到 n 的和。',
    constraints: '1 ≤ n ≤ 10^9。结果最大约 5×10^17，C/C++ 用 long long，Java 用 long。',
    compare: 'strict',
    sampleTests: [
      { name: '样例 1', input: '3\n', output: '6\n' },
      { name: '样例 2', input: '100\n', output: '5050\n' },
    ],
    hiddenTests: [
      { name: '隐藏 1 · n=1', input: '1\n', output: '1\n', hidden: true },
      { name: '隐藏 2 · 上界', input: '1000000000\n', output: '500000000500000000\n', hidden: true },
    ],
  },
  {
    id: 'q-circle',
    title: '圆的面积',
    statement:
      '给定圆的半径 r，求圆的面积。圆周率取 π = 3.141592653589793。',
    inputFormat: '一行一个整数 r，表示圆的半径。',
    outputFormat: '输出一行，包含一个实数，四舍五入保留 7 位小数，表示圆的面积。',
    constraints: '1 ≤ r ≤ 10^4。',
    compare: 'float',
    sampleTests: [
      { name: '样例 1', input: '1\n', output: circleArea(1) + '\n' },
      { name: '样例 2', input: '2\n', output: circleArea(2) + '\n' },
    ],
    hiddenTests: [
      { name: '隐藏 1 · r=3', input: '3\n', output: circleArea(3) + '\n', hidden: true },
      { name: '隐藏 2 · r=10', input: '10\n', output: circleArea(10) + '\n', hidden: true },
      { name: '隐藏 3 · r=10000', input: '10000\n', output: circleArea(10000) + '\n', hidden: true },
    ],
  },
  {
    id: 'q-fib',
    title: 'Fibonacci 数列',
    statement:
      'Fibonacci 数列的递推公式为 F(n) = F(n−1) + F(n−2)，其中 F(1) = F(2) = 1。给定 n，求 F(n) 除以 10007 的余数。',
    inputFormat: '一行一个整数 n。',
    outputFormat: '一个整数，表示 F(n) mod 10007。',
    constraints: '1 ≤ n ≤ 1,000,000。直接递归会超时或栈溢出，请用循环。',
    compare: 'strict',
    sampleTests: [
      { name: '样例 1', input: '10\n', output: `${fibMod(10)}\n` },
      { name: '样例 2', input: '22\n', output: `${fibMod(22)}\n` },
    ],
    hiddenTests: [
      { name: '隐藏 1 · n=1', input: '1\n', output: '1\n', hidden: true },
      { name: '隐藏 2 · n=2', input: '2\n', output: '1\n', hidden: true },
      { name: '隐藏 3 · 上界', input: '1000000\n', output: `${fibMod(1000000)}\n`, hidden: true },
    ],
  },
  {
    id: 'q-leap',
    title: '闰年判断',
    statement:
      '给定一个年份 y，判断它是不是闰年。闰年的条件是：能被 4 整除且不能被 100 整除，或者能被 400 整除。',
    inputFormat: '一行一个整数 y，表示年份。',
    outputFormat: '如果是闰年输出 yes，否则输出 no（不区分大小写）。',
    constraints: '1900 ≤ y ≤ 9999。',
    compare: 'ignoreCase',
    sampleTests: [
      { name: '样例 1', input: '2020\n', output: 'yes\n' },
      { name: '样例 2', input: '1900\n', output: 'no\n' },
    ],
    hiddenTests: [
      { name: '隐藏 1 · 整百年闰年', input: '2000\n', output: 'yes\n', hidden: true },
      { name: '隐藏 2 · 平年', input: '2023\n', output: 'no\n', hidden: true },
      { name: '隐藏 3 · 整百平年', input: '2100\n', output: 'no\n', hidden: true },
    ],
  },
];

// 自检：年份与圆面积计算
if (!isLeap(2020) || isLeap(1900) || !isLeap(2000) || isLeap(2023) || isLeap(2100)) {
  throw new Error('闰年判断自检失败');
}

const db = createSeed();
db.exam.title = '蓝桥杯入门 5 题';
db.exam.status = 'waiting';
db.exam.durationMinutes = 60;
db.exam.startsAt = null;
db.exam.endsAt = null;
db.exam.questions = questions;
db.exam.allowedLanguages = Object.keys(db.starterCodes ?? {});
db.students = [];
db.events = [];
db.submissions = [];
db.credentialRequests = [];

const targets = [
  path.join(ROOT, 'server', 'data', 'db.json'),
  path.join(ROOT, 'release', 'CodeExam-Windows', 'server', 'data', 'db.json'),
];

for (const target of targets) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify(db, null, 2), 'utf8');
  console.log('wrote', target);
}

console.log('questions:', questions.map((q) => `${q.id}(${q.sampleTests.length}+${q.hiddenTests.length})`).join(', '));
console.log('fib(1000000) mod 10007 =', fibMod(1000000));
console.log('circle 10000 =', circleArea(10000));