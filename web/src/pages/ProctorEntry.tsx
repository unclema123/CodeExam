import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import ThemeToggle from '../components/ThemeToggle';
import type { ProctorLoginResponse, PublicConfig } from '../types';
import { classNames, examStatusText, formatTime } from '../utils';

interface ProctorEntryProps {
  onLoggedIn: (data: ProctorLoginResponse) => void;
}

export default function ProctorEntry({ onLoggedIn }: ProctorEntryProps) {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [configError, setConfigError] = useState('');
  const [proctorKey, setProctorKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadConfig = async () => {
    setConfigError('');
    try {
      setConfig(await api.config());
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
      const data = await api.proctorLogin(proctorKey.trim());
      onLoggedIn(data);
    } catch (caught) {
      setError(caught instanceof ApiError || caught instanceof Error ? caught.message : '登录监考台失败');
    } finally {
      setBusy(false);
    }
  };

  const status = config?.exam.status ?? 'waiting';

  return (
    <div className="landing">
      <header className="landing-nav">
        <a className="brand" href="/">
          <span className="brand-mark">CE</span>
          <span>
            <strong>CodeExam</strong>
            <small>监考端 · 独立入口</small>
          </span>
        </a>
        <nav>
          <a href="/student">学生端</a>
          <a href="/">返回首页</a>
          <ThemeToggle />
        </nav>
      </header>

      <main>
        <section className="roles-section">
          <div className="section-heading">
            <div>
              <div className="eyebrow">PROCTOR ENTRY</div>
              <h2>监考台登录</h2>
            </div>
            <p>监考端是独立页面，只接受监考口令；学生入口不再混在同一个首页里。</p>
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
            <article className="role-card proctor-card">
              <div className="role-icon">◈</div>
              <div className="role-kicker">PROCTOR</div>
              <h3>监考人员验证</h3>
              <p>登录后可开始 / 结束考试、查看在线状态与代码快照、处理异常事件和导出成绩。</p>

              <form onSubmit={handleSubmit} className="stack">
                <label>
                  监考口令
                  <input
                    type="password"
                    value={proctorKey}
                    onChange={(event) => setProctorKey(event.target.value)}
                    placeholder="输入监考口令"
                    autoComplete="current-password"
                    required
                  />
                </label>
                <div className="proctor-hint">
                  默认演示口令：<code>proctor2026</code>（正式使用前请通过环境变量修改）
                </div>
                {error && <div className="inline-error">{error}</div>}
                <button className="button secondary full" type="submit" disabled={busy || !config}>
                  {busy ? '正在验证…' : '进入监考台 →'}
                </button>
                <div className="proctor-mini">
                  <span>实时 SSE</span>
                  <span>代码快照</span>
                  <span>CSV 导出</span>
                </div>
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
                <li>仅监考人员可进入，请勿把口令发给学生。</li>
                <li>考试进行中可以看代码快照和异常事件，但不能修改试卷。</li>
                <li>结束考试前，学生仍可保存和交卷。</li>
              </ul>
            </aside>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <span>CodeExam · 监考端</span>
        <span>独立页面 · 无 AI / Agent</span>
        <span>{config ? `服务器时间 ${formatTime(config.serverTime)}` : ' '}</span>
      </footer>
    </div>
  );
}