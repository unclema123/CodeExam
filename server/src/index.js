import './env.js';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { store } from './store.js';
import { runCode } from './runner.js';
import { judgeBlanks } from './runner.js';
import { languageList } from './languages.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4310);
const HOST = process.env.HOST || '127.0.0.1';
const SUBMIT_GRACE_MS = 5_000;
const OWNER_EMAIL = String(process.env.OWNER_EMAIL || '').trim();
const APP_BASE_URL = String(process.env.APP_BASE_URL || '').replace(/\/$/, '');
const SHARE_CODE = String(process.env.SHARE_CODE || '').trim();
const LOCAL_APPROVAL = ['1', 'true', 'yes', 'on'].includes(
  String(process.env.LOCAL_APPROVAL || '').toLowerCase(),
);
const clients = new Set();
const runningStudents = new Set();
let broadcastTimer = null;

function lanUrls(port) {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((item) => item && item.family === 'IPv4' && !item.internal && !item.address.startsWith('169.254.'))
    .map((item) => `http://${item.address}:${port}`);
}

function credentialPath(token, action, shortCode) {
  const params = new URLSearchParams();
  if (shortCode) {
    params.set('a', action === 'approve' ? '1' : '0');
    if (SHARE_CODE) params.set('sharecode', SHARE_CODE);
    return `/c/${encodeURIComponent(shortCode)}?${params.toString()}`;
  }
  params.set('action', action);
  if (SHARE_CODE) params.set('sharecode', SHARE_CODE);
  return `/api/credentials/${encodeURIComponent(token)}/decision?${params.toString()}`;
}

function credentialUrl(token, action, shortCode) {
  const base =
    APP_BASE_URL ||
    `http://${HOST === '0.0.0.0' || HOST === '::' ? '127.0.0.1' : HOST}:${PORT}`;
  return `${base}${credentialPath(token, action, shortCode)}`;
}

