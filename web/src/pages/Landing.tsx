import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import type { JoinResponse, ProctorLoginResponse, PublicConfig } from '../types';
import { classNames, examStatusText, formatTime } from '../utils';

interface LandingProps {
  onStudentJoined: (data: JoinResponse) => void;
  onProctorLoggedIn: (data: ProctorLoginResponse) => void;
}

const references = [
  {
    name: 'Judge0',
    href: 'https://github.com/judge0/judge0',
    tag: '沙箱执行',
    description: '把不可信代码放进隔离环境执行，再通过 API 返回编译错误与判题结果。',
  },
  {
    name: 'Piston',
    href: 'https://github.com/engineer-man/piston',
    tag: '多语言运行',
    description: '多语言 runtime 矩阵与统一执行接口，适合扩展 C++、Go、Rust 等语言。',
  },
  {
    name: 'HUSTOJ',
    href: 'https://github.com/hustoj/hustoj',
    tag: '评测流程',
    description: '题目、提交、判题状态与榜单的经典开源实现，参考其状态机与用例组织。',
  },
  {
    name: 'Monaco Editor',
    href: 'https://github.com/microsoft/monaco-editor',
    tag: '代码编辑器',
    description: 'VS Code 同源编辑器；本系统用 marker 把编译/运行错误定位到具体行。',
  },
  {
    name: 'Judge-Girl',
    href: 'https://github.com/Judge-Girl/Judge-Girl',
    tag: '考试架构',
    description: '云原生在线判题系统的服务拆分参考，启发了学生端与监考端的职责划分。',
  },
];

