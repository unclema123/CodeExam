import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { availableLanguageIds, languageList } from './languages.js';
import { createSeed, proctorKey } from './seed.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DB_PATH = path.resolve(here, '..', 'data', 'db.json');
const MAX_STUDENTS = 120;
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

function normalizeLoaded(data) {
  if (!data || typeof data !== 'object' || !data.exam) return createSeed();
  data.students = Array.isArray(data.students) ? data.students : [];
  data.events = Array.isArray(data.events) ? data.events : [];
  data.submissions = Array.isArray(data.submissions) ? data.submissions : [];
  data.proctorTokens = Array.isArray(data.proctorTokens) ? data.proctorTokens : [];
  data.proctorKey = safeText(data.proctorKey ?? proctorKey(), 128) || proctorKey();
  data.credentialRequests = Array.isArray(data.credentialRequests) ? data.credentialRequests : [];
  data.starterCodes = data.starterCodes && typeof data.starterCodes === 'object' ? data.starterCodes : {};
  data.exam.allowedLanguages = Array.isArray(data.exam.allowedLanguages)
    ? data.exam.allowedLanguages
    : availableLanguageIds();
  data.exam.sampleTests = Array.isArray(data.exam.sampleTests) ? data.exam.sampleTests : [];
  data.exam.hiddenTests = Array.isArray(data.exam.hiddenTests) ? data.exam.hiddenTests : [];
  for (const student of data.students) {
    student.codes = student.codes && typeof student.codes === 'object' ? student.codes : {};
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
    delete exam.hiddenTests;
    delete exam.proctorKey;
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

  verifyStudent(studentId, token) {
    const student = this.data.students.find((item) => item.id === studentId);
    if (!student || !token) return null;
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
    const request = (this.data.credentialRequests ?? []).find((item) => item.token === token);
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
      existing.name = cleanName;
      existing.lastSeen = now();
      this.saveSoon();
      return existing;
    }
    if (exam.status === 'ended') throw new Error('考试已结束，不能再加入');
    if (this.data.students.length >= MAX_STUDENTS) throw new Error('本场考试人数已满');

    const allowed = this.data.exam.allowedLanguages.filter((id) => availableLanguageIds().includes(id));
    const language = allowed[0] ?? 'python';
    const codes = {};
    for (const id of allowed) {
      codes[id] = this.data.starterCodes[id] ?? '';
    }
    const student = {
      id: crypto.randomUUID(),
      token: randomToken(),
      name: cleanName,
      studentNo: cleanNo,
      joinedAt: now(),
      lastSeen: now(),
      language,
      codes,
      status: 'joined',
      submittedAt: null,
      score: null,
      result: null,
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

  saveCode(student, { language, code }) {
    if (
      this.data.exam.status === 'ended' &&
      now() > (this.data.exam.endsAt ?? 0) + SUBMIT_GRACE_MS
    ) {
      throw new Error('考试已结束');
    }
    if (student.status === 'submitted' || student.status === 'forced') throw new Error('已交卷，不能继续修改');
    if (!this.data.exam.allowedLanguages.includes(language)) throw new Error('本场考试不允许该语言');
    if (!availableLanguageIds().includes(language)) throw new Error('该语言在本机不可用');
    if (String(code ?? '').length > MAX_CODE_LENGTH) throw new Error('代码过长');
    student.codes[language] = String(code ?? '');
    student.language = language;
    student.lastSeen = now();
    if (student.status === 'joined') student.status = 'coding';
    this.saveSoon();
  }

  recordEvent(student, type, detail = '') {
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

  recordSubmission(student, { language, code, result }) {
    student.result = result;
    student.score = result.score;
    student.status = 'submitted';
    student.submittedAt = now();
    student.lastSeen = now();
    this.data.submissions.push({
      id: crypto.randomUUID(),
      studentId: student.id,
      at: student.submittedAt,
      language,
      code,
      score: result.score,
      passedCount: result.passedCount,
      totalCount: result.totalCount,
    });
    if (this.data.submissions.length > MAX_SUBMISSIONS) {
      this.data.submissions = this.data.submissions.slice(-MAX_SUBMISSIONS);
    }
    this.addEvent(student, 'submit', `交卷，得分 ${result.score}`);
    this.saveSoon();
  }

  forceSubmit(student) {
    if (student.status === 'submitted' || student.status === 'forced') return;
    student.status = 'forced';
    student.submittedAt = now();
    student.score = student.score ?? 0;
    this.addEvent(student, 'force_submit', '监考端强制交卷');
    this.saveSoon();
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
    if (patch.problem !== undefined) {
      const problem = patch.problem ?? {};
      exam.problem = {
        title: safeText(problem.title, 80) || exam.problem.title,
        statement: String(problem.statement ?? '').slice(0, 40_000),
        inputFormat: String(problem.inputFormat ?? '').slice(0, 10_000),
        outputFormat: String(problem.outputFormat ?? '').slice(0, 10_000),
        constraints: String(problem.constraints ?? '').slice(0, 10_000),
        samples: Array.isArray(problem.samples)
          ? problem.samples.slice(0, 10).map((item) => ({
              input: String(item?.input ?? '').slice(0, 20_000),
              output: String(item?.output ?? '').slice(0, 20_000),
              explanation: String(item?.explanation ?? '').slice(0, 2_000),
            }))
          : exam.problem.samples,
      };
    }
    if (patch.sampleTests !== undefined) {
      exam.sampleTests = normalizeTestList(patch.sampleTests, '样例');
    }
    if (patch.hiddenTests !== undefined) {
      exam.hiddenTests = normalizeTestList(patch.hiddenTests, '隐藏用例').map((test) => ({
        ...test,
        hidden: true,
      }));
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
    if (!student) return null;
    const allowed = new Set(this.data.exam.allowedLanguages);
    return {
      exam: this.publicExam(),
      student: {
        id: student.id,
        name: student.name,
        studentNo: student.studentNo,
        status: student.status,
        language: student.language,
        codes: student.codes,
        submittedAt: student.submittedAt,
        score: student.score,
        violations: student.violations,
        result: this.sanitizeResult(student.result, false),
      },
      languages: this.languages().filter((language) => allowed.has(language.id) && language.available),
      starterCode: this.starterCodes(),
      serverTime: now(),
    };
  }

  proctorView() {
    const students = this.data.students.map((student) => ({
      id: student.id,
      name: student.name,
      studentNo: student.studentNo,
      joinedAt: student.joinedAt,
      lastSeen: student.lastSeen,
      language: student.language,
      codes: student.codes,
      status: student.status,
      submittedAt: student.submittedAt,
      score: student.score,
      result: student.result,
      violations: student.violations,
      online: this.isOnline(student),
    }));
    const total = students.length;
    const submitted = students.filter((s) => s.status === 'submitted' || s.status === 'forced').length;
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
        averageScore,
        violationCount,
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
      languages: this.languages(),
      serverTime: now(),
    };
  }

  exportRows() {
    return this.data.students.map((student) => {
      const violations = Object.entries(student.violations ?? {})
        .map(([type, count]) => `${type}:${count}`)
        .join(' ');
      return {
        studentNo: student.studentNo,
        name: student.name,
        status: student.status,
        language: student.language,
        score: student.score ?? '',
        submittedAt: student.submittedAt ? new Date(student.submittedAt).toISOString() : '',
        violations,
      };
    });
  }
}

export const store = new Store();