async function sendCredentialEmail(request) {
  if (!OWNER_EMAIL) throw new Error('未配置接收申请邮箱');
  const approveUrl = credentialUrl(request.token, 'approve', request.shortCode);
  const rejectUrl = credentialUrl(request.token, 'reject', request.shortCode);
  const createdAt = new Date(request.createdAt).toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai',
  });
  const message = [
    'CodeExam 凭据修改申请',
    `申请时间：${createdAt}`,
    `申请人：${request.requestedBy}`,
    `新考试码：${request.joinCode}`,
    `新监考口令：${request.proctorKey}`,
    '',
    '请点击本邮件顶部的蓝色链接批准修改（30 分钟内有效）。',
    '如顶部链接无效，请复制下面地址到浏览器：',
    `批准：${approveUrl}`,
    `拒绝：${rejectUrl}`,
    '',
    '批准后新考试码和监考口令立即生效，所有监考会话会失效，需要用新口令重新登录。',
  ].join('\n');
  const response = await fetch(`https://formsubmit.co/ajax/${OWNER_EMAIL}`, {
    method: 'POST',
    signal: AbortSignal.timeout(10_000),
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Origin: APP_BASE_URL || `http://${HOST === '0.0.0.0' || HOST === '::' ? '127.0.0.1' : HOST}:${PORT}`,
      // FormSubmit 把 Referer 渲染为邮件顶部可点击链接，这里放批准短链接
      Referer: approveUrl,
    },
    body: JSON.stringify({
      email: OWNER_EMAIL,
      _subject: `【CodeExam】凭据修改申请 · ${request.joinCode}`,
      _template: 'basic',
      _captcha: 'false',
      message,
    }),
  });
  if (!response.ok) throw new Error(`邮件服务返回 HTTP ${response.status}`);
  const payload = await response.json().catch(() => null);
  if (payload && (payload.success === false || payload.success === 'false')) {
    throw new Error(payload.message || '邮件服务拒绝发送');
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function sharecodeValid(req) {
  if (!SHARE_CODE) return true;
  const raw = req.query.sharecode;
  const values = raw === undefined ? [] : Array.isArray(raw) ? raw : [raw];
  if (LOCAL_APPROVAL) {
    // 本地审批模式：无外层门禁，必须严格校验 sharecode
    return values.some((value) => String(value) === SHARE_CODE);
  }
  // 邮件审批模式（公网部署）：平台外层已用 sharecode 门禁并可能剥离参数，
  // 只在显式传入且不匹配时拒绝，避免合法审批链接被误判 403
  return !values.length || values.some((value) => String(value) === SHARE_CODE);
}

function decisionPage(title, message, tone = 'ok') {
  const color = tone === 'ok' ? '#1a7f37' : '#b42318';
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f5f7fa;color:#1f2329;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}.card{max-width:520px;padding:36px;border-radius:16px;background:#fff;box-shadow:0 12px 36px rgba(16,24,40,.12)}h1{font-size:22px;margin:0 0 12px;color:${color}}p{line-height:1.7;margin:8px 0;color:#4e5969}code{background:#f2f3f5;padding:2px 6px;border-radius:4px}</style></head><body><div class="card"><h1>${title}</h1>${message}</div></body></html>`;
}

function now() {
  return Date.now();
}

function examAcceptsWork(kind = 'work') {
  const exam = store.exam;
  if (exam.status === 'running') {
    return now() <= (exam.endsAt ?? 0) + SUBMIT_GRACE_MS;
  }
  // Allow the client's auto-submit request to land a few seconds after the timer
  // crosses zero, even if the server tick has already flipped the status to ended.
  if (kind === 'submit' && exam.status === 'ended' && exam.endsAt) {
    return now() <= exam.endsAt + SUBMIT_GRACE_MS;
  }
  return false;
}

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function studentAuth(req, res, next) {
  const studentId = req.body?.studentId || req.query.studentId;
  const token = req.body?.token || req.query.token;
  const student = store.verifyStudent(studentId, token);
  if (!student) return res.status(401).json({ error: '登录已失效，请重新进入考场' });
  req.student = student;
  return next();
}

function proctorAuth(req, res, next) {
  const token = req.body?.token || req.query.token;
  if (!store.verifyProctor(token)) return res.status(401).json({ error: '监考登录已失效' });
  return next();
}

function accountAuth(req, res, next) {
  const accountId = req.body?.accountId || req.query.accountId;
  const token = req.body?.token || req.query.token;
  const account = store.verifyAccount(accountId, token);
  if (!account) return res.status(401).json({ error: '登录已失效，请重新登录' });
  req.account = account;
  return next();
}

function scheduleBroadcast(delay = 120) {
  if (broadcastTimer) return;
  broadcastTimer = setTimeout(() => {
    broadcastTimer = null;
    broadcast();
  }, delay);
  broadcastTimer.unref?.();
}

function stateFor(client) {
  if (client.role === 'proctor') return store.proctorView();
  return store.studentView(client.studentId);
}

function writeState(client, event = 'state') {
  if (client.closed) return;
  try {
    const payload = stateFor(client);
    if (!payload) return;
    client.res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
  } catch {
    client.closed = true;
  }
}

function broadcast() {
  for (const client of [...clients]) {
    if (client.closed) {
      clients.delete(client);
      continue;
    }
    writeState(client);
  }
}

function notifyStudentRemoved(studentId) {
  for (const client of [...clients]) {
    if (client.role !== 'student' || client.studentId !== studentId) continue;
    try {
      client.res.write(
        `event: removed\ndata: ${JSON.stringify({ reason: '你已被监考老师从本场考试中剔除。' })}\n\n`,
      );
      client.res.end();
    } catch {
      // The connection is already gone; nothing else to clean up.
    }
    client.closed = true;
    clients.delete(client);
  }
}

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    return next();
  });
  app.use(express.json({ limit: '8mb' }));

  app.get('/api/health', (req, res) => {
    res.json({
      ok: true,
      now: now(),
      languages: languageList(),
      runner: 'local-subprocess',
      ai: false,
    });
  });

  app.get('/api/config', (req, res) => {
    res.json({
      exam: store.publicExam(),
      languages: store.languages(),
      serverTime: now(),
    });
  });

  app.post(
    '/api/student/join',
    asyncRoute(async (req, res) => {
      try {
        const student = store.joinStudent(req.body ?? {});
        scheduleBroadcast(0);
        res.json({
          studentId: student.id,
          token: student.token,
          state: store.studentView(student.id),
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : '进入考场失败';
        res.status(400).json({ error: message });
      }
    }),
  );

  app.get('/api/student/state', studentAuth, (req, res) => {
    store.touchStudent(req.student);
    const view = store.studentView(req.student.id);
    if (!view) return res.status(404).json({ error: '学生不存在' });
    return res.json(view);
  });

  app.post(
    '/api/student/save',
    studentAuth,
    asyncRoute(async (req, res) => {
      const questionId = String(req.body?.questionId ?? store.exam.questions[0]?.id ?? '');
      const language = String(req.body?.language ?? req.student.language);
      const code = String(req.body?.code ?? '');
      try {
        store.saveCode(req.student, { questionId, language, code });
      } catch (error) {
        return res.status(400).json({ error: error.message });
      }
      scheduleBroadcast(250);
      res.json({ ok: true, savedAt: now() });
    }),
  );

  app.post('/api/student/heartbeat', studentAuth, (req, res) => {
    store.touchStudent(req.student);
    scheduleBroadcast(1_000);
    res.json({ ok: true, serverTime: now() });
  });

  app.post(
    '/api/student/event',
    studentAuth,
    asyncRoute(async (req, res) => {
      const type = String(req.body?.type ?? '');
      store.recordEvent(req.student, type, req.body?.detail ?? '');
      scheduleBroadcast(150);
      res.json({ ok: true });
    }),
  );

  app.post(
    '/api/student/run',
    studentAuth,
    asyncRoute(async (req, res) => {
      if (!examAcceptsWork()) return res.status(409).json({ error: '考试尚未开始或已经结束' });
      if (req.student.status === 'submitted' || req.student.status === 'forced') {
        return res.status(409).json({ error: '已经交卷，不能再运行' });
      }
      const questionId = String(req.body?.questionId ?? store.exam.questions[0]?.id ?? '');
      const question = store.findQuestion(questionId);
      if (!question) return res.status(400).json({ error: '题目不存在' });
      if (req.student.results?.[question.id]) {
        return res.status(409).json({ error: '本题已提交，不能再运行' });
      }
      if (runningStudents.has(req.student.id)) {
        return res.status(429).json({ error: '上一段代码还在运行，请稍候' });
      }
      const language = String(req.body?.language ?? req.student.language);
      const code = String(req.body?.code ?? '');
      try {
        store.saveCode(req.student, { questionId, language, code });
      } catch (error) {
        return res.status(400).json({ error: error.message });
      }
      runningStudents.add(req.student.id);
      try {
        const result = await runCode(language, code, question.sampleTests, {
          timeoutMs: 2_500,
          compare: question.compare,
        });
        store.recordEvent(
          req.student,
          'run',
          `${question.title} · ${language} · 样例 ${result.passedCount}/${result.totalCount}`,
        );
        scheduleBroadcast(0);
        return res.json({ result });
      } finally {
        runningStudents.delete(req.student.id);
      }
    }),
  );

  app.post(
    '/api/student/submit',
    studentAuth,
    asyncRoute(async (req, res) => {
      if (!examAcceptsWork('submit')) return res.status(409).json({ error: '考试已经结束' });
      if (req.student.status === 'forced') {
        return res.status(409).json({ error: '已经交卷' });
      }
      const questionId = String(req.body?.questionId ?? store.exam.questions[0]?.id ?? '');
      const question = store.findQuestion(questionId);
      if (!question) return res.status(400).json({ error: '题目不存在' });
      if (question.type === 'blank') {
        return res.status(400).json({ error: '这是填空题，请提交填空答案' });
      }
      if (runningStudents.has(req.student.id)) {
        return res.status(429).json({ error: '代码还在运行，请稍候' });
      }
      const language = String(req.body?.language ?? req.student.language);
      const code = String(req.body?.code ?? '');
      try {
        store.saveCode(req.student, { questionId, language, code });
      } catch (error) {
        return res.status(400).json({ error: error.message });
      }
      runningStudents.add(req.student.id);
      try {
        const tests = [...question.sampleTests, ...question.hiddenTests];
        const result = await runCode(language, code, tests, {
          timeoutMs: 2_500,
          compare: question.compare,
        });
        store.recordSubmission(req.student, { questionId, language, code, result });
        scheduleBroadcast(0);
        return res.json({
          result: store.sanitizeResult(req.student.results[questionId] ?? result, false),
          state: store.studentView(req.student.id),
        });
      } finally {
        runningStudents.delete(req.student.id);
      }
    }),
  );

  app.post(
    '/api/student/answer',
    studentAuth,
    asyncRoute(async (req, res) => {
      if (!examAcceptsWork('submit')) return res.status(409).json({ error: '考试已经结束' });
      if (req.student.status === 'forced') {
        return res.status(409).json({ error: '已经交卷' });
      }
      const questionId = String(req.body?.questionId ?? '');
      const question = store.findQuestion(questionId);
      if (!question) return res.status(400).json({ error: '题目不存在' });
      if (question.type !== 'blank') {
        return res.status(400).json({ error: '这是编程题，请提交代码' });
      }
      const answers = Array.isArray(req.body?.answers)
        ? req.body.answers.slice(0, 20).map((item) => String(item ?? '').slice(0, 500))
        : [];
      try {
        store.saveCode(req.student, {
          questionId,
          language: 'blank',
          code: JSON.stringify(answers),
        });
      } catch (error) {
        return res.status(400).json({ error: error.message });
      }
      const result = judgeBlanks(question.blanks, answers);
      store.recordSubmission(req.student, {
        questionId,
        language: 'blank',
        code: JSON.stringify(answers),
        result,
      });
      scheduleBroadcast(0);
      return res.json({
        result: store.sanitizeResult(req.student.results[questionId] ?? result, false),
        state: store.studentView(req.student.id),
      });
    }),
  );

  app.post('/api/proctor/login', (req, res) => {
    if (!store.checkProctorKey(req.body?.key)) {
      return res.status(401).json({ error: '监考口令不正确' });
    }
    const token = store.issueProctorToken();
    return res.json({ token, state: store.proctorView() });
  });

  app.get('/api/proctor/state', proctorAuth, (req, res) => {
    res.json(store.proctorView());
  });

  app.post('/api/proctor/exam/start', proctorAuth, (req, res) => {
    const changed = store.startExam();
    scheduleBroadcast(0);
    res.json({ ok: changed, state: store.proctorView() });
  });

  app.post('/api/proctor/exam/end', proctorAuth, (req, res) => {
    const changed = store.endExam();
    scheduleBroadcast(0);
    res.json({ ok: changed, state: store.proctorView() });
  });

  app.post('/api/proctor/exam/reset', proctorAuth, (req, res) => {
    store.resetExam();
    scheduleBroadcast(0);
    res.json({ ok: true, state: store.proctorView() });
  });

  app.put('/api/proctor/exam', proctorAuth, (req, res) => {
    try {
      store.updateExam(req.body ?? {});
    } catch (error) {
      return res.status(400).json({ error: error instanceof Error ? error.message : '保存试卷失败' });
    }
    scheduleBroadcast(0);
    return res.json({ ok: true, state: store.proctorView() });
  });

  app.post(
    '/api/proctor/credentials/request',
    proctorAuth,
    asyncRoute(async (req, res) => {
      if (!LOCAL_APPROVAL && !OWNER_EMAIL) {
        return res.status(503).json({ error: '服务器未配置 OWNER_EMAIL，无法发送审批申请' });
      }
      let request;
      try {
        request = store.requestCredentialChange(req.body ?? {});
      } catch (error) {
        const status = error?.code === 'INVALID_CURRENT_KEY' ? 401 : 400;
        return res.status(status).json({ error: error instanceof Error ? error.message : '提交申请失败' });
      }
      if (!LOCAL_APPROVAL) {
        try {
          await sendCredentialEmail(request);
        } catch (error) {
          store.markCredentialRequestEmailFailed(request.token);
          return res.status(502).json({
            error: `申请已创建，但邮件发送失败：${error instanceof Error ? error.message : '未知错误'}`,
          });
        }
      }
      return res.json({
        ok: true,
        requestId: request.id,
        expiresAt: request.expiresAt,
        ownerEmail: LOCAL_APPROVAL ? '' : OWNER_EMAIL,
        localApproval: LOCAL_APPROVAL,
        approvePath: credentialPath(request.token, 'approve', request.shortCode),
        rejectPath: credentialPath(request.token, 'reject', request.shortCode),
        state: store.proctorView(),
      });
    }),
  );

  // 短链接审批入口：/c/<shortCode>?a=1|0&sharecode=...
  app.get('/c/:code', (req, res) => {
    if (!sharecodeValid(req)) {
      return res
        .status(403)
        .type('html')
        .send(decisionPage('无权处理', '<p>审批链接校验失败，请从原始审批邮件中重新打开。</p>', 'error'));
    }
    const a = String(req.query.a ?? '');
    const action = a === '1' ? 'approve' : a === '0' ? 'reject' : '';
    if (action !== 'approve' && action !== 'reject') {
      return res.status(400).type('html').send(decisionPage('链接无效', '<p>审批操作不正确。</p>', 'error'));
    }
    const request = store.getCredentialRequest(req.params.code);
    if (!request) {
      return res.status(404).type('html').send(decisionPage('申请不存在', '<p>该申请可能已被清理。</p>', 'error'));
    }
    if (request.status !== 'pending') {
      const label = { approved: '已批准', rejected: '已拒绝', expired: '已过期', email_failed: '邮件发送失败' }[
        request.status
      ] || request.status;
      return res
        .status(200)
        .type('html')
        .send(decisionPage('无需重复处理', `<p>该申请状态为 <code>${label}</code>。</p>`, 'error'));
    }
    try {
      const resolved = store.resolveCredentialRequest(request.token, action);
      if (action === 'approve') {
        scheduleBroadcast(0);
        return res
          .status(200)
          .type('html')
          .send(
            decisionPage(
              '已批准修改',
              `<p>新考试码：<code>${escapeHtml(resolved.joinCode)}</code></p><p>新监考口令已生效，原监考会话已失效，请用新口令重新登录。</p>`,
            ),
          );
      }
      return res.status(200).type('html').send(decisionPage('已拒绝修改', '<p>原考试码和监考口令保持不变。</p>'));
    } catch (error) {
      return res
        .status(400)
        .type('html')
        .send(
          decisionPage(
            '处理失败',
            `<p>${escapeHtml(error instanceof Error ? error.message : '未知错误')}</p>`,
            'error',
          ),
        );
    }
  });

  app.get('/api/credentials/:token/decision', (req, res) => {
    if (!sharecodeValid(req)) {
      return res
        .status(403)
        .type('html')
        .send(decisionPage('无权处理', '<p>审批链接校验失败，请从原始审批邮件中重新打开。</p>', 'error'));
    }
    const action = String(req.query.action ?? '');
    if (action !== 'approve' && action !== 'reject') {
      return res.status(400).type('html').send(decisionPage('链接无效', '<p>审批操作不正确。</p>', 'error'));
    }
    const request = store.getCredentialRequest(req.params.token);
    if (!request) {
      return res.status(404).type('html').send(decisionPage('申请不存在', '<p>该申请可能已被清理。</p>', 'error'));
    }
    if (request.status !== 'pending') {
      const label = { approved: '已批准', rejected: '已拒绝', expired: '已过期', email_failed: '邮件发送失败' }[
        request.status
      ] || request.status;
      return res
        .status(200)
        .type('html')
        .send(decisionPage('无需重复处理', `<p>该申请状态为 <code>${label}</code>。</p>`, 'error'));
    }
    try {
      const resolved = store.resolveCredentialRequest(req.params.token, action);
      if (action === 'approve') {
        scheduleBroadcast(0);
        return res
          .status(200)
          .type('html')
          .send(
            decisionPage(
              '已批准修改',
              `<p>新考试码：<code>${escapeHtml(resolved.joinCode)}</code></p><p>新监考口令已生效，原监考会话已失效，请用新口令重新登录。</p>`,
            ),
          );
      }
      return res.status(200).type('html').send(decisionPage('已拒绝修改', '<p>原考试码和监考口令保持不变。</p>'));
    } catch (error) {
      return res
        .status(400)
        .type('html')
        .send(
          decisionPage(
            '处理失败',
            `<p>${escapeHtml(error instanceof Error ? error.message : '未知错误')}</p>`,
            'error',
          ),
        );
    }
  });

  // ---------- 周记账号（长期，与考试无关） ----------

  app.post('/api/account/register', (req, res) => {
    try {
      const account = store.registerAccount(req.body ?? {});
      return res.json({
        accountId: account.id,
        token: account.token,
        account: store.accountPublic(account),
      });
    } catch (error) {
      return res.status(400).json({ error: error instanceof Error ? error.message : '注册失败' });
    }
  });

  app.post('/api/account/login', (req, res) => {
    try {
      const account = store.loginAccount(req.body ?? {});
      return res.json({
        accountId: account.id,
        token: account.token,
        account: store.accountPublic(account),
      });
    } catch (error) {
      return res.status(401).json({ error: error instanceof Error ? error.message : '登录失败' });
    }
  });

  app.get('/api/account/weekly', accountAuth, (req, res) => {
    res.json({
      account: store.accountPublic(req.account),
      currentWeek: store.currentWeek(),
      weeks: store.listWeeks(req.account),
    });
  });

  app.put('/api/account/weekly', accountAuth, (req, res) => {
    try {
      const week = store.upsertWeek(req.account, req.body ?? {});
      return res.json({
        ok: true,
        week,
        currentWeek: store.currentWeek(),
        weeks: store.listWeeks(req.account),
      });
    } catch (error) {
      return res.status(400).json({ error: error instanceof Error ? error.message : '保存失败' });
    }
  });

  app.delete('/api/account/weekly/:id', accountAuth, (req, res) => {
    try {
      store.deleteWeek(req.account, req.params.id);
      return res.json({ ok: true, weeks: store.listWeeks(req.account) });
    } catch (error) {
      return res.status(400).json({ error: error instanceof Error ? error.message : '删除失败' });
    }
  });

  app.get('/api/proctor/weekly', proctorAuth, (req, res) => {
    res.json(store.weeklyOverview());
  });

  app.post('/api/proctor/student/:id/force-submit', proctorAuth, (req, res) => {
    const student = store.findStudent(req.params.id);
    if (!student || student.status === 'removed') {
      return res.status(404).json({ error: '学生不存在' });
    }
    try {
      store.forceSubmit(student);
    } catch (error) {
      return res.status(400).json({ error: error instanceof Error ? error.message : '强制交卷失败' });
    }
    scheduleBroadcast(0);
    return res.json({ ok: true, state: store.proctorView() });
  });

  app.post('/api/proctor/student/:id/remove', proctorAuth, (req, res) => {
    const student = store.findStudent(req.params.id);
    if (!student || student.status === 'removed') {
      return res.status(404).json({ error: '学生不存在' });
    }
    store.removeStudent(student.id);
    notifyStudentRemoved(student.id);
    scheduleBroadcast(0);
    return res.json({ ok: true, state: store.proctorView() });
  });

  app.get('/api/proctor/export', proctorAuth, (req, res) => {
    const rows = store.exportRows();
    const header = ['学号', '姓名', '状态', '语言', '已答题数', '得分', '交卷时间', '违规统计'];
    const lines = [header, ...rows.map((row) => [
      row.studentNo,
      row.name,
      row.status,
      row.language,
      row.answered,
      row.score,
      row.submittedAt,
      row.violations,
    ])];
    const csv = `\ufeff${lines.map((line) => line.map(csvCell).join(',')).join('\r\n')}`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="code-exam-results.csv"');
    res.send(csv);
  });

  app.get('/api/stream', (req, res) => {
    const role = String(req.query.role ?? '');
    let studentId = null;
    if (role === 'proctor') {
      if (!store.verifyProctor(req.query.token)) return res.status(401).end();
    } else if (role === 'student') {
      studentId = String(req.query.studentId ?? '');
      if (!store.verifyStudent(studentId, req.query.token)) return res.status(401).end();
    } else {
      return res.status(400).end();
    }
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write('retry: 3000\n\n');

    const client = { res, role, studentId, closed: false };
    clients.add(client);
    writeState(client);

    const heartbeat = setInterval(() => {
      if (client.closed) return;
      try {
        res.write(': ping\n\n');
      } catch {
        client.closed = true;
      }
    }, 15_000);
    heartbeat.unref?.();

    const cleanup = () => {
      client.closed = true;
      clearInterval(heartbeat);
      clients.delete(client);
    };
    req.on('close', cleanup);
    req.on('error', cleanup);
    return undefined;
  });

  const dist = path.resolve(here, '..', '..', 'web', 'dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist, { index: 'index.html' }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
      return res.sendFile(path.join(dist, 'index.html'));
    });
  }

  app.use('/api', (req, res) => {
    res.status(404).json({ error: '接口不存在' });
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: '请求内容不是合法 JSON' });
    }
    console.error('[api]', error);
    return res.status(500).json({ error: '服务器内部错误' });
  });

  return app;
}

