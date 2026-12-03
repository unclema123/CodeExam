import { useCallback, useEffect, useRef, useState } from 'react';
import type { editor as MonacoEditor } from 'monaco-editor';
import { api, ApiError } from '../api';
import CodeEditor from '../components/CodeEditor';
import ResultPanel from '../components/ResultPanel';
import ThemeToggle from '../components/ThemeToggle';
import type { Diagnostic, RunResult, StudentView } from '../types';
import {
  classNames,
  examStatusText,
  formatClock,
  studentStatusText,
  useRemaining,
} from '../utils';

export interface StudentSession {
  studentId: string;
  token: string;
}

interface StudentPageProps {
  session: StudentSession;
  onExit: () => void;
}

type Busy = 'run' | 'submit' | null;
type SaveState = 'idle' | 'saving' | 'saved' | 'error';

export default function StudentPage({ session, onExit }: StudentPageProps) {
  const [view, setView] = useState<StudentView | null>(null);
  const [languageId, setLanguageId] = useState('');
  const [code, setCode] = useState('');
  const [runResult, setRunResult] = useState<RunResult | null>(null);
  const [submitResult, setSubmitResult] = useState<RunResult | null>(null);
  const [outputTab, setOutputTab] = useState<'run' | 'submit'>('run');
  const [busy, setBusy] = useState<Busy>(null);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [fullscreen, setFullscreen] = useState(false);
  const [loading, setLoading] = useState(true);

  const initialized = useRef(false);
  const viewRef = useRef<StudentView | null>(null);
  const codeRef = useRef('');
  const languageRef = useRef('');
  const codesRef = useRef<Record<string, string>>({});
  const codeTouched = useRef(false);
  const skipNextSave = useRef(true);
  const busyRef = useRef<Busy>(null);
  const autoSubmitted = useRef(false);
  const eventThrottle = useRef<Record<string, number>>({});
  const editorRef = useRef<MonacoEditor.IStandaloneCodeEditor | null>(null);

  const showNotice = useCallback((message: string) => {
    setToast(message);
  }, []);

  const handleError = useCallback(
    (caught: unknown) => {
      if (caught instanceof ApiError && caught.status === 401) {
        onExit();
        return;
      }
      setError(caught instanceof Error ? caught.message : '操作失败');
    },
    [onExit],
  );

  const applyView = useCallback((next: StudentView, force = false) => {
    setView(next);
    viewRef.current = next;
    const available = next.languages.filter((language) => language.available);
    const final = ['submitted', 'forced', 'absent'].includes(next.student.status);

    if (force || !initialized.current) {
      initialized.current = true;
      const preferred = available.some((language) => language.id === next.student.language)
        ? next.student.language
        : available[0]?.id ?? '';
      const initialCode = next.student.codes[preferred] ?? next.starterCode[preferred] ?? '';
      languageRef.current = preferred;
      codeRef.current = initialCode;
      codesRef.current = { ...next.student.codes };
      codeTouched.current = false;
      skipNextSave.current = true;
      setLanguageId(preferred);
      setCode(initialCode);
      setRunResult(next.student.result);
      setSubmitResult(next.student.result);
      setOutputTab(next.student.result ? 'submit' : 'run');
      return;
    }

    if (final) {
      const finalLanguage = available.some((language) => language.id === next.student.language)
        ? next.student.language
        : languageRef.current;
      const finalCode = next.student.codes[finalLanguage] ?? codeRef.current;
      languageRef.current = finalLanguage;
      codeRef.current = finalCode;
      codesRef.current = { ...next.student.codes };
      codeTouched.current = false;
      skipNextSave.current = true;
      setLanguageId(finalLanguage);
      setCode(finalCode);
      setRunResult(next.student.result);
      setSubmitResult(next.student.result);
      setOutputTab('submit');
      return;
    }

    const merged = { ...next.student.codes };
    if (codeTouched.current && languageRef.current) merged[languageRef.current] = codeRef.current;
    codesRef.current = merged;

    if (!available.some((language) => language.id === languageRef.current)) {
      const preferred = available[0]?.id ?? '';
      const nextCode = merged[preferred] ?? next.starterCode[preferred] ?? '';
      languageRef.current = preferred;
      codeRef.current = nextCode;
      setLanguageId(preferred);
      setCode(nextCode);
      skipNextSave.current = true;
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const next = await api.studentState(session.studentId, session.token);
      applyView(next, true);
    } catch (caught) {
      handleError(caught);
    } finally {
      setLoading(false);
    }
  }, [applyView, handleError, session.studentId, session.token]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const source = new EventSource(api.streamUrl('student', session.token, session.studentId));
    const onState = (event: MessageEvent) => {
      try {
        applyView(JSON.parse(event.data) as StudentView);
      } catch {
        // Ignore malformed SSE frames; the polling fallback will recover state.
      }
    };
    source.addEventListener('state', onState);
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false);
    return () => {
      source.removeEventListener('state', onState);
      source.close();
    };
  }, [applyView, session.studentId, session.token]);

  useEffect(() => {
    const heartbeat = window.setInterval(() => {
      void api
        .heartbeat(session.studentId, session.token)
        .then(() => setConnected(true))
        .catch(() => setConnected(false));
    }, 5_000);
    return () => window.clearInterval(heartbeat);
  }, [session.studentId, session.token]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void api
        .studentState(session.studentId, session.token)
        .then((next) => applyView(next))
        .catch(() => {});
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [applyView, session.studentId, session.token]);

  useEffect(() => {
    if (!view || !languageId || !initialized.current) return;
    if (view.student.status === 'submitted' || view.student.status === 'forced' || view.student.status === 'absent') {
      return;
    }
    if (skipNextSave.current) {
      skipNextSave.current = false;
      return;
    }
    setSaveState('saving');
    const timer = window.setTimeout(() => {
      void api
        .saveCode(session.studentId, session.token, languageRef.current, codeRef.current)
        .then(() => setSaveState('saved'))
        .catch((caught) => {
          setSaveState('error');
          if (caught instanceof ApiError && caught.status === 401) onExit();
        });
    }, 850);
    return () => window.clearTimeout(timer);
  }, [code, languageId, onExit, session.studentId, session.token, view?.student.status]);

  useEffect(() => {
    const saveNow = () => {
      if (!initialized.current) return;
      const payload = JSON.stringify({
        studentId: session.studentId,
        token: session.token,
        language: languageRef.current,
        code: codeRef.current,
      });
      try {
        void fetch('/api/student/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          keepalive: true,
        });
      } catch {
        // best effort on unload
      }
    };
    window.addEventListener('pagehide', saveNow);
    return () => window.removeEventListener('pagehide', saveNow);
  }, [session.studentId, session.token]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 3_500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const report = useCallback(
    (type: string, detail = '') => {
      const current = Date.now();
      if (current - (eventThrottle.current[type] ?? 0) < 2_000) return;
      eventThrottle.current[type] = current;
      void api.reportEvent(session.studentId, session.token, type, detail).catch(() => {});
    },
    [session.studentId, session.token],
  );

  useEffect(() => {
    if (!view || view.exam.status !== 'running') return;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        report('tab_hidden', '学生切换到其他标签页或窗口');
        showNotice('已记录：切换标签页');
      }
    };
    const onBlur = () => {
      report('window_blur', '考试窗口失去焦点');
      showNotice('已记录：窗口失焦');
    };
    const onPaste = () => {
      report('paste', '在考试页面内粘贴内容');
      showNotice('已记录：粘贴内容');
    };
    const onCopy = () => report('copy', '在考试页面内复制内容');
    const onFullscreen = () => {
      const active = Boolean(document.fullscreenElement);
      setFullscreen(active);
      if (active) report('fullscreen_enter', '进入全屏');
      else {
        report('fullscreen_exit', '退出全屏');
        showNotice('已记录：退出全屏');
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    document.addEventListener('paste', onPaste);
    document.addEventListener('copy', onCopy);
    document.addEventListener('fullscreenchange', onFullscreen);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('paste', onPaste);
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('fullscreenchange', onFullscreen);
    };
  }, [report, showNotice, view?.exam.status]);

  const remaining = useRemaining(view?.exam.endsAt ?? null, view?.serverTime);
  const isFinal = Boolean(
    view &&
      (['submitted', 'forced', 'absent'].includes(view.student.status) || view.exam.status === 'ended'),
  );
  const canWork = Boolean(view && view.exam.status === 'running' && !isFinal && remaining !== 0);
  const availableLanguages = view?.languages.filter((language) => language.available) ?? [];
  const monacoLanguage =
    view?.languages.find((language) => language.id === languageId)?.monaco ?? 'plaintext';
  const activeResult = outputTab === 'submit' ? submitResult : runResult;

  const handleRun = useCallback(async () => {
    if (!viewRef.current || busyRef.current || !canWork) return;
    busyRef.current = 'run';
    setBusy('run');
    setError('');
    try {
      const response = await api.run(
        session.studentId,
        session.token,
        languageRef.current,
        codeRef.current,
      );
      setRunResult(response.result);
      setOutputTab('run');
    } catch (caught) {
      handleError(caught);
    } finally {
      busyRef.current = null;
      setBusy(null);
    }
  }, [canWork, handleError, session.studentId, session.token]);

  const handleSubmit = useCallback(
    async (auto = false) => {
      const current = viewRef.current;
      if (!current || busyRef.current) return;
      if (['submitted', 'forced', 'absent'].includes(current.student.status)) return;
      if (!auto) {
        const confirmed = window.confirm(
          '交卷后将锁定代码，不能再修改或重新提交。确定现在交卷吗？',
        );
        if (!confirmed) return;
      }
      busyRef.current = 'submit';
      setBusy('submit');
      setError('');
      try {
        const response = await api.submit(
          session.studentId,
          session.token,
          languageRef.current,
          codeRef.current,
        );
        setSubmitResult(response.result);
        setRunResult(response.result);
        setOutputTab('submit');
        applyView(response.state);
        showNotice(auto ? '考试时间到，已自动交卷' : '交卷成功，代码已锁定');
      } catch (caught) {
        handleError(caught);
      } finally {
        busyRef.current = null;
        setBusy(null);
      }
    },
    [applyView, handleError, session.studentId, session.token, showNotice],
  );

  const submitRef = useRef(handleSubmit);
  submitRef.current = handleSubmit;

  useEffect(() => {
    if (!view || view.exam.status !== 'running' || remaining === null || remaining > 0) return;
    if (autoSubmitted.current || ['submitted', 'forced', 'absent'].includes(view.student.status)) return;
    autoSubmitted.current = true;
    void submitRef.current(true);
  }, [remaining, view]);

  const handleLanguageChange = (nextLanguage: string) => {
    if (!view || nextLanguage === languageRef.current || isFinal) return;
    const previousLanguage = languageRef.current;
    const previousCode = codeRef.current;
    codesRef.current[previousLanguage] = previousCode;
    const nextCode = codesRef.current[nextLanguage] ?? view.starterCode[nextLanguage] ?? '';
    languageRef.current = nextLanguage;
    codeRef.current = nextCode;
    codeTouched.current = true;
    skipNextSave.current = false;
    setLanguageId(nextLanguage);
    setCode(nextCode);
    setRunResult(null);
    setSubmitResult(null);
    setOutputTab('run');
    void api
      .saveCode(session.studentId, session.token, previousLanguage, previousCode)
      .catch(() => {});
  };

  const handleReset = () => {
    if (!view || isFinal) return;
    const confirmed = window.confirm('恢复当前语言模板？你写的代码会被覆盖。');
    if (!confirmed) return;
    const starter = view.starterCode[languageRef.current] ?? '';
    codeRef.current = starter;
    codesRef.current[languageRef.current] = starter;
    codeTouched.current = true;
    skipNextSave.current = false;
    setCode(starter);
    setRunResult(null);
    setSubmitResult(null);
    setOutputTab('run');
  };

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      setError('浏览器不允许进入全屏，请使用 F11 或检查权限');
    }
  };

  const goToDiagnostic = (diagnostic: Diagnostic) => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.revealLineInCenter(diagnostic.line);
    editor.setPosition({ lineNumber: diagnostic.line, column: diagnostic.column ?? 1 });
    editor.focus();
  };

  const exit = () => {
    if (!isFinal && !window.confirm('退出后本场考试仍可重新进入，但未交卷不会自动提交。确定退出？')) {
      return;
    }
    onExit();
  };

  if (loading && !view) {
    return (
      <div className="full-screen-state">
        <div className="spinner" />
        <strong>正在进入考场…</strong>
        <span>加载试题、语言环境和考试状态</span>
      </div>
    );
  }

  if (!view) {
    return (
      <div className="full-screen-state">
        <div className="state-mark">!</div>
        <strong>无法进入考场</strong>
        <span>{error || '会话已失效，请返回首页重新进入。'}</span>
        <button type="button" className="button primary" onClick={onExit}>
          返回首页
        </button>
      </div>
    );
  }

  const timerTone = remaining !== null && remaining <= 5 * 60_000 ? 'urgent' : '';
  const submitted = view.student.status === 'submitted' || view.student.status === 'forced';

  return (
    <div className="exam-shell">
      <header className="exam-topbar">
        <div className="exam-brand">
          <span className="brand-mark small">CE</span>
          <div>
            <strong>CodeExam</strong>
            <small>学生端</small>
          </div>
        </div>
        <div className="exam-title">
          <span>{view.exam.title}</span>
          <span className={classNames('status-badge', view.exam.status)}>
            {examStatusText[view.exam.status]}
          </span>
        </div>
        <div className="exam-meta">
          <div className="connection">
            <span className={classNames('dot', connected ? 'online' : 'offline')} />
            {connected ? '实时同步' : '重连中'}
          </div>
          <div className={classNames('exam-timer', timerTone)}>
            <span>剩余</span>
            <strong>{formatClock(remaining)}</strong>
          </div>
          <ThemeToggle compact />
          <button type="button" className="icon-button" onClick={() => void toggleFullscreen()} title="切换全屏">
            {fullscreen ? '⤡' : '⛶'}
          </button>
          <button type="button" className="text-button" onClick={exit}>
            退出
          </button>
        </div>
      </header>

      {view.exam.status === 'waiting' && (
        <div className="banner info">
          <strong>等待监考开始。</strong>
          你可以先阅读题目、编写代码和切换语言；开考后才能运行样例与交卷。
        </div>
      )}
      {view.exam.status === 'ended' && (
        <div className="banner warn">
          <strong>本场考试已结束。</strong>
          代码已锁定，不能再运行或提交。
        </div>
      )}
      {submitted && (
        <div className="banner good">
          <strong>
            {view.student.status === 'forced' ? '监考已强制交卷。' : '交卷成功。'}
          </strong>
          得分 <b>{view.student.score ?? 0}</b> 分
          {view.student.submittedAt ? ` · ${new Date(view.student.submittedAt).toLocaleTimeString('zh-CN', { hour12: false })}` : ''}
          。代码已锁定。
        </div>
      )}
      {error && (
        <div className="banner error">
          <strong>操作失败：</strong>
          {error}
          <button type="button" className="text-button" onClick={() => setError('')}>
            关闭
          </button>
        </div>
      )}

      <main className="exam-grid">
        <section className="problem-panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">PROBLEM</span>
              <h1>{view.exam.problem.title}</h1>
            </div>
            <span className="problem-score">100 分</span>
          </div>
          <div className="problem-body">
            <p className="problem-statement">{view.exam.problem.statement}</p>

            <div className="spec-grid">
              <div className="spec">
                <span>输入格式</span>
                <p>{view.exam.problem.inputFormat}</p>
              </div>
              <div className="spec">
                <span>输出格式</span>
                <p>{view.exam.problem.outputFormat}</p>
              </div>
            </div>

            {view.exam.problem.constraints && (
              <div className="constraints">
                <span>数据范围</span>
                <p>{view.exam.problem.constraints}</p>
              </div>
            )}

            <div className="samples">
              <div className="section-label">样例</div>
              {view.exam.problem.samples.map((sample, index) => (
                <div className="sample-card" key={`${sample.input}-${index}`}>
                  <div className="sample-head">
                    <strong>样例 {index + 1}</strong>
                    {sample.explanation && <span>{sample.explanation}</span>}
                  </div>
                  <div className="sample-grid">
                    <div>
                      <div className="detail-label">输入</div>
                      <pre>{sample.input}</pre>
                    </div>
                    <div>
                      <div className="detail-label">输出</div>
                      <pre>{sample.output}</pre>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="problem-foot">
              <span>考试码：{view.exam.joinCode}</span>
              <span>本场无 AI 提示 / 无 Agent 辅助</span>
            </div>
          </div>
        </section>

        <section className="workspace">
          <div className="workspace-toolbar">
            <div className="toolbar-left">
              <label className="language-select">
                <span>语言</span>
                <select
                  value={languageId}
                  onChange={(event) => handleLanguageChange(event.target.value)}
                  disabled={isFinal}
                >
                  {availableLanguages.map((language) => (
                    <option value={language.id} key={language.id}>
                      {language.label}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" className="button ghost small" onClick={handleReset} disabled={isFinal}>
                恢复模板
              </button>
            </div>
            <div className="toolbar-right">
              <span className={classNames('save-indicator', saveState)}>
                {saveState === 'saving'
                  ? '保存中…'
                  : saveState === 'saved'
                    ? '已自动保存'
                    : saveState === 'error'
                      ? '保存失败'
                      : '自动保存'}
              </span>
              <button
                type="button"
                className="button secondary small"
                onClick={() => void handleRun()}
                disabled={!canWork || busy !== null}
              >
                {busy === 'run' ? <span className="button-spinner" /> : '▶'} 运行样例
              </button>
              <button
                type="button"
                className="button primary small"
                onClick={() => void handleSubmit(false)}
                disabled={!canWork || busy !== null}
              >
                {busy === 'submit' ? <span className="button-spinner" /> : '⇧'} 交卷
              </button>
            </div>
          </div>

          <div className="editor-wrap">
            <CodeEditor
              value={code}
              language={monacoLanguage}
              readOnly={isFinal}
              diagnostics={activeResult?.diagnostics ?? []}
              path={`student-${view.student.id}`}
              onEditorReady={(editor) => {
                editorRef.current = editor;
              }}
              onChange={(next) => {
                codeRef.current = next;
                codesRef.current[languageRef.current] = next;
                codeTouched.current = true;
                setCode(next);
              }}
            />
            {!canWork && (
              <div className="editor-lock">
                <span>{view.exam.status === 'waiting' ? '开考后可运行与交卷' : '代码已锁定'}</span>
              </div>
            )}
          </div>

          <div className="output-panel">
            <div className="output-tabs">
              <button
                type="button"
                className={classNames('output-tab', outputTab === 'run' && 'active')}
                onClick={() => setOutputTab('run')}
              >
                运行结果
                {runResult && <span className={classNames('tab-dot', runResult.passed ? 'good' : 'bad')} />}
              </button>
              <button
                type="button"
                className={classNames('output-tab', outputTab === 'submit' && 'active')}
                onClick={() => setOutputTab('submit')}
              >
                提交结果
                {submitResult && (
                  <span className={classNames('tab-score', submitResult.passed ? 'good' : 'warn')}>
                    {submitResult.score}
                  </span>
                )}
              </button>
              <div className="output-spacer" />
              <span className="output-hint">
                {view.student.violations.tab_hidden || view.student.violations.paste
                  ? `监考记录：切屏 ${view.student.violations.tab_hidden ?? 0} · 粘贴 ${view.student.violations.paste ?? 0}`
                  : '操作会被记录到监考端'}
              </span>
            </div>
            <div className="output-body">
              <ResultPanel
                result={activeResult}
                onDiagnosticClick={goToDiagnostic}
                emptyText={
                  outputTab === 'submit'
                    ? '交卷后显示最终判题结果；隐藏用例只显示通过情况。'
                    : '点击“运行样例”检查代码；这里会显示编译、运行和逐用例结果。'
                }
              />
            </div>
          </div>
        </section>
      </main>

      <footer className="exam-statusbar">
        <span>
          考生：<b>{view.student.name}</b>（{view.student.studentNo}）
        </span>
        <span>状态：{studentStatusText[view.student.status] ?? view.student.status}</span>
        <span>
          语言：{availableLanguages.find((language) => language.id === languageId)?.label ?? languageId}
        </span>
        <span>监考事件：{Object.values(view.student.violations).reduce((a, b) => a + b, 0)} 次</span>
        <span className="statusbar-right">无 AI / Agent · 编译器与测试用例判题</span>
      </footer>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}