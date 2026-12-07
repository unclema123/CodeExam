import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from '../api';
import CodeEditor from '../components/CodeEditor';
import ResultPanel from '../components/ResultPanel';
import ThemeToggle from '../components/ThemeToggle';
import WeeklyAdminPanel from '../components/WeeklyAdminPanel';
import type { BlankItem, CompareMode, ExamPatch, ProctorStudent, ProctorView } from '../types';
import {
  classNames,
  eventText,
  eventTone,
  examStatusText,
  formatClock,
  formatDateTime,
  formatTime,
  languageLabel,
  relativeTime,
  studentStatusText,
  useRemaining,
} from '../utils';

interface ProctorPageProps {
  token: string;
  onExit: () => void;
}

type DetailTab = 'code' | 'result' | 'events';

interface QuestionDraft {
  id: string;
  type: 'code' | 'blank';
  title: string;
  statement: string;
  inputFormat: string;
  outputFormat: string;
  constraints: string;
  compare: CompareMode;
  blanksText: string;
  sampleTestsText: string;
  hiddenTestsText: string;
}

interface SettingsState {
  title: string;
  durationMinutes: number;
  joinCode: string;
  allowedLanguages: string[];
  questions: QuestionDraft[];
  activeQuestionIndex: number;
}

const MAX_QUESTIONS = 100;

function blankQuestion(index: number): QuestionDraft {
  return {
    id: `q-${Date.now().toString(36)}-${index + 1}`,
    type: 'code',
    title: `第 ${index + 1} 题`,
    statement: '',
    inputFormat: '',
    outputFormat: '',
    constraints: '',
    compare: 'strict',
    blanksText: '',
    sampleTestsText: '[]',
    hiddenTestsText: '[]',
  };
}

function questionToDraft(question: {
  id: string;
  type?: 'code' | 'blank';
  title: string;
  statement: string;
  inputFormat: string;
  outputFormat: string;
  constraints: string;
  compare?: CompareMode;
  blanks?: BlankItem[];
  sampleTests: Array<{ name: string; input: string; output: string }>;
  hiddenTests?: Array<{ name: string; input: string; output: string }>;
}): QuestionDraft {
  return {
    id: question.id,
    type: question.type === 'blank' ? 'blank' : 'code',
    title: question.title,
    statement: question.statement,
    inputFormat: question.inputFormat,
    outputFormat: question.outputFormat,
    constraints: question.constraints,
    compare: question.compare ?? 'strict',
    blanksText: (question.blanks ?? []).map((blank) => blank.answer ?? '').join('\n'),
    sampleTestsText: JSON.stringify(question.sampleTests ?? [], null, 2),
    hiddenTestsText: JSON.stringify(question.hiddenTests ?? [], null, 2),
  };
}

interface CredentialFormState {
  currentKey: string;
  joinCode: string;
  proctorKey: string;
  confirmKey: string;
}

const EMPTY_CREDENTIAL_FORM: CredentialFormState = {
  currentKey: '',
  joinCode: '',
  proctorKey: '',
  confirmKey: '',
};

function parseTests(text: string, label: string) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`${label}不是合法 JSON`);
  }
  if (!Array.isArray(parsed)) throw new Error(`${label}必须是数组`);
  return parsed.map((item, index) => {
    if (!item || typeof item !== 'object') throw new Error(`${label}第 ${index + 1} 项格式错误`);
    const record = item as Record<string, unknown>;
    return {
      name: String(record.name ?? `${label} ${index + 1}`),
      input: String(record.input ?? ''),
      output: String(record.output ?? ''),
      hidden: label.includes('隐藏'),
    };
  });
}

