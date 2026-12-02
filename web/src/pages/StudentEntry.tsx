import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import type { JoinResponse, PublicConfig } from '../types';
import { classNames, examStatusText, formatTime } from '../utils';

interface StudentEntryProps {
  onJoined: (data: JoinResponse) => void;
}

export default function StudentEntry({ onJoined }: StudentEntryProps) {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [configError, setConfigError] = useState('');
  const [name, setName] = useState('');
  const [studentNo, setStudentNo] = useState('');
  const [examCode, setExamCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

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
    setError('');
    setBusy(true);
    try {
      const data = await api.joinStudent(name.trim(), studentNo.trim(), examCode.trim());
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
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="例如：张三"
                    autoComplete="name"
                    required
                  />
                </label>
                <div className="form-row">
                  <label>
                    学号
                    <input
                      value={studentNo}
                      onChange={(event) => setStudentNo(event.target.value)}
                      placeholder="例如：20260001"
                      autoComplete="off"
                      required
                    />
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