export default function Landing({ onStudentJoined, onProctorLoggedIn }: LandingProps) {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [configError, setConfigError] = useState('');
  const [name, setName] = useState('');
  const [studentNo, setStudentNo] = useState('');
  const [examCode, setExamCode] = useState('');
  const [proctorKey, setProctorKey] = useState('');
  const [studentBusy, setStudentBusy] = useState(false);
  const [proctorBusy, setProctorBusy] = useState(false);
  const [studentError, setStudentError] = useState('');
  const [proctorError, setProctorError] = useState('');

  const loadConfig = async () => {
    setConfigError('');
    try {
      const next = await api.config();
      setConfig(next);
      setExamCode((current) => current || next.exam.joinCode);
    } catch (error) {
      setConfigError(error instanceof Error ? error.message : '无法读取考试信息');
    }
  };

  useEffect(() => {
    void loadConfig();
  }, []);

  const handleStudent = async (event: FormEvent) => {
    event.preventDefault();
    setStudentError('');
    setStudentBusy(true);
    try {
      const data = await api.joinStudent(name.trim(), studentNo.trim(), examCode.trim());
      onStudentJoined(data);
    } catch (error) {
      setStudentError(error instanceof ApiError || error instanceof Error ? error.message : '进入考场失败');
    } finally {
      setStudentBusy(false);
    }
  };

  const handleProctor = async (event: FormEvent) => {
    event.preventDefault();
    setProctorError('');
    setProctorBusy(true);
    try {
      const data = await api.proctorLogin(proctorKey.trim());
      onProctorLoggedIn(data);
    } catch (error) {
      setProctorError(error instanceof ApiError || error instanceof Error ? error.message : '登录监考台失败');
    } finally {
      setProctorBusy(false);
    }
  };

  const availableLanguages = config?.languages.filter((language) => language.available) ?? [];
  const status = config?.exam.status ?? 'waiting';

  return (
    <div className="landing">
      <header className="landing-nav">
        <a className="brand" href="#/">
          <span className="brand-mark">CE</span>
          <span>
            <strong>CodeExam</strong>
            <small>程序机试 · 学生端 / 监考端</small>
          </span>
        </a>
        <nav>
          <a href="#roles">进入考试</a>
          <a href="#references">GitHub 参考</a>
          <a className="nav-gh" href="https://github.com/judge0/judge0" target="_blank" rel="noreferrer">
            GitHub ↗
          </a>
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
              <span>学生写代码，监考看现场。</span>
            </h1>
            <p className="hero-lede">
              一个可以真正用来机试的 Web 系统：自选编程语言、在线编译运行、逐用例判题、
              编译与运行时错误直接定位到行；监考端实时看到在线状态、代码快照、交卷进度和异常事件。
            </p>
            <div className="hero-actions">
              <a className="button primary large" href="#roles">
                进入考试
              </a>
              <a className="button ghost large" href="#references">
                看看参考了哪些项目
              </a>
            </div>
            <div className="hero-points">
              <span>✓ 不调用大模型</span>
              <span>✓ 不做 AI 提示</span>
              <span>✓ 不提供 Agent 服务</span>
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

        <section id="roles" className="roles-section">
          <div className="section-heading">
            <div>
              <div className="eyebrow">两个入口，一条考试链路</div>
              <h2>学生端与监考端</h2>
            </div>
            <p>不需要安装客户端。浏览器打开，学生答题，监考看全场。</p>
          </div>

          <div className="role-grid">
            <article className="role-card student-card">
              <div className="role-icon">⌨</div>
              <div className="role-kicker">STUDENT</div>
              <h3>学生端</h3>
              <p>选语言、写代码、跑样例、交卷。编译错误和运行异常会直接显示行号。</p>
              <form onSubmit={handleStudent} className="stack">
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
                {studentError && <div className="inline-error">{studentError}</div>}
                <button
                  className="button primary full"
                  type="submit"
                  disabled={studentBusy || status === 'ended' || !config}
                >
                  {studentBusy ? '正在进入…' : status === 'ended' ? '本场考试已结束' : '进入考场 →'}
                </button>
                <p className="form-note">
                  当前语言：{availableLanguages.map((item) => item.label).join(' / ') || '等待后端检测'}
                </p>
              </form>
            </article>

            <article className="role-card proctor-card">
              <div className="role-icon">◈</div>
              <div className="role-kicker">PROCTOR</div>
              <h3>监考端</h3>
              <p>开始 / 结束考试，查看在线状态、代码快照、交卷成绩与切屏等异常事件。</p>
              <form onSubmit={handleProctor} className="stack">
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
                {proctorError && <div className="inline-error">{proctorError}</div>}
                <button className="button secondary full" type="submit" disabled={proctorBusy || !config}>
                  {proctorBusy ? '正在验证…' : '进入监考台 →'}
                </button>
                <div className="proctor-mini">
                  <span>实时 SSE</span>
                  <span>代码快照</span>
                  <span>CSV 导出</span>
                </div>
              </form>
            </article>
          </div>
        </section>

        <section className="feature-grid">
          <div className="feature">
            <span className="feature-num">01</span>
            <h3>多语言自选</h3>
            <p>按机器实际安装情况提供 Python、Java、JavaScript，预留 C++ 适配位。</p>
          </div>
          <div className="feature">
            <span className="feature-num">02</span>
            <h3>错误可定位</h3>
            <p>编译失败、语法错误、运行时异常都会解析出行号，并在编辑器里打上红色标记。</p>
          </div>
          <div className="feature">
            <span className="feature-num">03</span>
            <h3>过程可见</h3>
            <p>监考端实时收到切屏、失焦、粘贴、退出全屏等事件，支持强制交卷。</p>
          </div>
          <div className="feature">
            <span className="feature-num">04</span>
            <h3>无 AI 干扰</h3>
            <p>没有聊天框、没有代码补全模型、没有 Agent 工具调用；只有编译器和测试用例。</p>
          </div>
        </section>

        <section id="references" className="references-section">
          <div className="section-heading">
            <div>
              <div className="eyebrow">OPEN SOURCE REFERENCES</div>
              <h2>链接 GitHub，站在已有系统上</h2>
            </div>
            <p>
              本项目参考以下开源项目的架构与交互，不直接复制代码。正式部署时，建议把本地判题替换为隔离执行服务。
            </p>
          </div>
          <div className="reference-grid">
            {references.map((reference) => (
              <a
                className="reference-card"
                key={reference.name}
                href={reference.href}
                target="_blank"
                rel="noreferrer"
              >
                <div className="reference-top">
                  <strong>{reference.name}</strong>
                  <span>{reference.tag}</span>
                </div>
                <p>{reference.description}</p>
                <span className="reference-link">github.com ↗</span>
              </a>
            ))}
          </div>
          <div className="reference-note">
            <strong>实现说明：</strong>
            本 MVP 使用本机子进程执行代码，便于零依赖演示；这不是安全沙箱。真实考试请使用 Judge0 / Piston
            或容器化 runner，并限制网络、文件系统和资源配额。
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <span>CodeExam · 程序机试</span>
        <span>本地演示版 · 无 AI / Agent</span>
        <span>{config ? `服务器时间 ${formatTime(config.serverTime)}` : ' '}</span>
      </footer>
    </div>
  );
}