export default function ProctorPage({ token, onExit }: ProctorPageProps) {
  const [view, setView] = useState<ProctorView | null>(null);
  const [tab, setTab] = useState<'exam' | 'weekly'>('exam');
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('code');
  const [detailQuestionId, setDetailQuestionId] = useState('');
  const [codeLanguage, setCodeLanguage] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<SettingsState | null>(null);
  const [settingsError, setSettingsError] = useState('');
  const [credentialOpen, setCredentialOpen] = useState(false);
  const [credentialForm, setCredentialForm] = useState<CredentialFormState>(EMPTY_CREDENTIAL_FORM);
  const [credentialError, setCredentialError] = useState('');
  const [credentialLinks, setCredentialLinks] = useState<{ approve: string; reject: string } | null>(null);
  const [toast, setToast] = useState('');
  const selectedRef = useRef<string | null>(null);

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

  const applyView = useCallback((next: ProctorView) => {
    setView(next);
    if (selectedRef.current && !next.students.some((student) => student.id === selectedRef.current)) {
      selectedRef.current = null;
      setSelectedId(null);
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const next = await api.proctorState(token);
      applyView(next);
    } catch (caught) {
      handleError(caught);
    } finally {
      setLoading(false);
    }
  }, [applyView, handleError, token]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const source = new EventSource(api.streamUrl('proctor', token));
    const onState = (event: MessageEvent) => {
      try {
        applyView(JSON.parse(event.data) as ProctorView);
      } catch {
        // polling fallback below recovers
      }
    };
    source.addEventListener('state', onState);
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false);
    return () => {
      source.removeEventListener('state', onState);
      source.close();
    };
  }, [applyView, token]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void api.proctorState(token).then(applyView).catch(() => setConnected(false));
    }, 12_000);
    return () => window.clearInterval(timer);
  }, [applyView, token]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 3_000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const selected = useMemo(
    () => view?.students.find((student) => student.id === selectedId) ?? null,
    [selectedId, view],
  );

  useEffect(() => {
    if (!selected) return;
    const firstQuestionId = view?.exam.questions[0]?.id ?? '';
    setDetailQuestionId(firstQuestionId);
    const languages = Object.keys(selected.codes?.[firstQuestionId] ?? {});
    setCodeLanguage(
      selected.language && languages.includes(selected.language)
        ? selected.language
        : languages[0] || selected.language || '',
    );
    setDetailTab('code');
  }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  const remaining = useRemaining(view?.exam.endsAt ?? null, view?.serverTime);
  const exam = view?.exam;

  const runAction = async (name: string, action: () => Promise<{ state: ProctorView }>) => {
    setBusy(name);
    setError('');
    try {
      const result = await action();
      applyView(result.state);
      return true;
    } catch (caught) {
      handleError(caught);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const startExam = async () => {
    if (!window.confirm('开始考试后计时立即启动，学生可以运行和交卷。确定开始？')) return;
    if (await runAction('start', () => api.startExam(token))) setToast('考试已开始');
  };

  const endExam = async () => {
    if (!window.confirm('结束考试会锁定所有学生代码，未交卷学生将被标记为未交卷。确定结束？')) return;
    if (await runAction('end', () => api.endExam(token))) setToast('考试已结束');
  };

  const resetExam = async () => {
    if (!window.confirm('重置会清空本场所有学生、代码、事件和成绩，且无法恢复。确定重置？')) return;
    if (await runAction('reset', () => api.resetExam(token))) {
      selectedRef.current = null;
      setSelectedId(null);
      setToast('考试数据已重置，可以重新开始');
    }
  };

  const forceSubmit = async (student: ProctorStudent) => {
    if (!window.confirm(`确定强制 ${student.name} 交卷？该学生将不能再修改代码。`)) return;
    if (await runAction('force', () => api.forceSubmit(token, student.id))) {
      setToast(`已强制 ${student.name} 交卷`);
    }
  };

  const removeStudent = async (student: ProctorStudent) => {
    const label = `${student.name}（${student.studentNo}）`;
    if (
      !window.confirm(
        `确定将 ${label} 从本场考试剔除？\n\n该考生会立即被移出考场，成绩和代码不再计入统计和导出，且不能重新进入本场考试。\n\n重置本场后可重新入场。`,
      )
    ) {
      return;
    }
    if (await runAction('remove', () => api.removeStudent(token, student.id))) {
      setToast(`已剔除 ${student.name}`);
    }
  };

  const openSettings = () => {
    if (!exam) return;
    setSettingsError('');
    setSettings({
      title: exam.title,
      durationMinutes: exam.durationMinutes,
      joinCode: exam.joinCode,
      allowedLanguages: [...exam.allowedLanguages],
      questions: exam.questions.map(questionToDraft),
      activeQuestionIndex: 0,
    });
    setSettingsOpen(true);
  };

  const saveSettings = async () => {
    if (!settings || !exam) return;
    setSettingsError('');
    try {
      if (!settings.allowedLanguages.length) throw new Error('至少选择一种语言');
      if (!settings.title.trim()) throw new Error('考试名称不能为空');
      if (settings.questions.length < 1) throw new Error('至少需要 1 道题目');
      if (settings.questions.length > MAX_QUESTIONS) {
        throw new Error(`最多支持 ${MAX_QUESTIONS} 道题目`);
      }
      const questions = settings.questions.map((question, index) => {
        if (!question.title.trim()) throw new Error(`第 ${index + 1} 题标题不能为空`);
        return {
          id: question.id,
          type: question.type,
          title: question.title.trim(),
          statement: question.statement,
          inputFormat: question.inputFormat,
          outputFormat: question.outputFormat,
          constraints: question.constraints,
          compare: question.compare,
          blanks: question.blanksText
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
            .map((answer, blankIndex) => ({
              id: `b${blankIndex + 1}`,
              label: `第 ${blankIndex + 1} 空`,
              answer,
              compare: question.compare,
            })),
          sampleTests: parseTests(question.sampleTestsText, `第 ${index + 1} 题样例`),
          hiddenTests: parseTests(question.hiddenTestsText, `第 ${index + 1} 题隐藏用例`),
        };
      });
      const patch: ExamPatch = {
        title: settings.title.trim(),
        durationMinutes: settings.durationMinutes,
        joinCode: settings.joinCode.trim().toUpperCase(),
        allowedLanguages: settings.allowedLanguages,
        questions,
      };
      setBusy('settings');
      const response = await api.updateExam(token, patch);
      applyView(response.state);
      setSettingsOpen(false);
      setToast(`试卷设置已保存，共 ${questions.length} 道题`);
    } catch (caught) {
      setSettingsError(caught instanceof Error ? caught.message : '保存失败');
    } finally {
      setBusy(null);
    }
  };

  const updateActiveQuestion = (patch: Partial<QuestionDraft>) => {
    if (!settings) return;
    setSettings({
      ...settings,
      questions: settings.questions.map((question, index) =>
        index === settings.activeQuestionIndex ? { ...question, ...patch } : question,
      ),
    });
  };

  const addQuestion = () => {
    if (!settings) return;
    if (settings.questions.length >= MAX_QUESTIONS) {
      setSettingsError(`最多支持 ${MAX_QUESTIONS} 道题目`);
      return;
    }
    const next = [...settings.questions, blankQuestion(settings.questions.length)];
    setSettings({ ...settings, questions: next, activeQuestionIndex: next.length - 1 });
    setSettingsError('');
  };

  const removeQuestion = () => {
    if (!settings) return;
    if (settings.questions.length <= 1) {
      setSettingsError('至少保留 1 道题目');
      return;
    }
    const questions = settings.questions.filter(
      (_, index) => index !== settings.activeQuestionIndex,
    );
    setSettings({
      ...settings,
      questions,
      activeQuestionIndex: Math.min(settings.activeQuestionIndex, questions.length - 1),
    });
    setSettingsError('');
  };

  const moveQuestion = (delta: number) => {
    if (!settings) return;
    const from = settings.activeQuestionIndex;
    const to = from + delta;
    if (to < 0 || to >= settings.questions.length) return;
    const questions = [...settings.questions];
    [questions[from], questions[to]] = [questions[to], questions[from]];
    setSettings({ ...settings, questions, activeQuestionIndex: to });
  };

  const openCredentialModal = () => {
    setCredentialError('');
    setCredentialLinks(null);
    setCredentialForm({ ...EMPTY_CREDENTIAL_FORM, joinCode: exam?.joinCode ?? '' });
    setCredentialOpen(true);
  };

  const closeCredentialModal = () => {
    setCredentialOpen(false);
    setCredentialLinks(null);
  };

  const submitCredentialChange = async () => {
    setCredentialError('');
    const { currentKey, joinCode, proctorKey, confirmKey } = credentialForm;
    if (!currentKey) {
      setCredentialError('请输入当前监考口令以验证身份');
      return;
    }
    if (joinCode.trim().length < 4) {
      setCredentialError('新考试码至少 4 位');
      return;
    }
    if (proctorKey.length < 8) {
      setCredentialError('新监考口令至少 8 位');
      return;
    }
    if (proctorKey !== confirmKey) {
      setCredentialError('两次输入的新监考口令不一致');
      return;
    }
    setBusy('credentials');
    try {
      const response = await api.requestCredentialChange(token, {
        currentKey,
        joinCode: joinCode.trim().toUpperCase(),
        proctorKey,
        confirmKey,
      });
      applyView(response.state);
      if (response.localApproval && response.approvePath && response.rejectPath) {
        setCredentialLinks({ approve: response.approvePath, reject: response.rejectPath });
        setToast('本地审批模式：请点击下方批准或拒绝链接');
        return;
      }
      setCredentialOpen(false);
      setCredentialForm(EMPTY_CREDENTIAL_FORM);
      setToast(`审批申请已发送至 ${response.ownerEmail}`);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        setCredentialError('当前监考口令不正确，请重新输入');
        return;
      }
      setCredentialError(caught instanceof Error ? caught.message : '提交申请失败');
    } finally {
      setBusy(null);
    }
  };

  const openStudent = (student: ProctorStudent) => {
    selectedRef.current = student.id;
    setSelectedId(student.id);
    const firstQuestionId = view?.exam.questions[0]?.id ?? '';
    setDetailQuestionId(firstQuestionId);
    const languages = Object.keys(student.codes?.[firstQuestionId] ?? {});
    setCodeLanguage(
      student.language && languages.includes(student.language)
        ? student.language
        : languages[0] || student.language || '',
    );
    setDetailTab('code');
  };

  const closeStudent = () => {
    selectedRef.current = null;
    setSelectedId(null);
  };

  if (loading && !view) {
    return (
      <div className="full-screen-state">
        <div className="spinner" />
        <strong>正在进入监考台…</strong>
        <span>拉取学生列表、考试状态和事件流</span>
      </div>
    );
  }

  if (!view || !exam) {
    return (
      <div className="full-screen-state">
        <div className="state-mark">!</div>
        <strong>无法进入监考台</strong>
        <span>{error || '监考会话已失效，请返回首页重新登录。'}</span>
        <button type="button" className="button primary" onClick={onExit}>
          返回首页
        </button>
      </div>
    );
  }

  const availableLanguages = view.languages.filter((language) => language.available);
  const totalViolations = view.stats.violationCount;
  const activeQuestionDraft = settings
    ? settings.questions[settings.activeQuestionIndex] ?? settings.questions[0] ?? null
    : null;
  const selectedQuestion = selected
    ? exam.questions.find((question) => question.id === detailQuestionId) ??
      exam.questions[0] ??
      null
    : null;
  const selectedResult = selectedQuestion
    ? selected?.results?.[selectedQuestion.id] ?? null
    : null;
  const selectedCode = selectedQuestion
    ? selected?.codes?.[selectedQuestion.id]?.[codeLanguage] ?? ''
    : '';
  const selectedQuestionIndex = selectedQuestion
    ? exam.questions.findIndex((question) => question.id === selectedQuestion.id)
    : -1;
  const selectedEvents = selected
    ? view.events.filter((event) => event.studentId === selected.id)
    : [];

  return (
    <div className="proctor-shell">
      <header className="proctor-topbar">
        <div className="exam-brand">
          <span className="brand-mark small">CE</span>
          <div>
            <strong>CodeExam</strong>
            <small>监考台</small>
          </div>
        </div>
        <div className="exam-title">
          <span>{exam.title}</span>
          <span className={classNames('status-badge', exam.status)}>{examStatusText[exam.status]}</span>
        </div>
        <div className="exam-meta">
          <div className="connection">
            <span className={classNames('dot', connected ? 'online' : 'offline')} />
            {connected ? '实时同步' : '轮询中'}
          </div>
          <div className={classNames('exam-timer', remaining !== null && remaining <= 5 * 60_000 ? 'urgent' : '')}>
            <span>剩余</span>
            <strong>{formatClock(remaining)}</strong>
          </div>
          <ThemeToggle compact />
          <div className="proctor-tabs" role="tablist" aria-label="监考台视图">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'exam'}
              className={tab === 'exam' ? 'proctor-tab active' : 'proctor-tab'}
              onClick={() => setTab('exam')}
            >
              监考
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'weekly'}
              className={tab === 'weekly' ? 'proctor-tab active' : 'proctor-tab'}
              onClick={() => setTab('weekly')}
            >
              周记
            </button>
          </div>
          <button type="button" className="text-button" onClick={() => window.confirm('退出监考台？') && onExit()}>
            退出
          </button>
        </div>
      </header>

      {error && (
        <div className="banner error">
          <strong>操作失败：</strong>
          {error}
          <button type="button" className="text-button" onClick={() => setError('')}>
            关闭
          </button>
        </div>
      )}

      <main className="proctor-main">
        {tab === 'weekly' ? (
          <WeeklyAdminPanel token={token} />
        ) : (
          <>
        <section className="proctor-head">
          <div>
            <div className="eyebrow">LIVE PROCTORING</div>
            <h1>全场状态</h1>
            <p>
              考试码 <code>{exam.joinCode}</code> · {exam.durationMinutes} 分钟 · {exam.questions.length} 道题 · 开始于{' '}
              {exam.startsAt ? formatTime(exam.startsAt) : '尚未开始'}
            </p>
          </div>
          <div className="proctor-actions">
            {exam.status === 'waiting' && (
              <button type="button" className="button primary" onClick={() => void startExam()} disabled={busy !== null}>
                {busy === 'start' ? <span className="button-spinner" /> : '▶'} 开始考试
              </button>
            )}
            {exam.status === 'running' && (
              <button type="button" className="button danger" onClick={() => void endExam()} disabled={busy !== null}>
                {busy === 'end' ? <span className="button-spinner" /> : '■'} 结束考试
              </button>
            )}
            {exam.status === 'ended' && (
              <button type="button" className="button secondary" onClick={() => void resetExam()} disabled={busy !== null}>
                重置本场
              </button>
            )}
            <button type="button" className="button ghost" onClick={openSettings}>
              试卷设置
            </button>
            <button type="button" className="button ghost" onClick={openCredentialModal}>
              修改凭据
            </button>
            <a className="button ghost" href={api.exportUrl(token)} target="_blank" rel="noreferrer">
              导出 CSV
            </a>
          </div>
        </section>

        <section className="stat-grid">
          <div className="stat-card">
            <span>在线学生</span>
            <strong>
              {view.stats.online}
              <small> / {view.stats.total}</small>
            </strong>
            <em>15 秒内有心跳</em>
          </div>
          <div className="stat-card">
            <span>已交卷</span>
            <strong>{view.stats.submitted}</strong>
            <em>含强制 · 部分交卷 {view.stats.partial}</em>
          </div>
          <div className="stat-card">
            <span>平均分</span>
            <strong>{view.stats.averageScore}</strong>
            <em>已交卷学生</em>
          </div>
          <div className={classNames('stat-card', totalViolations > 0 && 'alert')}>
            <span>监考事件</span>
            <strong>{totalViolations}</strong>
            <em>切屏 / 失焦 / 粘贴 / 退出全屏</em>
          </div>
        </section>

        <div className="proctor-grid">
          <section className="students-panel panel">
            <div className="panel-head-row">
              <div>
                <span className="panel-kicker">STUDENTS</span>
                <h2>考生列表</h2>
              </div>
              <span className="panel-count">{view.students.length} 人</span>
            </div>
            {view.students.length === 0 ? (
              <div className="empty-block">
                <strong>还没有学生进入</strong>
                <span>把考试码 {exam.joinCode} 发给学生，进入后会实时出现在这里。</span>
              </div>
            ) : (
              <div className="table-scroll">
                <table className="student-table">
                  <thead>
                    <tr>
                      <th>考生</th>
                      <th>状态</th>
                      <th>语言</th>
                      <th>得分</th>
                      <th>违规</th>
                      <th>最后在线</th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.students.map((student) => {
                      const violations = Object.values(student.violations).reduce((a, b) => a + Number(b || 0), 0);
                      return (
                        <tr
                          key={student.id}
                          className={classNames(selectedId === student.id && 'selected')}
                          onClick={() => openStudent(student)}
                        >
                          <td>
                            <div className="student-cell">
                              <span className={classNames('presence', student.online ? 'online' : 'offline')} />
                              <div>
                                <strong>{student.name}</strong>
                                <small>{student.studentNo}</small>
                              </div>
                            </div>
                          </td>
                          <td>
                            <div className="student-status-cell">
                              <span className={classNames('student-status', student.status)}>
                                {studentStatusText[student.status] ?? student.status}
                              </span>
                              <small>
                                {student.answeredCount}/{student.questionCount}
                              </small>
                            </div>
                          </td>
                          <td>{languageLabel(student.language, view.languages)}</td>
                          <td>
                            <strong className={student.score !== null ? 'score-value' : 'muted'}>
                              {student.score ?? '—'}
                            </strong>
                          </td>
                          <td>
                            <span className={classNames('violation-count', violations > 0 && 'has')}>
                              {violations}
                            </span>
                          </td>
                          <td className="muted">{relativeTime(student.lastSeen)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="events-panel panel">
            <div className="panel-head-row">
              <div>
                <span className="panel-kicker">EVENT STREAM</span>
                <h2>实时事件</h2>
              </div>
              <span className="live-label">
                <span className="pulse-dot" /> LIVE
              </span>
            </div>
            <div className="event-list">
              {view.events.length === 0 ? (
                <div className="empty-block small">
                  <strong>暂无事件</strong>
                  <span>学生进入、运行、交卷、切屏都会出现在这里。</span>
                </div>
              ) : (
                view.events.slice(0, 60).map((event) => (
                  <div className={classNames('event-item', eventTone(event.type))} key={event.id}>
                    <div className="event-top">
                      <strong>{event.studentName}</strong>
                      <span>{formatTime(event.at)}</span>
                    </div>
                    <div className="event-body">
                      <span className={classNames('event-type', eventTone(event.type))}>
                        {eventText[event.type] ?? event.type}
                      </span>
                      {event.detail && <span>{event.detail}</span>}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
          </>
        )}
      </main>

      {selected && (
        <div className="drawer-backdrop" onClick={closeStudent}>
          <aside className="student-drawer" onClick={(event) => event.stopPropagation()}>
            <div className="drawer-head">
              <div>
                <span className="panel-kicker">STUDENT DETAIL</span>
                <h2>{selected.name}</h2>
                <p>
                  {selected.studentNo} · {languageLabel(selected.language, view.languages)} · 加入于{' '}
                  {formatDateTime(selected.joinedAt)}
                </p>
              </div>
              <button type="button" className="icon-button" onClick={closeStudent} aria-label="关闭">
                ×
              </button>
            </div>

            <div className="drawer-meta">
              <div>
                <span>状态</span>
                <strong>{studentStatusText[selected.status] ?? selected.status}</strong>
              </div>
              <div>
                <span>得分</span>
                <strong>{selected.score ?? '—'}</strong>
              </div>
              <div>
                <span>已提交</span>
                <strong>
                  {selected.answeredCount}/{selected.questionCount}
                </strong>
              </div>
              <div>
                <span>最后在线</span>
                <strong>{relativeTime(selected.lastSeen)}</strong>
              </div>
              <div>
                <span>违规</span>
                <strong>{Object.values(selected.violations).reduce((a, b) => a + Number(b || 0), 0)}</strong>
              </div>
            </div>

            <div className="drawer-actions">
              <div className="tab-row">
                <button
                  type="button"
                  className={classNames('tab-button', detailTab === 'code' && 'active')}
                  onClick={() => setDetailTab('code')}
                >
                  代码快照
                </button>
                <button
                  type="button"
                  className={classNames('tab-button', detailTab === 'result' && 'active')}
                  onClick={() => setDetailTab('result')}
                >
                  判题结果
                </button>
                <button
                  type="button"
                  className={classNames('tab-button', detailTab === 'events' && 'active')}
                  onClick={() => setDetailTab('events')}
                >
                  个人事件 {selectedEvents.length}
                </button>
              </div>
              <div className="drawer-action-buttons">
                {selected.status !== 'submitted' && selected.status !== 'forced' && (
                  <button
                    type="button"
                    className="button danger small"
                    onClick={() => void forceSubmit(selected)}
                  >
                    强制交卷
                  </button>
                )}
                <button
                  type="button"
                  className="button danger small"
                  onClick={() => void removeStudent(selected)}
                  disabled={busy !== null}
                >
                  剔除考生
                </button>
              </div>
            </div>

            {detailTab === 'code' && (
              <div className="drawer-code">
                <div className="detail-question-tabs">
                  {exam.questions.map((question, index) => (
                    <button
                      type="button"
                      key={question.id}
                      className={classNames(
                        'code-lang',
                        question.id === selectedQuestion?.id && 'active',
                      )}
                      onClick={() => {
                        setDetailQuestionId(question.id);
                        const languages = Object.keys(selected.codes?.[question.id] ?? {});
                        if (!languages.includes(codeLanguage)) {
                          setCodeLanguage(languages[0] || selected.language || '');
                        }
                      }}
                      title={question.title}
                    >
                      {index + 1}
                    </button>
                  ))}
                </div>
                <div className="code-lang-tabs">
                  {Object.keys(selected.codes?.[selectedQuestion?.id ?? ''] ?? {}).map((language) => (
                    <button
                      type="button"
                      key={language}
                      className={classNames('code-lang', codeLanguage === language && 'active')}
                      onClick={() => setCodeLanguage(language)}
                    >
                      {languageLabel(language, view.languages)}
                    </button>
                  ))}
                  {selectedQuestion &&
                    Object.keys(selected.codes?.[selectedQuestion.id] ?? {}).length === 0 && (
                      <span className="section-note">该题还没有代码快照</span>
                    )}
                </div>
                <div className="drawer-editor">
                  <CodeEditor
                    value={selectedCode}
                    language={view.languages.find((item) => item.id === codeLanguage)?.monaco ?? 'plaintext'}
                    readOnly
                    diagnostics={selectedResult?.diagnostics ?? []}
                    path={`proctor-${selected.id}-${selectedQuestion?.id ?? 'q'}`}
                  />
                </div>
                <div className="drawer-code-foot">
                  <span>代码长度：{selectedCode.length} 字符</span>
                  <span>
                    第 {selectedQuestionIndex + 1}/{exam.questions.length} 题 · 自动保存的最新快照
                  </span>
                </div>
              </div>
            )}

            {detailTab === 'result' && (
              <div className="drawer-result">
                <div className="detail-question-tabs">
                  {exam.questions.map((question, index) => (
                    <button
                      type="button"
                      key={question.id}
                      className={classNames(
                        'code-lang',
                        question.id === selectedQuestion?.id && 'active',
                      )}
                      onClick={() => setDetailQuestionId(question.id)}
                      title={question.title}
                    >
                      {index + 1}
                      {selected.results?.[question.id] ? ' ✓' : ''}
                    </button>
                  ))}
                </div>
                <ResultPanel
                  result={selectedResult}
                  emptyText="该学生还没有提交本题，因此没有最终判题结果。"
                />
              </div>
            )}

            {detailTab === 'events' && (
              <div className="drawer-events">
                {selectedEvents.length === 0 ? (
                  <div className="empty-block small">该学生暂无事件。</div>
                ) : (
                  selectedEvents.map((event) => (
                    <div className={classNames('event-item', eventTone(event.type))} key={event.id}>
                      <div className="event-top">
                        <strong>{eventText[event.type] ?? event.type}</strong>
                        <span>{formatDateTime(event.at)}</span>
                      </div>
                      {event.detail && <p>{event.detail}</p>}
                    </div>
                  ))
                )}
              </div>
            )}
          </aside>
        </div>
      )}

      {credentialOpen && (
        <div className="modal-backdrop" onClick={closeCredentialModal}>
          <div className="settings-modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <div>
                <span className="panel-kicker">CREDENTIALS</span>
                <h2>修改考试码 / 监考口令</h2>
                <p>
                  提交后进入审批流程（管理员邮件或本地审批）；需输入当前监考口令验证身份，
                  批准后立即生效。
                </p>
              </div>
              <button
                type="button"
                className="icon-button"
                onClick={closeCredentialModal}
                aria-label="关闭"
              >
                ×
              </button>
            </div>

            <div className="settings-body">
              <div className="form-row">
                <label>
                  当前监考口令（身份验证）
                  <input
                    type="password"
                    autoComplete="current-password"
                    placeholder="请输入当前口令"
                    value={credentialForm.currentKey}
                    onChange={(event) =>
                      setCredentialForm({ ...credentialForm, currentKey: event.target.value })
                    }
                  />
                </label>
                <label>
                  新考试码
                  <input
                    placeholder="至少 4 位"
                    value={credentialForm.joinCode}
                    onChange={(event) =>
                      setCredentialForm({ ...credentialForm, joinCode: event.target.value })
                    }
                    disabled={exam?.status === 'running'}
                  />
                </label>
              </div>

              <div className="form-row">
                <label>
                  新监考口令
                  <input
                    type="password"
                    autoComplete="new-password"
                    placeholder="至少 8 位"
                    value={credentialForm.proctorKey}
                    onChange={(event) =>
                      setCredentialForm({ ...credentialForm, proctorKey: event.target.value })
                    }
                  />
                </label>
                <label>
                  确认新监考口令
                  <input
                    type="password"
                    autoComplete="new-password"
                    placeholder="再次输入新口令"
                    value={credentialForm.confirmKey}
                    onChange={(event) =>
                      setCredentialForm({ ...credentialForm, confirmKey: event.target.value })
                    }
                  />
                </label>
              </div>

              <div className="settings-section">
                <div className="section-label">最近审批记录</div>
                {(view?.credentialRequests ?? []).length ? (
                  (view?.credentialRequests ?? []).slice(0, 5).map((item) => (
                    <div className="section-note" key={item.id}>
                      {formatDateTime(item.createdAt)} · 新考试码 {item.joinCode} ·{' '}
                      {
                        ({
                          pending: '待审批',
                          approved: '已批准',
                          rejected: '已拒绝',
                          expired: '已过期',
                          email_failed: '邮件发送失败',
                        } as Record<string, string>)[item.status] ?? item.status
                      }
                    </div>
                  ))
                ) : (
                  <div className="section-note">暂无修改申请。</div>
                )}
              </div>

              {credentialLinks && (
                <div className="credential-approval">
                  <div className="section-label">本地审批模式</div>
                  <div className="section-note">
                    没有发送邮件。请在 30 分钟内点击下面任一链接；批准后立即生效，并清空所有监考会话。
                  </div>
                  <div className="credential-approval-actions">
                    <a
                      className="button primary"
                      href={credentialLinks.approve}
                      target="_blank"
                      rel="noreferrer"
                    >
                      批准修改
                    </a>
                    <a
                      className="button danger"
                      href={credentialLinks.reject}
                      target="_blank"
                      rel="noreferrer"
                    >
                      拒绝修改
                    </a>
                  </div>
                </div>
              )}

              {credentialError && <div className="inline-error">{credentialError}</div>}
              {exam?.status === 'running' && (
                <div className="section-note">考试进行中不能修改凭据，请结束或重置后再提交申请。</div>
              )}
            </div>

            <div className="modal-foot">
              <button type="button" className="button ghost" onClick={closeCredentialModal}>
                取消
              </button>
              <button
                type="button"
                className="button primary"
                onClick={() => void submitCredentialChange()}
                disabled={busy !== null || exam?.status === 'running' || credentialLinks !== null}
              >
                {busy === 'credentials' ? '提交中…' : credentialLinks ? '申请已创建' : '提交审批申请'}
              </button>
            </div>
          </div>
        </div>
      )}

      {settingsOpen && settings && (
        <div className="modal-backdrop" onClick={() => setSettingsOpen(false)}>
          <div className="settings-modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <div>
                <span className="panel-kicker">EXAM CONFIG</span>
                <h2>试卷设置</h2>
                <p>考试进行中不能修改；保存后立即生效。</p>
              </div>
              <button type="button" className="icon-button" onClick={() => setSettingsOpen(false)} aria-label="关闭">
                ×
              </button>
            </div>

            <div className="settings-body">
              <div className="form-row">
                <label>
                  考试名称
                  <input
                    value={settings.title}
                    onChange={(event) => setSettings({ ...settings, title: event.target.value })}
                    disabled={exam.status === 'running'}
                  />
                </label>
                <label>
                  时长（分钟）
                  <input
                    type="number"
                    min={1}
                    max={240}
                    value={settings.durationMinutes}
                    onChange={(event) =>
                      setSettings({ ...settings, durationMinutes: Number(event.target.value) })
                    }
                    disabled={exam.status === 'running'}
                  />
                </label>
                <label>
                  考试码
                  <input
                    value={settings.joinCode}
                    onChange={(event) => setSettings({ ...settings, joinCode: event.target.value })}
                    disabled={exam.status === 'running'}
                  />
                </label>
              </div>

              <div className="settings-section">
                <div className="section-label">允许语言</div>
                <div className="language-checkboxes">
                  {view.languages.map((language) => (
                    <label key={language.id} className={classNames('check-chip', !language.available && 'disabled')}>
                      <input
                        type="checkbox"
                        checked={settings.allowedLanguages.includes(language.id)}
                        onChange={(event) => {
                          const next = event.target.checked
                            ? [...settings.allowedLanguages, language.id]
                            : settings.allowedLanguages.filter((id) => id !== language.id);
                          setSettings({ ...settings, allowedLanguages: next });
                        }}
                        disabled={exam.status === 'running' || !language.available}
                      />
                      {language.label}
                      {!language.available && <span>{language.reason}</span>}
                    </label>
                  ))}
                </div>
              </div>

              <div className="settings-section">
                <div className="question-editor-head">
                  <div>
                    <div className="section-label">题目列表</div>
                    <p className="section-note">
                      共 {settings.questions.length} 道题，最多 {MAX_QUESTIONS} 道；学生可自由切换。
                    </p>
                  </div>
                  <div className="question-editor-actions">
                    <button
                      type="button"
                      className="button ghost small"
                      onClick={() => moveQuestion(-1)}
                      disabled={exam.status === 'running' || settings.activeQuestionIndex === 0}
                    >
                      ↑ 上移
                    </button>
                    <button
                      type="button"
                      className="button ghost small"
                      onClick={() => moveQuestion(1)}
                      disabled={
                        exam.status === 'running' ||
                        settings.activeQuestionIndex >= settings.questions.length - 1
                      }
                    >
                      ↓ 下移
                    </button>
                    <button
                      type="button"
                      className="button secondary small"
                      onClick={addQuestion}
                      disabled={exam.status === 'running' || settings.questions.length >= MAX_QUESTIONS}
                    >
                      + 新增题目
                    </button>
                    <button
                      type="button"
                      className="button danger small"
                      onClick={removeQuestion}
                      disabled={exam.status === 'running' || settings.questions.length <= 1}
                    >
                      删除本题
                    </button>
                  </div>
                </div>
                <div className="question-tabs">
                  {settings.questions.map((question, index) => (
                    <button
                      type="button"
                      key={question.id}
                      className={classNames(
                        'question-chip',
                        index === settings.activeQuestionIndex && 'active',
                      )}
                      onClick={() =>
                        setSettings({ ...settings, activeQuestionIndex: index })
                      }
                      disabled={exam.status === 'running'}
                      title={question.title}
                    >
                      <span>{index + 1}</span>
                      <em>{question.title || '未命名'}</em>
                    </button>
                  ))}
                </div>
              </div>

              {activeQuestionDraft && (
                <div className="settings-section">
                  <div className="section-label">
                    第 {settings.activeQuestionIndex + 1} 题内容
                  </div>
                  <label>
                    题目标题
                    <input
                      value={activeQuestionDraft.title}
                      onChange={(event) => updateActiveQuestion({ title: event.target.value })}
                      disabled={exam.status === 'running'}
                    />
                  </label>
                  <label>
                    题型
                    <select
                      value={activeQuestionDraft.type}
                      onChange={(event) =>
                        updateActiveQuestion({ type: event.target.value as 'code' | 'blank' })
                      }
                      disabled={exam.status === 'running'}
                    >
                      <option value="code">编程题（运行代码判分）</option>
                      <option value="blank">填空题（比对文字答案）</option>
                    </select>
                  </label>
                  <label>
                    题目描述
                    <textarea
                      rows={5}
                      value={activeQuestionDraft.statement}
                      onChange={(event) => updateActiveQuestion({ statement: event.target.value })}
                      disabled={exam.status === 'running'}
                    />
                  </label>
                  <div className="form-row">
                    <label>
                      输入格式
                      <textarea
                        rows={3}
                        value={activeQuestionDraft.inputFormat}
                        onChange={(event) =>
                          updateActiveQuestion({ inputFormat: event.target.value })
                        }
                        disabled={exam.status === 'running'}
                      />
                    </label>
                    <label>
                      输出格式
                      <textarea
                        rows={3}
                        value={activeQuestionDraft.outputFormat}
                        onChange={(event) =>
                          updateActiveQuestion({ outputFormat: event.target.value })
                        }
                        disabled={exam.status === 'running'}
                      />
                    </label>
                  </div>
                  <label>
                    数据范围
                    <textarea
                      rows={2}
                      value={activeQuestionDraft.constraints}
                      onChange={(event) =>
                        updateActiveQuestion({ constraints: event.target.value })
                      }
                      disabled={exam.status === 'running'}
                    />
                  </label>
                  <label>
                    判定方式
                    <select
                      value={activeQuestionDraft.compare}
                      onChange={(event) =>
                        updateActiveQuestion({ compare: event.target.value as CompareMode })
                      }
                      disabled={exam.status === 'running'}
                    >
                      <option value="strict">严格比对（默认）</option>
                      <option value="ignoreCase">忽略大小写</option>
                      <option value="ignoreSpaces">忽略所有空白（空格/换行）</option>
                      <option value="float">浮点数容差 1e-6</option>
                    </select>
                  </label>
                  {activeQuestionDraft.type === 'blank' && (
                    <label>
                      每空答案（一行一个空，按顺序）
                      <textarea
                        rows={5}
                        className="mono-input"
                        value={activeQuestionDraft.blanksText}
                        onChange={(event) =>
                          updateActiveQuestion({ blanksText: event.target.value })
                        }
                        placeholder={'第 1 空的答案\n第 2 空的答案'}
                        disabled={exam.status === 'running'}
                      />
                      <span className="field-hint">
                        学生看到「第 1 空」「第 2 空」，答案按上面的判定方式比对；一行一个，空行忽略。
                      </span>
                    </label>
                  )}
                </div>
              )}

              {activeQuestionDraft && (
                <div className="settings-section">
                  <div className="section-label">第 {settings.activeQuestionIndex + 1} 题测试用例 JSON</div>
                  <div className="test-json-grid">
                    <label>
                      样例用例
                      <textarea
                        rows={10}
                        className="mono-input"
                        value={activeQuestionDraft.sampleTestsText}
                        onChange={(event) =>
                          updateActiveQuestion({ sampleTestsText: event.target.value })
                        }
                        disabled={exam.status === 'running'}
                      />
                    </label>
                    <label>
                      隐藏用例
                      <textarea
                        rows={10}
                        className="mono-input"
                        value={activeQuestionDraft.hiddenTestsText}
                        onChange={(event) =>
                          updateActiveQuestion({ hiddenTestsText: event.target.value })
                        }
                        disabled={exam.status === 'running'}
                      />
                    </label>
                  </div>
                </div>
              )}

              {settingsError && <div className="inline-error">{settingsError}</div>}
              {exam.status === 'running' && (
                <div className="section-note">考试进行中，字段已锁定。结束或重置后可修改。</div>
              )}
            </div>

            <div className="modal-foot">
              <button type="button" className="button ghost" onClick={() => setSettingsOpen(false)}>
                取消
              </button>
              <button
                type="button"
                className="button primary"
                onClick={() => void saveSettings()}
                disabled={busy !== null || exam.status === 'running'}
              >
                {busy === 'settings' ? '保存中…' : '保存设置'}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}