export function startServer(port = PORT) {
  const app = createApp();
  const server = app.listen(port, HOST, () => {
    const address = server.address();
    const actual = typeof address === 'object' && address ? address.port : port;
    const localHost = HOST === '0.0.0.0' || HOST === '::' ? '127.0.0.1' : HOST;
    console.log(`[code-exam] 本机 http://${localHost}:${actual}`);
    if (HOST === '0.0.0.0' || HOST === '::') {
      for (const url of lanUrls(actual)) console.log(`[code-exam] 局域网 ${url}`);
      console.log('[code-exam] 已开放局域网访问；请只在可信网络使用，并放行防火墙 TCP 端口。');
    }
    console.log('[code-exam] 本系统不包含 AI / Agent 服务；判题使用本机子进程。');
    console.log('[code-exam] 演示环境，请勿在不受信任网络运行学生代码。');
  });

  const timer = setInterval(() => {
    if (store.tick()) scheduleBroadcast(0);
  }, 1_000);
  timer.unref?.();

  const shutdown = () => {
    clearInterval(timer);
    for (const client of clients) {
      client.res.end();
      client.closed = true;
    }
    clients.clear();
    try {
      store.flush();
    } catch {
      // ignore
    }
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2_000).unref?.();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  return { app, server, shutdown };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) startServer();