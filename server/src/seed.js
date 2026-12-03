import process from 'node:process';
import { availableLanguageIds, starterCodes } from './languages.js';

export const DEFAULT_PROCTOR_KEY = 'proctor2026';
export const DEFAULT_EXAM_CODE = 'EXAM2026';

export function proctorKey() {
  return process.env.PROCTOR_KEY || DEFAULT_PROCTOR_KEY;
}

export function createSeed() {
  const now = Date.now();
  const allowed = availableLanguageIds();
  const sampleTests = [
    {
      name: '样例 1 · 混合正负',
      input: '5\n-2 1 -3 4 -1\n',
      output: '4\n',
    },
    {
      name: '样例 2 · 全为负数',
      input: '3\n-5 -2 -9\n',
      output: '-2\n',
    },
  ];
  const hiddenTests = [
    { name: '隐藏 1 · 单个零', input: '1\n0\n', output: '0\n', hidden: true },
    { name: '隐藏 2 · 全为正数', input: '6\n1 2 3 4 5 6\n', output: '21\n', hidden: true },
    { name: '隐藏 3 · 多次起伏', input: '8\n-1 2 -1 3 -5 4 1 -2\n', output: '5\n', hidden: true },
    { name: '隐藏 4 · 长序列', input: '10\n-2 -3 4 -1 -2 1 5 -3 2 1\n', output: '7\n', hidden: true },
    { name: '隐藏 5 · 零与负数', input: '4\n-1 0 -2 0\n', output: '0\n', hidden: true },
  ];

  return {
    version: 1,
    exam: {
      id: 'demo-exam',
      title: '程序设计基础 · 期中机试',
      status: 'waiting',
      durationMinutes: 60,
      startsAt: null,
      endsAt: null,
      createdAt: now,
      joinCode: process.env.EXAM_CODE || DEFAULT_EXAM_CODE,
      allowedLanguages: allowed,
      problem: {
        title: '最大连续子段和',
        statement:
          '给定一个长度为 n 的整数序列，请找出一个非空连续子段，使它的元素之和最大，输出这个最大和。\n\n子段必须连续，且至少包含一个元素。序列中可能有正数、负数和 0。',
        inputFormat: '第一行一个整数 n（1 ≤ n ≤ 100000）。\n第二行 n 个整数，相邻整数之间用空格分隔。',
        outputFormat: '输出一个整数，表示最大连续子段和。',
        constraints: '1 ≤ n ≤ 100000；每个整数的绝对值不超过 10^9。答案可能超过 32 位整数范围，Java 请使用 long。',
        samples: sampleTests.map((test) => ({
          input: test.input,
          output: test.output,
          explanation: test.name.replace(/^样例\s*\d+\s*·\s*/, ''),
        })),
      },
      sampleTests,
      hiddenTests,
    },
    students: [],
    events: [],
    submissions: [],
    proctorTokens: [],
    proctorKey: proctorKey(),
    credentialRequests: [],
    starterCodes: starterCodes(allowed),
  };
}