import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { getLanguage } from './languages.js';
import { firstLine, parseDiagnostics } from './diagnostics.js';

const isWindows = process.platform === 'win32';
const RUN_TIMEOUT_MS = 2_500;
const COMPILE_TIMEOUT_MS = 15_000;
const MAX_OUTPUT_BYTES = 64 * 1024;
const MAX_CONCURRENT = 2;

let active = 0;
const waiters = [];

async function acquire() {
  if (active >= MAX_CONCURRENT) {
    await new Promise((resolve) => waiters.push(resolve));
  }
  active += 1;
}

function release() {
  active = Math.max(0, active - 1);
  const next = waiters.shift();
  if (next) next();
}

async function createWorkDirectory() {
  const roots = [
    process.env.CODE_EXAM_TMP,
    os.tmpdir(),
    path.resolve(process.cwd(), 'data', 'tmp'),
  ].filter(Boolean);
  const seen = new Set();
  let lastError;
  for (const root of roots) {
    const normalized = path.resolve(root);
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    try {
      await mkdir(normalized, { recursive: true });
      return await mkdtemp(path.join(normalized, 'code-exam-'));
    } catch (error) {
      lastError = error;
      if (!['EPERM', 'EACCES', 'ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
    }
  }
  throw lastError ?? new Error('无法创建判题临时目录');
}

function childEnv() {
  // Do not leak server secrets (proctor key, tokens) into student code.
  const keys = [
    'PATH',
    'Path',
    'SystemRoot',
    'SYSTEMROOT',
    'TEMP',
    'TMP',
    'HOME',
    'USERPROFILE',
    'LANG',
    'LC_ALL',
    'PYTHONIOENCODING',
    'PYTHONUTF8',
  ];
  const env = {};
  for (const key of keys) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  env.PYTHONIOENCODING = 'utf-8';
  env.PYTHONUTF8 = '1';
  return env;
}

function killTree(child) {
  if (!child.pid) return;
  if (isWindows) {
    try {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      });
    } catch {
      try {
        child.kill('SIGKILL');
      } catch {
        // best effort
      }
    }
    return;
  }
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    try {
      child.kill('SIGKILL');
    } catch {
      // best effort
    }
  }
}

function runProcess(command, args, { cwd, stdin = '', timeoutMs }) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    let stdout = '';
    let stderr = '';
    let outputBytes = 0;
    let truncated = false;
    let timedOut = false;
    let settled = false;

    const child = spawn(command, args, {
      cwd,
      env: childEnv(),
      windowsHide: true,
      detached: !isWindows,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const finish = (payload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        stdout,
        stderr,
        durationMs: Date.now() - startedAt,
        timedOut,
        truncated,
        ...payload,
      });
    };

    const append = (target, chunk) => {
      const text = chunk.toString('utf8');
      outputBytes += Buffer.byteLength(text);
      if (target === 'stdout') {
        if (stdout.length < MAX_OUTPUT_BYTES) stdout += text.slice(0, MAX_OUTPUT_BYTES - stdout.length);
      } else if (stderr.length < MAX_OUTPUT_BYTES) {
        stderr += text.slice(0, MAX_OUTPUT_BYTES - stderr.length);
      }
      if (outputBytes > MAX_OUTPUT_BYTES && !truncated) {
        truncated = true;
        killTree(child);
      }
    };

    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
      // If the platform does not deliver close promptly, still release the queue.
      setTimeout(() => {
        finish({ code: null, signal: 'SIGKILL', error: 'timeout' });
      }, 1_000).unref?.();
    }, timeoutMs);

    child.stdout.on('data', (chunk) => append('stdout', chunk));
    child.stderr.on('data', (chunk) => append('stderr', chunk));
    child.stdin.on('error', () => {});
    child.on('error', (error) => {
      finish({ code: null, signal: null, error: error.message });
    });
    child.on('close', (code, signal) => {
      finish({ code, signal, error: null });
    });

    try {
      child.stdin.end(stdin);
    } catch {
      // The process may have exited before accepting stdin.
    }
  });
}

