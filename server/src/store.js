import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { availableLanguageIds, languageList, starterCodes } from './languages.js';
import { createSeed, proctorKey } from './seed.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DB_PATH = path.resolve(here, '..', 'data', 'db.json');
const MAX_STUDENTS = 120;
const MAX_QUESTIONS = 100;
const MAX_CODE_LENGTH = 120_000;
const MAX_EVENTS = 500;
const MAX_SUBMISSIONS = 300;
const ONLINE_WINDOW_MS = 15_000;
const SUBMIT_GRACE_MS = 5_000;
const VIOLATION_TYPES = new Set(['tab_hidden', 'window_blur', 'paste', 'copy', 'fullscreen_exit']);
const EVENT_TYPES = new Set([
  ...VIOLATION_TYPES,
  'fullscreen_enter',
  'join',
  'run',
  'submit',
  'force_submit',
  'network_offline',
  'network_online',
]);

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function randomToken() {
  return crypto.randomBytes(24).toString('hex');
}

function now() {
  return Date.now();
}

function safeText(value, max = 200) {
  return String(value ?? '').replace(/\u0000/g, '').trim().slice(0, max);
}

const MAX_ACCOUNTS = 200;
const MAX_WEEKS_PER_ACCOUNT = 120;
const MAX_WEEK_CONTENT = 8000;

function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), String(salt), 64).toString('hex');
}

