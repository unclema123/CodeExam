import assert from 'node:assert/strict';
import test from 'node:test';
import { LANGUAGES } from '../src/languages.js';
import { normalizeOutput, runCode } from '../src/runner.js';

const tests = [
  { name: 'sample 1', input: '5\n-2 1 -3 4 -1\n', output: '4\n' },
  { name: 'sample 2', input: '3\n-5 -2 -9\n', output: '-2\n' },
];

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

const javaSolution = `import java.util.*;

public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        int n = sc.nextInt();
        long[] a = new long[n];
        for (int i = 0; i < n; i++) a[i] = sc.nextLong();
        long best = a[0], cur = a[0];
        for (int i = 1; i < n; i++) {
            cur = Math.max(a[i], cur + a[i]);
            best = Math.max(best, cur);
        }
        System.out.println(best);
    }
}
`;

test('normalizeOutput ignores trailing spaces and blank lines', () => {
  assert.equal(normalizeOutput('1 2  \r\n3\n\n'), '1 2\n3');
  assert.equal(normalizeOutput('4\n'), '4');
});

test('python runs against all sample tests', async () => {
  const result = await runCode('python', pythonSolution, tests);
  assert.equal(result.phase, 'done');
  assert.equal(result.passed, true);
  assert.equal(result.passedCount, 2);
  assert.equal(result.totalCount, 2);
  assert.deepEqual(result.diagnostics, []);
});

test('python reports a runtime error with a line number', async () => {
  const result = await runCode('python', 'x = 1\nprint(1 / 0)\n', [tests[0]]);
  assert.equal(result.phase, 'done');
  assert.equal(result.passed, false);
  assert.equal(result.tests[0].status, 'runtime_error');
  assert.equal(result.tests[0].diagnostics[0].line, 2);
  assert.match(result.tests[0].diagnostics[0].message, /division by zero/i);
});

test('javascript reports a syntax error with a line number', async () => {
  const result = await runCode('javascript', 'const x = ;\n', [tests[0]]);
  assert.equal(result.phase, 'compile');
  assert.equal(result.passed, false);
  assert.ok(result.diagnostics.length > 0);
  assert.equal(result.diagnostics[0].line, 1);
});

test('javascript runs against all sample tests', async () => {
  const code = `const fs = require('node:fs');
const data = fs.readFileSync(0, 'utf8').trim().split(/\\s+/).map(Number);
const n = data[0];
const a = data.slice(1, 1 + n);
let best = a[0], cur = a[0];
for (let i = 1; i < n; i++) {
  cur = Math.max(a[i], cur + a[i]);
  best = Math.max(best, cur);
}
console.log(best);
`;
  const result = await runCode('javascript', code, tests);
  assert.equal(result.phase, 'done');
  assert.equal(result.passed, true);
  assert.equal(result.passedCount, 2);
});

test('java compiles, runs, and reports compile errors in English', { skip: !LANGUAGES.java.available }, async () => {
  const good = await runCode('java', javaSolution, tests);
  assert.equal(good.phase, 'done');
  assert.equal(good.passed, true);
  assert.equal(good.passedCount, 2);

  const broken = `public class Main {
    public static void main(String[] args) {
        int x = ;
    }
}
`;
  const bad = await runCode('java', broken, [tests[0]]);
  assert.equal(bad.phase, 'compile');
  assert.ok(bad.diagnostics.length > 0);
  assert.equal(bad.diagnostics[0].line, 3);
  assert.match(bad.diagnostics[0].message, /error|illegal|expected/i);
});

test('empty code is rejected before spawning a process', async () => {
  const result = await runCode('python', '   \n', [tests[0]]);
  assert.equal(result.phase, 'compile');
  assert.equal(result.message, '请先编写代码');
});

test('cpp compiles and runs against all sample tests', { skip: !LANGUAGES.cpp.available }, async () => {
  const code = `#include <iostream>
using namespace std;

int main() {
    int n;
    if (!(cin >> n)) return 1;
    long long value, best, cur;
    cin >> value;
    best = cur = value;
    for (int i = 1; i < n; i++) {
        cin >> value;
        cur = max(value, cur + value);
        best = max(best, cur);
    }
    cout << best << "\\n";
    return 0;
}
`;
  const result = await runCode('cpp', code, tests);
  assert.equal(result.phase, 'done');
  assert.equal(result.passed, true);
  assert.equal(result.passedCount, 2);
});

test('c compiles and runs against all sample tests', { skip: !LANGUAGES.c.available }, async () => {
  const code = `#include <stdio.h>

int main(void) {
    int n;
    if (scanf("%d", &n) != 1) return 1;
    long long value, best, cur;
    if (scanf("%lld", &value) != 1) return 1;
    best = cur = value;
    for (int i = 1; i < n; i++) {
        if (scanf("%lld", &value) != 1) return 1;
        cur = value > cur + value ? value : cur + value;
        if (cur > best) best = cur;
    }
    printf("%lld\\n", best);
    return 0;
}
`;
  const result = await runCode('c', code, tests);
  assert.equal(result.phase, 'done');
  assert.equal(result.passed, true);
  assert.equal(result.passedCount, 2);
});

test('c reports a compile error with a line number', { skip: !LANGUAGES.c.available }, async () => {
  const broken = `#include <stdio.h>

int main(void) {
    printf("%d\\n", undeclared_value);
    return 0;
}
`;
  const result = await runCode('c', broken, [tests[0]]);
  assert.equal(result.phase, 'compile');
  assert.ok(result.diagnostics.length > 0);
  assert.equal(result.diagnostics[0].line, 4);
  assert.match(result.diagnostics[0].message, /error|undeclared/i);
});