export function normalizeOutput(text) {
  return String(text ?? '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n+$/g, '')
    .trimEnd();
}

/* 判定方式：strict 严格 / ignoreCase 忽略大小写 / ignoreSpaces 忽略所有空白 / float 浮点容差 */
export const COMPARE_MODES = ['strict', 'ignoreCase', 'ignoreSpaces', 'float'];
const FLOAT_EPSILON = 1e-6;

export function normalizeCompareMode(mode) {
  return COMPARE_MODES.includes(mode) ? mode : 'strict';
}

function tokensOf(text) {
  return text.split(/\s+/).filter(Boolean);
}

function isNumeric(token) {
  return /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(token);
}

export function compareOutputs(actualText, expectedText, mode = 'strict') {
  const actual = normalizeOutput(actualText);
  const expected = normalizeOutput(expectedText);
  const normalized = normalizeCompareMode(mode);
  let equal = false;

  if (normalized === 'strict') {
    equal = actual === expected;
  } else if (normalized === 'ignoreCase') {
    equal = actual.toLowerCase() === expected.toLowerCase();
  } else if (normalized === 'ignoreSpaces') {
    equal = actual.replace(/\s+/g, '') === expected.replace(/\s+/g, '');
  } else if (normalized === 'float') {
    const a = tokensOf(actual);
    const b = tokensOf(expected);
    equal = a.length === b.length && a.every((token, index) => {
      const other = b[index];
      if (isNumeric(token) && isNumeric(other)) {
        const left = Number(token);
        const right = Number(other);
        // 绝对误差 1e-6，并对大数留一点相对余量，避免浮点误差卡边界
        return Math.abs(left - right) <= FLOAT_EPSILON + 1e-12 * Math.abs(right);
      }
      return token === other;
    });
  }

  return { equal, actual, expected, mode: normalized };
}

/** 找出第一处不同的行号（1 起）与该行内容，用于告诉学生“错在哪一行”。 */
export function firstDifference(actual, expected) {
  const a = String(actual ?? '').split('\n');
  const b = String(expected ?? '').split('\n');
  const total = Math.max(a.length, b.length);
  for (let index = 0; index < total; index += 1) {
    const left = a[index] ?? '';
    const right = b[index] ?? '';
    if (left === right) continue;
    let column = 0;
    while (column < left.length && column < right.length && left[column] === right[column]) {
      column += 1;
    }
    return {
      line: index + 1,
      column: column + 1,
      expectedLine: right,
      actualLine: left,
      missingLine: index >= a.length,
      extraLine: index >= b.length,
    };
  }
  return null;
}

function compact(stderr) {
  return String(stderr ?? '').slice(0, 8_000);
}

function compileFailure(language, compile, tests) {
  const diagnostics = parseDiagnostics(language.id, compile.stderr);
  return {
    phase: 'compile',
    passed: false,
    passedCount: 0,
    totalCount: tests.length,
    score: 0,
    durationMs: compile.durationMs,
    diagnostics,
    tests: [],
    stdout: compile.stdout.slice(0, 4_000),
    stderr: compact(compile.stderr || compile.error || '编译失败'),
    message: compile.timedOut
      ? '编译超时'
      : firstLine(compile.stderr) || '编译失败，请检查语法和类型错误',
  };
}

function judgeTest(language, test, run, compareMode = 'strict') {
  const verdict = compareOutputs(run.stdout, test.output, compareMode);
  const actual = verdict.actual;
  const expected = verdict.expected;
  const status = run.timedOut
    ? 'timeout'
    : run.truncated
      ? 'output_limit'
      : run.code !== 0
        ? 'runtime_error'
        : verdict.equal
          ? 'passed'
          : 'wrong_answer';

  const diagnostics = status === 'runtime_error' || status === 'timeout'
    ? parseDiagnostics(language.id, run.stderr)
    : [];

  return {
    name: test.name,
    hidden: Boolean(test.hidden),
    passed: status === 'passed',
    status,
    durationMs: run.durationMs,
    input: test.input,
    expected,
    actual,
    compare: verdict.mode,
    firstDiff: status === 'wrong_answer' ? firstDifference(actual, expected) : null,
    stderr: compact(run.stderr),
    diagnostics,
  };
}

export async function runCode(languageId, code, tests, options = {}) {
  const language = getLanguage(languageId);
  const source = String(code ?? '');
  if (!source.trim()) {
    return {
      phase: 'compile',
      passed: false,
      passedCount: 0,
      totalCount: tests.length,
      score: 0,
      durationMs: 0,
      diagnostics: [],
      tests: [],
      stdout: '',
      stderr: '代码为空',
      message: '请先编写代码',
    };
  }
  if (source.length > 120_000) {
    return {
      phase: 'compile',
      passed: false,
      passedCount: 0,
      totalCount: tests.length,
      score: 0,
      durationMs: 0,
      diagnostics: [],
      tests: [],
      stdout: '',
      stderr: '代码过长',
      message: '代码超过 120 KB 限制',
    };
  }

  await acquire();
  let directory;
  try {
    directory = await createWorkDirectory();
    await writeFile(path.join(directory, language.sourceName), source, 'utf8');

    if (language.compile) {
      const compile = await runProcess(language.compile.command, language.compile.args, {
        cwd: directory,
        timeoutMs: COMPILE_TIMEOUT_MS,
      });
      if (compile.timedOut || compile.error || compile.code !== 0 || compile.truncated) {
        return compileFailure(language, compile, tests);
      }
    }

    const results = [];
    const compareMode = normalizeCompareMode(options.compare);
    for (const test of tests) {
      // Stop launching more tests after a timeout; this keeps a broken submission quick.
      const run = await runProcess(language.run.command, language.run.args, {
        cwd: directory,
        stdin: test.input ?? '',
        timeoutMs: options.timeoutMs ?? RUN_TIMEOUT_MS,
      });
      results.push(judgeTest(language, test, run, compareMode));
    }

    const passedCount = results.filter((test) => test.passed).length;
    return {
      phase: 'done',
      passed: passedCount === results.length && results.length > 0,
      passedCount,
      totalCount: results.length,
      score: results.length ? Math.round((passedCount / results.length) * 100) : 0,
      durationMs: results.reduce((sum, test) => sum + test.durationMs, 0),
      diagnostics: results.flatMap((test) => test.diagnostics).slice(0, 20),
      tests: results,
      stdout: results[0]?.actual?.slice(0, 4_000) ?? '',
      stderr: compact(results.map((test) => test.stderr).filter(Boolean).join('\n')),
      message: passedCount === results.length ? '全部通过' : `${results.length - passedCount} 个用例未通过`,
    };
  } catch (error) {
    return {
      phase: 'compile',
      passed: false,
      passedCount: 0,
      totalCount: tests.length,
      score: 0,
      durationMs: 0,
      diagnostics: [],
      tests: [],
      stdout: '',
      stderr: compact(error.message),
      message: `运行器错误：${error.message}`,
    };
  } finally {
    release();
    if (directory) {
      await rm(directory, { recursive: true, force: true }).catch(() => {});
    }
  }
}

/**
 * 填空题判分：逐个空比对，返回与编程题一致的结果结构。
 * 答案不下发学生端（tests 标记 hidden），只给通过情况。
 */
export function judgeBlanks(blanks, answers) {
  const list = Array.isArray(blanks) ? blanks : [];
  const given = Array.isArray(answers) ? answers : [];
  const tests = list.map((blank, index) => {
    const actual = String(given[index] ?? '');
    const verdict = compareOutputs(actual, blank.answer, blank.compare || 'ignoreCase');
    return {
      name: blank.label || `第 ${index + 1} 空`,
      hidden: true,
      passed: verdict.equal,
      status: verdict.equal ? 'passed' : 'wrong_answer',
      durationMs: 0,
      expected: verdict.expected,
      actual: verdict.actual,
      compare: verdict.mode,
    };
  });
  const passedCount = tests.filter((item) => item.passed).length;
  const totalCount = tests.length;
  return {
    phase: 'done',
    passed: totalCount > 0 && passedCount === totalCount,
    passedCount,
    totalCount,
    score: totalCount ? Math.round((passedCount / totalCount) * 100) : 0,
    durationMs: 0,
    diagnostics: [],
    tests,
    stdout: '',
    stderr: '',
    message: totalCount === 0 ? '本题没有设置空' : passedCount === totalCount ? '全部正确' : `${totalCount - passedCount} 个空不对`,
  };
}

export const runnerLimits = {
  runTimeoutMs: RUN_TIMEOUT_MS,
  compileTimeoutMs: COMPILE_TIMEOUT_MS,
  maxOutputBytes: MAX_OUTPUT_BYTES,
  maxConcurrent: MAX_CONCURRENT,
};