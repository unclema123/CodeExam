import { useEffect, useState } from 'react';
import { api } from '../api';
import ThemeToggle from '../components/ThemeToggle';
import type { PublicConfig } from '../types';
import { classNames, examStatusText, formatTime } from '../utils';

const REPO_URL = 'https://github.com/unclema123/CodeExam';

export default function Landing() {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [configError, setConfigError] = useState('');

  const loadConfig = async () => {
    setConfigError('');
    try {
      setConfig(await api.config());
    } catch (error) {
      setConfigError(error instanceof Error ? error.message : '无法读取考试信息');
    }
  };

  useEffect(() => {
    void loadConfig();
  }, []);

  const availableLanguages = config?.languages.filter((language) => language.available) ?? [];
  const status = config?.exam.status ?? 'waiting';

  return (
    <div className="landing">
      <header className="landing-nav">
        <a className="brand" href="/">
          <span className="brand-mark">CE</span>
          <span>
            <strong>CodeExam</strong>
            <small>程序机试 · 学生端 / 监考端</small>
          </span>
        </a>
        <nav>
          <a href="/student">学生端</a>
          <a href="/proctor">监考端</a>
          <a href="/account">每周记录</a>
          <a className="nav-gh" href={REPO_URL} target="_blank" rel="noreferrer">
            GitHub ↗
          </a>
          <ThemeToggle />
        </nav>
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <div className="eyebrow">
              <span className="pulse-dot" />
              NO AI · NO AGENT · 只考代码
            </div>
            <h1>
              考试就只考试。
              <br />
              <span>
                学生写代码，
                <br />
                监考看现场。
              </span>
            </h1>
            <p className="hero-lede">
              自选语言、在线编译运行、逐用例判题；编译与运行时错误直接定位到行。
              监考端实时看到在线状态、代码快照、交卷进度和异常事件。
            </p>
            <div className="hero-actions">
              <a className="button primary large" href="/student">
                学生进入考场
              </a>
              <a className="button ghost large" href="/proctor">
                打开监考台
              </a>
            </div>
          </div>

          <div className="hero-console" aria-hidden="true">
            <div className="console-top">
              <span className="console-dot red" />
              <span className="console-dot amber" />
              <span className="console-dot green" />
              <span className="console-title">exam_runner.py</span>
            </div>
            <div className="console-tabs">
              <span className="active">main.py</span>
              <span>test_01</span>
              <span>stderr</span>
            </div>
            <pre className="console-code">
              <span className="ln">1</span>
              <span className="kw">def</span> <span className="fn">max_subarray</span>(nums):
              {'\n'}
              <span className="ln">2</span>
              {'    '}best = current = nums[<span className="num">0</span>]
              {'\n'}
              <span className="ln">3</span>
              {'    '}<span className="kw">for</span> value <span className="kw">in</span> nums[<span className="num">1</span>:]:
              {'\n'}
              <span className="ln">4</span>
              {'        '}current = <span className="fn">max</span>(value, current + value)
              {'\n'}
              <span className="ln">5</span>
              {'        '}best = <span className="fn">max</span>(best, current)
              {'\n'}
              <span className="ln">6</span>
              {'    '}<span className="kw">return</span> best
            </pre>
            <div className="console-result">
              <div>
                <span className="check">✓</span> 样例 1 通过
              </div>
              <div>
                <span className="check">✓</span> 样例 2 通过
              </div>
              <div className="console-verdict">Accepted · 7 / 7</div>
            </div>
            <div className="scan-line" />
          </div>
        </section>

        <section className="status-strip">
          <div>
            <span className="strip-label">本场考试</span>
            <strong>{config?.exam.title ?? '读取中…'}</strong>
          </div>
          <div>
            <span className="strip-label">状态</span>
            <span className={classNames('status-badge', status)}>{examStatusText[status]}</span>
          </div>
          <div>
            <span className="strip-label">时长</span>
            <strong>{config ? `${config.exam.durationMinutes} 分钟` : '—'}</strong>
          </div>
          <div>
            <span className="strip-label">可选语言</span>
            <strong>{availableLanguages.length ? availableLanguages.map((item) => item.label).join(' / ') : '检测中…'}</strong>
          </div>
          <div>
            <span className="strip-label">考试码</span>
            <strong className="mono">{config?.exam.joinCode ?? '—'}</strong>
          </div>
        </section>

        {configError && (
          <div className="banner error">
            <strong>后端未连接：</strong>
            {configError}
            <button type="button" className="text-button" onClick={() => void loadConfig()}>
              重试
            </button>
          </div>
        )}

        <section className="roles-section">
          <div className="role-grid">
            <a className="role-card student-card" href="/student">
              <div className="role-icon">⌨</div>
              <div className="role-kicker">STUDENT</div>
              <h3>学生端</h3>
              <p>选语言、写代码、跑样例、交卷。编译错误和运行异常直接显示行号。</p>
              <span className="role-enter">进入学生端 →</span>
            </a>

            <a className="role-card proctor-card" href="/proctor">
              <div className="role-icon">◈</div>
              <div className="role-kicker">PROCTOR</div>
              <h3>监考端</h3>
              <p>开始 / 结束考试，查看在线状态、代码快照、交卷成绩与切屏等异常事件。</p>
              <span className="role-enter">进入监考台 →</span>
            </a>
          </div>

          <a className="weekly-strip" href="/account">
            <span>
              <strong>每周记录</strong>
              注册个人账号，每周写一次进展；只有本人和管理员能看。
            </span>
            <span className="weekly-strip-arrow">→</span>
          </a>
        </section>
      </main>

      <footer className="landing-footer">
        <span>CodeExam · 程序机试</span>
        <span>{config ? `服务器时间 ${formatTime(config.serverTime)}` : ' '}</span>
        <span>无 AI / Agent</span>
      </footer>
    </div>
  );
}