function sameSecret(left, right) {
  const a = Buffer.from(String(left ?? ''));
  const b = Buffer.from(String(right ?? ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// 以周一为一周的第一天，返回该周的年、周次、起止日期与展示文案
function weekRange(key) {
  const match = /^(\d{4})-W(\d{2})$/.exec(String(key ?? ''));
  if (!match) return null;
  const year = Number(match[1]);
  const week = Number(match[2]);
  if (!Number.isFinite(year) || week < 1 || week > 53) return null;
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const dayNum = jan4.getUTCDay() || 7;
  const monday = new Date(jan4);
  monday.setUTCDate(jan4.getUTCDate() - (dayNum - 1) + (week - 1) * 7);
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  const md = (date) =>
    `${String(date.getUTCMonth() + 1).padStart(2, '0')}/${String(date.getUTCDate()).padStart(2, '0')}`;
  return {
    key: String(key),
    year,
    week,
    start: monday.toISOString().slice(0, 10),
    end: sunday.toISOString().slice(0, 10),
    label: `${year} 年第 ${week} 周 · ${md(monday)}–${md(sunday)}`,
  };
}

function currentWeekKey(date = new Date()) {
  const base = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = base.getUTCDay() || 7;
  const thursday = new Date(base);
  thursday.setUTCDate(base.getUTCDate() + 4 - dayNum);
  const year = thursday.getUTCFullYear();
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const week = Math.ceil(((thursday - yearStart) / 86400000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

function normalizeTestList(value, prefix) {
  if (!Array.isArray(value)) throw new Error(`${prefix}必须是数组`);
  if (value.length > 20) throw new Error(`${prefix}最多 20 条`);
  return value.map((item, index) => ({
    name: safeText(item?.name, 60) || `${prefix}${index + 1}`,
    input: String(item?.input ?? '').slice(0, 20_000),
    output: String(item?.output ?? '').slice(0, 20_000),
    hidden: Boolean(item?.hidden),
  }));
}

function normalizeQuestions(value) {
  if (!Array.isArray(value) || !value.length) throw new Error('至少需要 1 道题目');
  if (value.length > MAX_QUESTIONS) throw new Error(`最多支持 ${MAX_QUESTIONS} 道题目`);
  const used = new Set();
  return value.map((item, index) => {
    const rawId = safeText(item?.id, 80).replace(/[^a-zA-Z0-9_-]/g, '');
    let id = rawId || `q${index + 1}`;
    if (used.has(id)) id = `${id}-${index + 1}`;
    while (used.has(id)) id = `${id}-${used.size + 1}`;
    used.add(id);

    const rawSamples = Array.isArray(item?.sampleTests)
      ? item.sampleTests
      : Array.isArray(item?.samples)
        ? item.samples
        : [];
    const sampleTests = normalizeTestList(rawSamples, `第 ${index + 1} 题样例`).map((test) => ({
      ...test,
      hidden: false,
    }));
    const hiddenTests = normalizeTestList(
      Array.isArray(item?.hiddenTests) ? item.hiddenTests : [],
      `第 ${index + 1} 题隐藏用例`,
    ).map((test) => ({ ...test, hidden: true }));

    const rawType = item?.type === 'blank' ? 'blank' : 'code';
    const blanks = rawType === 'blank'
      ? (Array.isArray(item?.blanks) ? item.blanks : [])
          .slice(0, 20)
          .map((blank, blankIndex) => ({
            id: `b${blankIndex + 1}`,
            label: safeText(blank?.label, 60) || `第 ${blankIndex + 1} 空`,
            answer: safeText(blank?.answer, 500),
            compare: ['strict', 'ignoreCase', 'ignoreSpaces', 'float'].includes(blank?.compare)
              ? blank.compare
              : 'ignoreCase',
          }))
          .filter((blank) => blank.answer !== '')
      : [];
    if (rawType === 'blank' && !blanks.length) {
      throw new Error(`第 ${index + 1} 题是填空题，至少要有一个空的答案`);
    }

    return {
      id,
      type: rawType,
      title: safeText(item?.title, 120) || `第 ${index + 1} 题`,
      statement: String(item?.statement ?? '').slice(0, 50_000),
      inputFormat: String(item?.inputFormat ?? '').slice(0, 10_000),
      outputFormat: String(item?.outputFormat ?? '').slice(0, 10_000),
      constraints: String(item?.constraints ?? '').slice(0, 10_000),
      compare: ['strict', 'ignoreCase', 'ignoreSpaces', 'float'].includes(item?.compare)
        ? item.compare
        : 'strict',
      blanks,
      sampleTests,
      hiddenTests,
    };
  });
}

function normalizeLoaded(data) {
  if (!data || typeof data !== 'object' || !data.exam) return createSeed();
  data.students = Array.isArray(data.students) ? data.students : [];
  data.accounts = Array.isArray(data.accounts) ? data.accounts : [];
  data.weeks = Array.isArray(data.weeks) ? data.weeks.filter((item) => item && weekRange(item.weekKey)) : [];
  data.events = Array.isArray(data.events) ? data.events : [];
  data.submissions = Array.isArray(data.submissions) ? data.submissions : [];
  data.proctorTokens = Array.isArray(data.proctorTokens) ? data.proctorTokens : [];
  data.proctorKey = safeText(data.proctorKey ?? proctorKey(), 128) || proctorKey();
  data.credentialRequests = Array.isArray(data.credentialRequests) ? data.credentialRequests : [];
  data.starterCodes = data.starterCodes && typeof data.starterCodes === 'object' ? data.starterCodes : {};
  // 新安装/新支持的语言没有历史模板时补一份，不动已有的
  data.starterCodes = { ...starterCodes(availableLanguageIds()), ...data.starterCodes };
  data.exam.allowedLanguages = Array.isArray(data.exam.allowedLanguages)
    ? data.exam.allowedLanguages
    : availableLanguageIds();

  const legacyQuestions =
    Array.isArray(data.exam.questions) && data.exam.questions.length
      ? data.exam.questions
      : data.exam.problem
        ? [
            {
              id: 'q1',
              ...data.exam.problem,
              sampleTests: data.exam.sampleTests,
              hiddenTests: data.exam.hiddenTests,
            },
          ]
        : null;
  data.exam.questions = normalizeQuestions(legacyQuestions);
  delete data.exam.problem;
  delete data.exam.sampleTests;
  delete data.exam.hiddenTests;

  const firstQuestionId = data.exam.questions[0].id;
  for (const student of data.students) {
    const rawCodes = student.codes && typeof student.codes === 'object' ? student.codes : {};
    const flatCodes = Object.values(rawCodes).every((value) => typeof value === 'string');
    student.codes = flatCodes ? { [firstQuestionId]: { ...rawCodes } } : rawCodes;
    for (const [questionId, byLanguage] of Object.entries(student.codes)) {
      student.codes[questionId] =
        byLanguage && typeof byLanguage === 'object' ? { ...byLanguage } : {};
    }
    student.results = student.results && typeof student.results === 'object' ? student.results : {};
    if (student.result && !student.results[firstQuestionId]) {
      student.results[firstQuestionId] = student.result;
    }
    delete student.result;
    student.violations = student.violations && typeof student.violations === 'object' ? student.violations : {};
    student.lastSeen = Number(student.lastSeen) || now();
  }
  return data;
}

export class Store {
  constructor(filePath = process.env.DB_PATH ? path.resolve(process.cwd(), process.env.DB_PATH) : DEFAULT_DB_PATH) {
    this.filePath = filePath;
    this.saveTimer = null;
    this.data = this.#load();
    if (!Array.isArray(this.data.accounts)) this.data.accounts = [];
    if (!Array.isArray(this.data.weeks)) this.data.weeks = [];
  }

  #load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        return normalizeLoaded(parsed);
      }
    } catch (error) {
      try {
        const backup = `${this.filePath}.corrupt-${Date.now()}`;
        fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
        fs.copyFileSync(this.filePath, backup);
      } catch {
        // ignore backup failures; a fresh database is still usable
      }
      console.error('[store] 数据库损坏，已创建新数据：', error.message);
    }
    const seeded = createSeed();
    this.data = seeded;
    this.#writeNow();
    return seeded;
  }

  #writeNow() {
    const payload = JSON.stringify(this.data, null, 2);
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const temporary = `${this.filePath}.tmp`;
    fs.writeFileSync(temporary, payload, 'utf8');
    fs.renameSync(temporary, this.filePath);
  }

  saveSoon() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      try {
        this.#writeNow();
      } catch (error) {
        console.error('[store] 保存失败：', error.message);
      }
    }, 250);
    this.saveTimer.unref?.();
  }

  flush() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.#writeNow();
  }

  get exam() {
    return this.data.exam;
  }

  get dbPath() {
    return this.filePath;
  }

  publicExam() {
    const exam = clone(this.data.exam);
    exam.questions = exam.questions.map((question) => {
      const copy = { ...question };
      delete copy.hiddenTests;
      // 填空题的答案不能下发到学生端
      if (Array.isArray(copy.blanks)) {
        copy.blanks = copy.blanks.map(({ id, label, compare }) => ({ id, label, compare }));
      }
      return copy;
    });
    delete exam.problem;
    delete exam.sampleTests;
    delete exam.hiddenTests;
    return exam;
  }

  proctorExam() {
    return clone(this.data.exam);
  }

  languages() {
    const allowed = new Set(this.data.exam.allowedLanguages);
    return languageList().filter((language) => allowed.has(language.id));
  }

  starterCodes() {
    const allowed = new Set(this.data.exam.allowedLanguages);
    return Object.fromEntries(
      Object.entries(this.data.starterCodes).filter(([id]) => allowed.has(id)),
    );
  }

  // ---------- 周记账号（长期账号，与考试无关） ----------

  registerAccount(input = {}) {
    const username = String(input.username ?? '').trim();
    if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
      throw new Error('用户名需为 3–20 位字母、数字或下划线');
    }
    const password = String(input.password ?? '');
    if (password.length < 6 || password.length > 64) {
      throw new Error('密码需为 6–64 位');
    }
    const lower = username.toLowerCase();
    if (this.data.accounts.some((item) => String(item.username).toLowerCase() === lower)) {
      throw new Error('该用户名已被注册');
    }
    if (this.data.accounts.length >= MAX_ACCOUNTS) {
      throw new Error(`账号数量已达上限（${MAX_ACCOUNTS}）`);
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const account = {
      id: crypto.randomUUID(),
      username,
      displayName: safeText(input.displayName, 12) || username,
      salt,
      passwordHash: hashPassword(password, salt),
      token: randomToken(),
      createdAt: now(),
      lastLoginAt: now(),
    };
    this.data.accounts.push(account);
    this.saveSoon();
    return account;
  }

  loginAccount(input = {}) {
    const username = String(input.username ?? '').trim().toLowerCase();
    const password = String(input.password ?? '');
    const account = this.data.accounts.find(
      (item) => String(item.username).toLowerCase() === username,
    );
    if (!account || !sameSecret(account.passwordHash, hashPassword(password, account.salt))) {
      throw new Error('用户名或密码不正确');
    }
    account.token = randomToken();
    account.lastLoginAt = now();
    this.saveSoon();
    return account;
  }

  verifyAccount(accountId, token) {
    if (!accountId || !token) return null;
    const account = this.data.accounts.find((item) => item.id === accountId);
    if (!account || !account.token) return null;
    return sameSecret(account.token, token) ? account : null;
  }

  accountPublic(account) {
    return {
      id: account.id,
      username: account.username,
      displayName: account.displayName,
      createdAt: account.createdAt,
      lastLoginAt: account.lastLoginAt,
    };
  }

  listWeeks(account) {
    return this.data.weeks
      .filter((item) => item.accountId === account.id)
      .map((item) => {
        const range = weekRange(item.weekKey);
        return {
          id: item.id,
          weekKey: item.weekKey,
          label: range ? range.label : item.weekKey,
          start: range ? range.start : '',
          end: range ? range.end : '',
          content: item.content,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
        };
      })
      .sort((a, b) => (a.weekKey < b.weekKey ? 1 : -1));
  }

  upsertWeek(account, input = {}) {
    const weekKey = String(input.weekKey ?? '').trim() || currentWeekKey();
    if (!weekRange(weekKey)) throw new Error('周次格式应为 2026-W49');
    const content = String(input.content ?? '').replace(/\u0000/g, '').slice(0, MAX_WEEK_CONTENT);
    const existing = this.data.weeks.find(
      (item) => item.accountId === account.id && item.weekKey === weekKey,
    );
    if (!content.trim()) {
      if (existing) {
        this.data.weeks = this.data.weeks.filter((item) => item.id !== existing.id);
        this.saveSoon();
      }
      return null;
    }
    if (existing) {
      existing.content = content;
      existing.updatedAt = now();
      this.saveSoon();
      return existing;
    }
    const record = {
      id: crypto.randomUUID(),
      accountId: account.id,
      weekKey,
      content,
      createdAt: now(),
      updatedAt: now(),
    };
    this.data.weeks.push(record);
    const mine = this.data.weeks
      .filter((item) => item.accountId === account.id)
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
    while (mine.length > MAX_WEEKS_PER_ACCOUNT) {
      const drop = mine.shift();
      this.data.weeks = this.data.weeks.filter((item) => item.id !== drop.id);
    }
    this.saveSoon();
    return this.listWeeks(account).find((item) => item.id === record.id) ?? record;
  }

  deleteWeek(account, weekId) {
    const record = this.data.weeks.find(
      (item) => item.id === weekId && item.accountId === account.id,
    );
    if (!record) throw new Error('记录不存在');
    this.data.weeks = this.data.weeks.filter((item) => item.id !== weekId);
    this.saveSoon();
  }

  currentWeek() {
    return currentWeekKey();
  }

  weeklyOverview() {
    return {
      currentWeek: currentWeekKey(),      accounts: [...this.data.accounts]
        .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))
        .map((account) => ({
          ...this.accountPublic(account),
          weeks: this.listWeeks(account),
        })),
    };
  }

  verifyStudent(studentId, token) {
    const student = this.data.students.find((item) => item.id === studentId);
    if (!student || student.status === 'removed' || !token) return null;
    const a = Buffer.from(String(student.token));
    const b = Buffer.from(String(token));
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return student;
  }

  verifyProctor(token) {
    if (!token) return false;
    return this.data.proctorTokens.some((item) => {
      if (!item?.token) return false;
      const a = Buffer.from(item.token);
      const b = Buffer.from(String(token));
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    });
  }

  checkProctorKey(key) {
    const expected = Buffer.from(this.data.proctorKey ?? proctorKey());
    const actual = Buffer.from(String(key ?? ''));
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  }

  requestCredentialChange({ currentKey, joinCode, proctorKey: newKey, requestedBy }) {
    if (this.data.exam.status === 'running') throw new Error('考试进行中不能修改考试码或监考口令');
    if (!this.checkProctorKey(currentKey)) {
      const error = new Error('当前监考口令不正确');
      error.code = 'INVALID_CURRENT_KEY';
      throw error;
    }
    const code = safeText(joinCode, 30).toUpperCase();
    if (code.length < 4) throw new Error('新考试码至少 4 位');
    const key = safeText(newKey, 128);
    if (key.length < 8) throw new Error('新监考口令至少 8 位');
    if (key === this.data.proctorKey) throw new Error('新监考口令不能与当前口令相同');

    const request = {
      id: crypto.randomUUID(),
      token: randomToken(),
      shortCode: crypto.randomBytes(5).toString('base64url'),
      joinCode: code,
      proctorKey: key,
      status: 'pending',
      createdAt: now(),
      expiresAt: now() + 30 * 60 * 1000,
      requestedBy: safeText(requestedBy, 80) || '监考端',
    };
    this.data.credentialRequests = (this.data.credentialRequests ?? [])
      .filter((item) => item.status === 'pending' && item.expiresAt > now())
      .concat(request)
      .slice(-20);
    this.saveSoon();
    return clone(request);
  }

  markCredentialRequestEmailFailed(token) {
    const request = (this.data.credentialRequests ?? []).find((item) => item.token === token);
    if (request && request.status === 'pending') request.status = 'email_failed';
    this.saveSoon();
  }

  getCredentialRequest(token) {
    const request = (this.data.credentialRequests ?? []).find(
      (item) => item.token === token || (item.shortCode && item.shortCode === token),
    );
    if (!request) return null;
    if (request.status === 'pending' && request.expiresAt <= now()) {
      request.status = 'expired';
      this.saveSoon();
    }
    return clone(request);
  }

  resolveCredentialRequest(token, action) {
    const request = (this.data.credentialRequests ?? []).find((item) => item.token === token);
    if (!request) throw new Error('申请不存在');
    if (request.status !== 'pending') throw new Error('申请已处理或已失效');
    if (request.expiresAt <= now()) {
      request.status = 'expired';
      this.saveSoon();
      throw new Error('申请已过期');
    }
    if (action === 'approve') {
      this.data.exam.joinCode = request.joinCode;
      this.data.proctorKey = request.proctorKey;
      this.data.proctorTokens = [];
      request.status = 'approved';
    } else {
      request.status = 'rejected';
    }
    request.resolvedAt = now();
    this.saveSoon();
    return clone(request);
  }

  issueProctorToken() {
    const token = randomToken();
    this.data.proctorTokens.push({ token, createdAt: now() });
    this.data.proctorTokens = this.data.proctorTokens.slice(-20);
    this.saveSoon();
    return token;
  }

  findStudent(studentId) {
    return this.data.students.find((item) => item.id === studentId) ?? null;
  }

  findQuestion(questionId) {
    return this.data.exam.questions.find((item) => item.id === questionId) ?? null;
  }

  questionCount() {
    return this.data.exam.questions.length;
  }

  answeredCount(student) {
    return Object.keys(student.results ?? {}).length;
  }

  scoreStudent(student) {
    const count = this.questionCount();
    if (!count) return null;
    const results = Object.values(student.results ?? {});
    if (!results.length) return null;
    return Math.round(
      results.reduce((sum, result) => sum + (Number(result?.score) || 0), 0) / count,
    );
  }

  joinStudent({ name, studentNo, code }) {
    const exam = this.data.exam;
    if (String(code ?? '').trim().toUpperCase() !== String(exam.joinCode).toUpperCase()) {
      throw new Error('考试码不正确');
    }
    const cleanName = safeText(name, 200);
    const cleanNo = safeText(studentNo, 200);
    if (!cleanName) throw new Error('请填写姓名');
    if ([...cleanName].length > 12) throw new Error('姓名不能超过 12 个字符');
    if ([...cleanNo].length !== 12) throw new Error('学号必须为 12 位');

    const existing = this.data.students.find((item) => item.studentNo === cleanNo);
    if (existing) {
      if (existing.status === 'removed') {
        throw new Error('该考生已被监考剔除，不能重新进入本场考试');
      }
      existing.name = cleanName;
      existing.lastSeen = now();
      this.saveSoon();
      return existing;
    }
    if (exam.status === 'ended') throw new Error('考试已结束，不能再加入');
    if (
      this.data.students.filter((student) => student.status !== 'removed').length >= MAX_STUDENTS
    ) {
      throw new Error('本场考试人数已满');
    }

    const allowed = this.data.exam.allowedLanguages.filter((id) => availableLanguageIds().includes(id));
    const language = allowed[0] ?? 'python';
    const codes = {};
    const student = {
      id: crypto.randomUUID(),
      token: randomToken(),
      name: cleanName,
      studentNo: cleanNo,
      joinedAt: now(),
      lastSeen: now(),
      language,
      codes,
      results: {},
      status: 'joined',
      submittedAt: null,
      score: null,
      violations: {},
    };
    this.data.students.push(student);
    this.addEvent(student, 'join', '学生进入考场');
    this.saveSoon();
    return student;
  }

  touchStudent(student) {
    student.lastSeen = now();
    this.saveSoon();
  }

  saveCode(student, { questionId, language, code }) {
    if (
      this.data.exam.status === 'ended' &&
      now() > (this.data.exam.endsAt ?? 0) + SUBMIT_GRACE_MS
    ) {
      throw new Error('考试已结束');
    }
    if (student.status === 'removed') throw new Error('该考生已被剔除');
    if (student.status === 'forced') throw new Error('已交卷，不能继续修改');
    const question = this.findQuestion(questionId);
    if (!question) throw new Error('题目不存在');
    if (language !== 'blank') {
      if (!this.data.exam.allowedLanguages.includes(language)) throw new Error('本场考试不允许该语言');
      if (!availableLanguageIds().includes(language)) throw new Error('该语言在本机不可用');
    }
    if (String(code ?? '').length > MAX_CODE_LENGTH) throw new Error('代码过长');
    if (!student.codes[question.id]) student.codes[question.id] = {};
    student.codes[question.id][language] = String(code ?? '');
    if (language !== 'blank') student.language = language;
    student.lastSeen = now();
    if (student.status === 'joined') student.status = 'coding';
    this.saveSoon();
  }

  recordEvent(student, type, detail = '') {
    if (student.status === 'removed') return;
    if (!EVENT_TYPES.has(type)) return;
    const cleanDetail = safeText(detail, 200);
    if (VIOLATION_TYPES.has(type)) {
      student.violations[type] = (student.violations[type] ?? 0) + 1;
    }
    student.lastSeen = now();
    this.addEvent(student, type, cleanDetail);
    this.saveSoon();
  }

  addEvent(student, type, detail) {
    this.data.events.push({
      id: crypto.randomUUID(),
      at: now(),
      studentId: student?.id ?? null,
      studentName: student?.name ?? '系统',
      type,
      detail: safeText(detail, 200),
    });
    if (this.data.events.length > MAX_EVENTS) {
      this.data.events = this.data.events.slice(-MAX_EVENTS);
    }
  }

  recordSubmission(student, { questionId, language, code, result }) {
    if (student.status === 'removed') throw new Error('该考生已被剔除');
    const question = this.findQuestion(questionId);
    if (!question) throw new Error('题目不存在');
    if (!student.results) student.results = {};
    const previous = student.results[question.id];
    const attempts = (previous?.attempts ?? 0) + 1;
    const bestScore = Math.max(previous?.bestScore ?? previous?.score ?? 0, Number(result.score) || 0);
    // 允许多次提交：记录尝试次数，成绩取历次最高
    if (previous && (previous.bestScore ?? previous.score) > (Number(result.score) || 0)) {
      student.results[question.id] = {
        ...previous,
        attempts,
        lastScore: Number(result.score) || 0,
        lastSubmittedAt: now(),
      };
    } else {
      student.results[question.id] = {
        ...result,
        attempts,
        bestScore,
        lastScore: Number(result.score) || 0,
        lastSubmittedAt: now(),
      };
    }
    student.score = this.scoreStudent(student);
    const answered = this.answeredCount(student);
    student.status = answered >= this.questionCount() ? 'submitted' : 'partial';
    student.submittedAt = student.status === 'submitted' ? now() : null;
    student.lastSeen = now();
    this.data.submissions.push({
      id: crypto.randomUUID(),
      studentId: student.id,
      at: now(),
      questionId: question.id,
      questionTitle: question.title,
      language,
      code,
      score: result.score,
      passedCount: result.passedCount,
      totalCount: result.totalCount,
    });
    if (this.data.submissions.length > MAX_SUBMISSIONS) {
      this.data.submissions = this.data.submissions.slice(-MAX_SUBMISSIONS);
    }
    this.addEvent(
      student,
      'submit',
      `第 ${this.data.exam.questions.indexOf(question) + 1} 题交卷，得分 ${result.score}` +
        (attempts > 1 ? `（第 ${attempts} 次提交）` : ''),
    );
    this.saveSoon();
  }

  forceSubmit(student) {
    if (student.status === 'removed') throw new Error('该考生已被剔除');
    if (student.status === 'submitted' || student.status === 'forced') return;
    student.status = 'forced';
    student.submittedAt = now();
    student.score = this.scoreStudent(student);
    this.addEvent(student, 'force_submit', '监考端强制交卷');
    this.saveSoon();
  }

  removeStudent(studentId) {
    const student = this.findStudent(studentId);
    if (!student || student.status === 'removed') return null;
    student.status = 'removed';
    student.removedAt = now();
    student.lastSeen = now();
    this.addEvent(student, 'removed', '监考端剔除考生，本场成绩和代码不再计入');
    this.saveSoon();
    return student;
  }

  startExam() {
    if (this.data.exam.status !== 'waiting') return false;
    const startedAt = now();
    this.data.exam.status = 'running';
    this.data.exam.startsAt = startedAt;
    this.data.exam.endsAt = startedAt + this.data.exam.durationMinutes * 60_000;
    this.addEvent(null, 'start_exam', '考试开始');
    this.saveSoon();
    return true;
  }

  endExam() {
    if (this.data.exam.status !== 'running') return false;
    this.data.exam.status = 'ended';
    this.data.exam.endsAt = now();
    for (const student of this.data.students) {
      if (student.status === 'joined' || student.status === 'coding') {
        student.status = 'absent';
      }
    }
    this.addEvent(null, 'end_exam', '考试结束');
    this.saveSoon();
    return true;
  }

  resetExam() {
    this.data.students = [];
    this.data.events = [];
    this.data.submissions = [];
    this.data.exam.status = 'waiting';
    this.data.exam.startsAt = null;
    this.data.exam.endsAt = null;
    this.addEvent(null, 'reset_exam', '考试数据已重置');
    this.saveSoon();
  }

  updateExam(patch) {
    if (this.data.exam.status === 'running') throw new Error('考试进行中不能修改试卷');
    const exam = this.data.exam;
    if (patch.title !== undefined) {
      const title = safeText(patch.title, 80);
      if (!title) throw new Error('考试名称不能为空');
      exam.title = title;
    }
    if (patch.durationMinutes !== undefined) {
      const duration = Number(patch.durationMinutes);
      if (!Number.isFinite(duration) || duration < 1 || duration > 240) {
        throw new Error('考试时长必须在 1–240 分钟之间');
      }
      exam.durationMinutes = Math.round(duration);
    }
    if (patch.joinCode !== undefined) {
      const code = safeText(patch.joinCode, 30).toUpperCase();
      if (code.length < 4) throw new Error('考试码至少 4 位');
      exam.joinCode = code;
    }
    if (patch.allowedLanguages !== undefined) {
      if (!Array.isArray(patch.allowedLanguages) || !patch.allowedLanguages.length) {
        throw new Error('至少保留一种编程语言');
      }
      const allowed = [...new Set(patch.allowedLanguages)].filter(
        (id) => availableLanguageIds().includes(id),
      );
      if (!allowed.length) throw new Error('所选语言在本机都不可用');
      exam.allowedLanguages = allowed;
      for (const id of allowed) {
        if (!this.data.starterCodes[id]) this.data.starterCodes[id] = '';
      }
    }
    if (patch.questions !== undefined) {
      exam.questions = normalizeQuestions(patch.questions);
      for (const student of this.data.students) {
        student.score = this.scoreStudent(student);
      }
    } else if (
      patch.problem !== undefined ||
      patch.sampleTests !== undefined ||
      patch.hiddenTests !== undefined
    ) {
      // Backward-compatible patch for older clients: edit the first question.
      const current = exam.questions[0];
      const problem = patch.problem ?? {};
      const next = normalizeQuestions([
        {
          ...current,
          ...problem,
          sampleTests: patch.sampleTests ?? current.sampleTests,
          hiddenTests: patch.hiddenTests ?? current.hiddenTests,
        },
      ]);
      exam.questions[0] = next[0];
      for (const student of this.data.students) {
        student.score = this.scoreStudent(student);
      }
    }
    this.saveSoon();
  }

  tick() {
    if (this.data.exam.status !== 'running') return false;
    if (this.data.exam.endsAt && now() >= this.data.exam.endsAt) {
      this.data.exam.status = 'ended';
      for (const student of this.data.students) {
        if (student.status === 'joined' || student.status === 'coding') student.status = 'absent';
      }
      this.addEvent(null, 'end_exam', '到达考试结束时间');
      this.saveSoon();
      return true;
    }
    return false;
  }

  isOnline(student) {
    return now() - (Number(student.lastSeen) || 0) < ONLINE_WINDOW_MS;
  }

  sanitizeResult(result, includeHidden) {
    if (!result) return null;
    const copy = clone(result);
    if (!includeHidden) {
      copy.tests = (copy.tests ?? []).map((test) => {
        if (!test.hidden) return test;
        return {
          name: test.name,
          hidden: true,
          passed: test.passed,
          status: test.status,
          durationMs: test.durationMs,
        };
      });
      if (copy.phase === 'done') copy.stderr = '';
    }
    delete copy.stdout;
    return copy;
  }

  studentView(studentId) {
    const student = this.findStudent(studentId);
    if (!student || student.status === 'removed') return null;
    const allowed = new Set(this.data.exam.allowedLanguages);
    const results = Object.fromEntries(
      Object.entries(student.results ?? {}).map(([questionId, result]) => [
        questionId,
        this.sanitizeResult(result, false),
      ]),
    );
    return {
      exam: this.publicExam(),
      student: {
        id: student.id,
        name: student.name,
        studentNo: student.studentNo,
        status: student.status,
        language: student.language,
        codes: student.codes,
        results,
        submittedQuestionIds: Object.keys(results),
        answeredCount: Object.keys(results).length,
        questionCount: this.questionCount(),
        submittedAt: student.submittedAt,
        score: this.scoreStudent(student),
        violations: student.violations,
      },
      languages: this.languages().filter((language) => allowed.has(language.id) && language.available),
      starterCode: this.starterCodes(),
      serverTime: now(),
    };
  }

  proctorView() {
    const students = this.data.students
      .filter((student) => student.status !== 'removed')
      .map((student) => ({
        id: student.id,
        name: student.name,
        studentNo: student.studentNo,
        joinedAt: student.joinedAt,
        lastSeen: student.lastSeen,
        language: student.language,
        codes: student.codes,
        results: student.results ?? {},
        submittedQuestionIds: Object.keys(student.results ?? {}),
        answeredCount: this.answeredCount(student),
        questionCount: this.questionCount(),
        status: student.status,
        submittedAt: student.submittedAt,
        score: this.scoreStudent(student),
        violations: student.violations,
        online: this.isOnline(student),
      }));
    const total = students.length;
    const submitted = students.filter((s) => s.status === 'submitted' || s.status === 'forced').length;
    const partial = students.filter((s) => s.status === 'partial').length;
    const online = students.filter((s) => s.online).length;
    const scored = students.filter((s) => typeof s.score === 'number');
    const averageScore = scored.length
      ? Math.round(scored.reduce((sum, s) => sum + s.score, 0) / scored.length)
      : 0;
    const violationCount = students.reduce(
      (sum, s) => sum + Object.values(s.violations ?? {}).reduce((a, b) => a + Number(b || 0), 0),
      0,
    );
    return {
      exam: this.proctorExam(),
      students,
      events: this.data.events.slice(-200).reverse(),
      stats: {
        total,
        online,
        submitted,
        partial,
        averageScore,
        violationCount,
        totalQuestions: this.questionCount(),
      },
      credentialRequests: (this.data.credentialRequests ?? [])
        .slice(-10)
        .reverse()
        .map((item) => ({
          id: item.id,
          joinCode: item.joinCode,
          status: item.status,
          createdAt: item.createdAt,
          expiresAt: item.expiresAt,
          resolvedAt: item.resolvedAt ?? null,
        })),
      languages: languageList(),
      serverTime: now(),
    };
  }

  exportRows() {
    return this.data.students
      .filter((student) => student.status !== 'removed')
      .map((student) => {
        const violations = Object.entries(student.violations ?? {})
          .map(([type, count]) => `${type}:${count}`)
          .join(' ');
        return {
          studentNo: student.studentNo,
          name: student.name,
          status: student.status,
          language: student.language,
          answered: `${this.answeredCount(student)}/${this.questionCount()}`,
          score: this.scoreStudent(student) ?? '',
          submittedAt: student.submittedAt ? new Date(student.submittedAt).toISOString() : '',
          violations,
        };
      });
  }
}

export const store = new Store();