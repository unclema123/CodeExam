import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import ThemeToggle from '../components/ThemeToggle';
import type { AccountSession, JoinResponse, PublicConfig } from '../types';
import { classNames, examStatusText, formatTime } from '../utils';

interface StudentEntryProps {
  onJoined: (data: JoinResponse) => void;
  accountSession?: AccountSession | null;
  onOpenWeekly?: () => void;
}

export default function StudentEntry({
  onJoined,
  accountSession = null,
  onOpenWeekly,
}: StudentEntryProps) {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [configError, setConfigError] = useState('');
  const [name, setName] = useState('');
  const [studentNo, setStudentNo] = useState('');
  const [examCode, setExamCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [touched, setTouched] = useState({ name: false, studentNo: false });
  const nameRef = useRef<HTMLInputElement>(null);
  const studentNoRef = useRef<HTMLInputElement>(null);

  const trimmedName = name.trim();
  const trimmedStudentNo = studentNo.trim();
  const nameLength = [...trimmedName].length;
  const studentNoLength = [...trimmedStudentNo].length;
  const nameError = touched.name
    ? !trimmedName
      ? '请填写姓名'
      : nameLength > 12
        ? `姓名最多 12 个字符（当前 ${nameLength} 个）`
        : ''
    : '';
  const studentNoError =
    touched.studentNo && studentNoLength !== 12
      ? `学号必须为 12 位（当前 ${studentNoLength} 位）`
      : '';

  const loadConfig = async () => {
    setConfigError('');
    try {
      const next = await api.config();
      setConfig(next);
      setExamCode((current) => current || next.exam.joinCode);
    } catch (caught) {
      setConfigError(caught instanceof Error ? caught.message : '无法读取考试信息');
    }
  };

  useEffect(() => {
    void loadConfig();
  }, []);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setTouched({ name: true, studentNo: true });
    if (!trimmedName || nameLength > 12) {
      nameRef.current?.focus();
      return;
    }
    if (studentNoLength !== 12) {
      studentNoRef.current?.focus();
      return;
    }
    setError('');
    setBusy(true);
    try {
      const data = await api.joinStudent(trimmedName, trimmedStudentNo, examCode.trim());
      onJoined(data);
    } catch (caught) {
      setError(caught instanceof ApiError || caught instanceof Error ? caught.message : '进入考场失败');
    } finally {
      setBusy(false);
    }
  };

  const availableLanguages = config?.languages.filter((language) => language.available) ?? [];
  const status = config?.exam.status ?? 'waiting';
  const ended = status === 'ended';

  return (
    <div className="landing">
      <header className="landing-nav">
        <a className="brand" href="/">
          <span className="brand-mark">CE</span>
          <span>
            <strong>CodeExam</strong>
            <small>学生端 · 独立入口</small>
          </span>
        </a>
        <nav>
          <a href="/proctor">监考端</a>
          <a href="/">返回首页</a>
          <ThemeToggle />
        </nav>
      </header>

      <main>
        <section className="roles-section">
          <div className="section-heading">
            <div>
              <div className="eyebrow">STUDENT ENTRY</div>
              <h2>学生进入考场</h2>
            </div>
            <p>这里只处理学生入场。监考端已经拆到独立页面，学生不会误入监考功能。</p>
          </div>

          {configError && (
            <div className="banner error">
              <strong>后端未连接：</strong>
              {configError}
              <button type="button" className="text-button" onClick={() => void loadConfig()}>
                重试
              </button>
            </div>
          )}

          <div className="role-grid entry-grid">
            <article className="role-card student-card">
              <div className="role-icon">⌨</div>
              <div className="role-kicker">STUDENT</div>
              <h3>考生登录</h3>
              <p>填写姓名、学号和考试码。进入后选择语言、写代码、运行样例并交卷。</p>

              <form onSubmit={handleSubmit} className="stack">
                <label>
                  姓名
                  <input
                    ref={nameRef}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    onBlur={() => setTouched((current) => ({ ...current, name: true }))}
                    placeholder="例如：张三"
                    autoComplete="name"
                    aria-invalid={nameError ? true : undefined}
                    aria-describedby="student-name-rule"
                    required
                  />
                  <span
                    id="student-name-rule"
                    className={nameError ? 'field-error' : 'field-hint'}
                  >
                    {nameError || '最多 12 个字符'}
                  </span>
                </label>
                <div className="form-row">
                  <label>
                    学号
                    <input
                      ref={studentNoRef}
                      value={studentNo}
                      onChange={(event) => setStudentNo(event.target.value)}
                      onBlur={() => setTouched((current) => ({ ...current, studentNo: true }))}
                      placeholder="例如：202600000001"
                      autoComplete="off"
                      aria-invalid={studentNoError ? true : undefined}
                      aria-describedby="student-no-rule"
                      required
                    />
                    <span
                      id="student-no-rule"
                      className={studentNoError ? 'field-error' : 'field-hint'}
                    >
                      {studentNoError || '必须为 12 位'}
                    </span>
                  </label>
                  <label>
                    考试码
                    <input
                      value={examCode}
                      onChange={(event) => setExamCode(event.target.value)}
                      placeholder="EXAM2026"
                      autoComplete="off"
                      required
                    />
                  </label>
                </div>
                {error && <div className="inline-error">{error}</div>}
                <button
                  className="button primary full"
                  type="submit"
                  disabled={busy || ended || !config}
                >
                  {busy ? '正在进入…' : ended ? '本场考试已结束' : '进入考场 →'}
                </button>
                <p className="form-note">
                  当前语言：{availableLanguages.map((item) => item.label).join(' / ') || '等待后端检测'}
                </p>
              </form>
            </article>

            <aside className="entry-aside">
              <div className="section-label">本场考试</div>
              <strong className="entry-exam-title">{config?.exam.title ?? '读取中…'}</strong>
              <div className="entry-stat">
                <span>状态</span>
                <span className={classNames('status-badge', status)}>{examStatusText[status]}</span>
              </div>
              <div className="entry-stat">
                <span>考试时长</span>
                <strong>{config ? `${config.exam.durationMinutes} 分钟` : '—'}</strong>
              </div>
              <div className="entry-stat">
                <span>考试码</span>
                <strong className="mono">{config?.exam.joinCode ?? '—'}</strong>
              </div>
              <div className="entry-stat">
                <span>服务器时间</span>
                <strong>{config ? formatTime(config.serverTime) : '—'}</strong>
              </div>
              <ul className="entry-list">
                <li>本场无 AI 提示、无 Agent 辅助。</li>
                <li>运行样例不会计分，交卷后按样例与隐藏用例判题。</li>
                <li>切屏、粘贴、退出全屏会记录为异常事件。</li>
              </ul>

              <div className="weekly-entry">
                <div className="section-label">每周记录</div>
                {accountSession ? (
                  <>
                    <p>
                      已登录：
                      {accountSession.displayName ?? accountSession.username ?? '个人账号'}
                    </p>
                    <button type="button" className="button ghost full" onClick={onOpenWeekly}>
                      写本周记录 →
                    </button>
                  </>
                ) : (
                  <>
                    <p>个人账号，每周记一次进展；只有你和监考端能看。</p>
                    <div className="weekly-entry-actions">
                      <a className="button ghost" href="/account">
                        登录
                      </a>
                      <a className="button primary" href="/account?mode=register">
                        注册
                      </a>
                    </div>
                  </>
                )}
              </div>
            </aside>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <span>CodeExam · 学生端</span>
        <span>独立页面 · 无 AI / Agent</span>
        <span>{config ? `服务器时间 ${formatTime(config.serverTime)}` : ' '}</span>
      </footer>
    </div>
  );
}