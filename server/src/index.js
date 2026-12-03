import './env.js';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { store } from './store.js';
import { runCode } from './runner.js';
import { languageList } from './languages.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4310);
const HOST = process.env.HOST || '127.0.0.1';
const SUBMIT_GRACE_MS = 5_000;
const clients = new Set();
const runningStudents = new Set();
let broadcastTimer = null;

function lanUrls(port) {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((item) => item && item.family === 'IPv4' && !item.internal && !item.address.startsWith('169.254.'))
    .map((item) => `http://${item.address}:${port}`);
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
  app.use(express.json({ limit: '1mb' }));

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
      const language = String(req.body?.language ?? req.student.language);
      const code = String(req.body?.code ?? '');
      store.saveCode(req.student, { language, code });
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
      if (runningStudents.has(req.student.id)) {
        return res.status(429).json({ error: '上一段代码还在运行，请稍候' });
      }
      const language = String(req.body?.language ?? req.student.language);
      const code = String(req.body?.code ?? '');
      try {
        store.saveCode(req.student, { language, code });
      } catch (error) {
        return res.status(400).json({ error: error.message });
      }
      runningStudents.add(req.student.id);
      try {
        const result = await runCode(language, code, store.exam.sampleTests, { timeoutMs: 2_500 });
        store.recordEvent(
          req.student,
          'run',
          `${language} · 样例 ${result.passedCount}/${result.totalCount}`,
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
      if (req.student.status === 'submitted' || req.student.status === 'forced') {
        return res.status(409).json({ error: '已经交卷' });
      }
      if (runningStudents.has(req.student.id)) {
        return res.status(429).json({ error: '代码还在运行，请稍候' });
      }
      const language = String(req.body?.language ?? req.student.language);
      const code = String(req.body?.code ?? '');
      try {
        store.saveCode(req.student, { language, code });
      } catch (error) {
        return res.status(400).json({ error: error.message });
      }
      runningStudents.add(req.student.id);
      try {
        const tests = [...store.exam.sampleTests, ...store.exam.hiddenTests];
        const result = await runCode(language, code, tests, { timeoutMs: 2_500 });
        store.recordSubmission(req.student, { language, code, result });
        scheduleBroadcast(0);
        return res.json({
          result: store.sanitizeResult(result, false),
          state: store.studentView(req.student.id),
        });
      } finally {
        runningStudents.delete(req.student.id);
      }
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
    store.updateExam(req.body ?? {});
    scheduleBroadcast(0);
    res.json({ ok: true, state: store.proctorView() });
  });

  app.post('/api/proctor/student/:id/force-submit', proctorAuth, (req, res) => {
    const student = store.findStudent(req.params.id);
    if (!student) return res.status(404).json({ error: '学生不存在' });
    store.forceSubmit(student);
    scheduleBroadcast(0);
    return res.json({ ok: true, state: store.proctorView() });
  });

  app.get('/api/proctor/export', proctorAuth, (req, res) => {
    const rows = store.exportRows();
    const header = ['学号', '姓名', '状态', '语言', '得分', '交卷时间', '违规统计'];
    const lines = [header, ...rows.map((row) => [
      row.studentNo,
      row.name,
      row.status,
      row.language,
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