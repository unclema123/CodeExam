import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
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
const RUN_PANEL_KEY = 'codeexam-run-panel';
const READING_SCALE_KEY = 'codeexam-reading-scale';
const READING_SCALE_MIN = 0.85;
const READING_SCALE_MAX = 1.5;
const READING_SCALE_DEFAULT = 1;

function loadReadingScale() {
  try {
    const raw = window.localStorage.getItem(READING_SCALE_KEY);
    if (raw !== null && raw.trim() !== '') {
      const value = Number(raw);
      if (Number.isFinite(value)) {
        return Math.min(READING_SCALE_MAX, Math.max(READING_SCALE_MIN, value));
      }
    }
  } catch {
    // storage can be disabled; use the default
  }
  return READING_SCALE_DEFAULT;
}

export default function StudentPage({ session, onExit }: StudentPageProps) {
  const [view, setView] = useState<StudentView | null>(null);
  const [questionId, setQuestionId] = useState('');
  const [languageId, setLanguageId] = useState('');
  const [code, setCode] = useState('');
  const [blankAnswers, setBlankAnswers] = useState<string[]>([]);
  const blankAnswersRef = useRef<string[]>([]);
  const [runResults, setRunResults] = useState<Record<string, RunResult>>({});
  const [outputTab, setOutputTab] = useState<'run' | 'submit'>('run');
  const [showOutput, setShowOutput] = useState(() => {
    try {
      // 默认收起运行区，把竖直空间尽量留给代码；运行/提交时会自动展开
      return window.localStorage.getItem(RUN_PANEL_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [busy, setBusy] = useState<Busy>(null);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [fullscreen, setFullscreen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [questionMenuOpen, setQuestionMenuOpen] = useState(false);
  const [readingScale, setReadingScale] = useState(loadReadingScale);
  const [fontMenuOpen, setFontMenuOpen] = useState(false);

  const initialized = useRef(false);
  const removedRef = useRef(false);
  const viewRef = useRef<StudentView | null>(null);
  const questionRef = useRef('');
  const codeRef = useRef('');
  const languageRef = useRef('');
  const codesRef = useRef<Record<string, Record<string, string>>>({});
  const codeTouched = useRef(false);
  const skipNextSave = useRef(true);
  const busyRef = useRef<Busy>(null);
  const timeNotified = useRef(false);
  const eventThrottle = useRef<Record<string, number>>({});
  const selfCopyRef = useRef('');
  const editorRef = useRef<MonacoEditor.IStandaloneCodeEditor | null>(null);
  const questionMenuRef = useRef<HTMLDivElement | null>(null);
  const fontMenuRef = useRef<HTMLDivElement | null>(null);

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

  const codesFor = useCallback((source: StudentView, targetQuestionId: string) => {
    const result: Record<string, Record<string, string>> = {};
    for (const [id, byLanguage] of Object.entries(source.student.codes ?? {})) {
      result[id] = { ...byLanguage };
    }
    if (!result[targetQuestionId]) result[targetQuestionId] = {};
    return result;
  }, []);

  const blankFor = (source: StudentView, targetQuestionId: string): string[] => {
    const raw = source.student.codes?.[targetQuestionId]?.blank;
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map((item: unknown) => String(item ?? '')) : [];
    } catch {
      return [];
    }
  };

  const applyView = useCallback(
    (next: StudentView, force = false) => {
      setView(next);
      viewRef.current = next;
      const questions = next.exam.questions ?? [];
      const requested = questionRef.current;
      const activeQuestion =
        questions.find((question) => question.id === requested) ?? questions[0] ?? null;
      const nextQuestionId = activeQuestion?.id ?? '';
      questionRef.current = nextQuestionId;
      setQuestionId(nextQuestionId);

      const available = next.languages.filter((language) => language.available);
      const final =
        next.exam.status === 'ended' ||
        ['submitted', 'forced', 'absent'].includes(next.student.status);

      if (force || !initialized.current) {
        initialized.current = true;
        const preferred = available.some((language) => language.id === next.student.language)
          ? next.student.language
          : available[0]?.id ?? '';
        const initialCode =
          next.student.codes?.[nextQuestionId]?.[preferred] ??
          next.starterCode[preferred] ??
          '';
        languageRef.current = preferred;
        codeRef.current = initialCode;
        codesRef.current = codesFor(next, nextQuestionId);
        codeTouched.current = false;
        skipNextSave.current = true;
        setLanguageId(preferred);
        setCode(initialCode);
        const initialBlanks = blankFor(next, nextQuestionId);
        blankAnswersRef.current = initialBlanks;
        setBlankAnswers(initialBlanks);
        setOutputTab(next.student.results?.[nextQuestionId] ? 'submit' : 'run');
        return;
      }

      if (final) {
        const finalLanguage = available.some((language) => language.id === languageRef.current)
          ? languageRef.current
          : available[0]?.id ?? '';
        const finalCode =
          next.student.codes?.[nextQuestionId]?.[finalLanguage] ??
          next.starterCode[finalLanguage] ??
          codeRef.current;
        languageRef.current = finalLanguage;
        codeRef.current = finalCode;
        codesRef.current = codesFor(next, nextQuestionId);
        codeTouched.current = false;
        skipNextSave.current = true;
        setLanguageId(finalLanguage);
        setCode(finalCode);
        if (next.student.results?.[nextQuestionId]) setOutputTab('submit');
        return;
      }

      const merged = codesFor(next, nextQuestionId);
      if (codeTouched.current && questionRef.current && languageRef.current) {
        merged[questionRef.current] ??= {};
        merged[questionRef.current][languageRef.current] = codeRef.current;
      }
      codesRef.current = merged;

      if (!available.some((language) => language.id === languageRef.current)) {
        const preferred = available[0]?.id ?? '';
        const nextCode =
          merged[nextQuestionId]?.[preferred] ?? next.starterCode[preferred] ?? '';
        languageRef.current = preferred;
        codeRef.current = nextCode;
        skipNextSave.current = true;
        setLanguageId(preferred);
        setCode(nextCode);
      }
    },
    [codesFor],
  );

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
    const onRemoved = () => {
      if (removedRef.current) return;
      removedRef.current = true;
      window.alert('你已被监考老师从本场考试中剔除，无法继续本场考试。');
      onExit();
    };
    source.addEventListener('state', onState);
    source.addEventListener('removed', onRemoved);
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false);
    return () => {
      source.removeEventListener('state', onState);
      source.removeEventListener('removed', onRemoved);
      source.close();
    };
  }, [applyView, onExit, session.studentId, session.token]);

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
        .catch((caught) => {
          if (caught instanceof ApiError && caught.status === 401) onExit();
        });
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [applyView, onExit, session.studentId, session.token]);

  useEffect(() => {
    try {
      window.localStorage.setItem(RUN_PANEL_KEY, showOutput ? '1' : '0');
    } catch {
      // storage can be disabled; the toggle still works for this page
    }
  }, [showOutput]);

  const activeQuestion = view?.exam.questions.find((question) => question.id === questionId) ?? null;
  const activeIndex = activeQuestion ? view?.exam.questions.indexOf(activeQuestion) ?? 0 : 0;
  const questionSubmitted = Boolean(
    activeQuestion && view?.student.submittedQuestionIds?.includes(activeQuestion.id),
  );
  const isBlank = activeQuestion?.type === 'blank';
  const isFinal = Boolean(
    view &&
      (['submitted', 'forced', 'absent'].includes(view.student.status) ||
        view.exam.status === 'ended'),
  );

  useEffect(() => {
    if (!view || !questionId || !languageId || !initialized.current) return;
    if (isFinal) return;
    if (skipNextSave.current) {
      skipNextSave.current = false;
      return;
    }
    setSaveState('saving');
    const timer = window.setTimeout(() => {
      void api
        .saveCode(
          session.studentId,
          session.token,
          questionRef.current,
          languageRef.current,
          codeRef.current,
        )
        .then(() => setSaveState('saved'))
        .catch((caught) => {
          setSaveState('error');
          if (caught instanceof ApiError && caught.status === 401) onExit();
        });
    }, 850);
    return () => window.clearTimeout(timer);
  }, [code, questionId, languageId, isFinal, questionSubmitted, onExit, session.studentId, session.token, view]);

  useEffect(() => {
    const saveNow = () => {
      if (!initialized.current || isFinal) return;
      const payload = JSON.stringify({
        studentId: session.studentId,
        token: session.token,
        questionId: questionRef.current,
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
  }, [isFinal, questionSubmitted, session.studentId, session.token]);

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
    const insideEditor = (node: EventTarget | null) => {
      const element = node instanceof Node ? node : null;
      if (!element) return false;
      const host = element.nodeType === Node.ELEMENT_NODE ? (element as Element) : element.parentElement;
      return Boolean(host?.closest?.('.editor-wrap'));
    };

    const onPaste = (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData('text') ?? '';
      const pasted = text.trim();
      // 空粘贴不算；从自己代码里复制再粘回来（内容已经在编辑器里）也不算违规
      if (!pasted) return;
      if (selfCopyRef.current && text === selfCopyRef.current) {
        selfCopyRef.current = '';
        showNotice('从自己的代码粘贴，不计违规');
        return;
      }
      if (codeRef.current.includes(pasted)) {
        showNotice('从自己的代码粘贴，不计违规');
        return;
      }
      report('paste', '在考试页面内粘贴内容');
      showNotice('已记录：粘贴内容');
    };
    const onCopy = (event: ClipboardEvent) => {
      const selection = window.getSelection()?.toString() ?? '';
      const fromEditor = insideEditor(event.target) || insideEditor(document.activeElement);
      if (selection.trim()) selfCopyRef.current = selection;
      // 复制自己写的代码不是违规，只有从页面其他部分复制才记录
      if (fromEditor) return;
      report('copy', '在考试页面内复制内容');
    };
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
  const canWork = Boolean(
    view &&
      activeQuestion &&
      view.exam.status === 'running' &&
      !isFinal &&
      remaining !== 0,
  );
  const availableLanguages = view?.languages.filter((language) => language.available) ?? [];
  const monacoLanguage =
    view?.languages.find((language) => language.id === languageId)?.monaco ?? 'plaintext';
  const activeResult =
    outputTab === 'submit'
      ? view?.student.results?.[questionId] ?? null
      : runResults[questionId] ?? null;

  useEffect(() => {
    if (!view || view.exam.status !== 'running' || remaining === null || remaining > 0) return;
    if (timeNotified.current) return;
    timeNotified.current = true;
    showNotice('考试时间到，未提交的题目不能再作答');
  }, [remaining, showNotice, view]);

  useEffect(() => {
    if (!questionMenuOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!questionMenuRef.current?.contains(event.target as Node)) setQuestionMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setQuestionMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [questionMenuOpen]);

  useEffect(() => {
    try {
      window.localStorage.setItem(READING_SCALE_KEY, String(readingScale));
    } catch {
      // storage can be disabled; the current session still uses the selected size
    }
  }, [readingScale]);

  useEffect(() => {
    if (!fontMenuOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!fontMenuRef.current?.contains(event.target as Node)) setFontMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFontMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [fontMenuOpen]);

  const applyReadingScale = (value: number) => {
    const next = Math.min(READING_SCALE_MAX, Math.max(READING_SCALE_MIN, value));
    setReadingScale(Math.round(next * 100) / 100);
  };

  const handleQuestionChange = (nextQuestionId: string) => {
    setQuestionMenuOpen(false);
    const current = viewRef.current;
    if (!current || busyRef.current || nextQuestionId === questionRef.current) return;
    const nextQuestion = current.exam.questions.find((question) => question.id === nextQuestionId);
    if (!nextQuestion) return;

    const previousQuestionId = questionRef.current;
    const previousLanguage = languageRef.current;
    const previousCode = codeRef.current;
    if (previousQuestionId && previousLanguage) {
      codesRef.current[previousQuestionId] ??= {};
      codesRef.current[previousQuestionId][previousLanguage] = previousCode;
      if (!isFinal) {
        void api
          .saveCode(
            session.studentId,
            session.token,
            previousQuestionId,
            previousLanguage,
            previousCode,
          )
          .catch(() => {});
      }
    }

    const nextLanguage = availableLanguages.some((language) => language.id === languageRef.current)
      ? languageRef.current
      : availableLanguages[0]?.id ?? '';
    const nextCode =
      codesRef.current[nextQuestionId]?.[nextLanguage] ??
      current.student.codes?.[nextQuestionId]?.[nextLanguage] ??
      current.starterCode[nextLanguage] ??
      '';
    questionRef.current = nextQuestionId;
    languageRef.current = nextLanguage;
    codeRef.current = nextCode;
    codeTouched.current = false;
    skipNextSave.current = true;
    setQuestionId(nextQuestionId);
    setLanguageId(nextLanguage);
    setCode(nextCode);
    const nextBlanks = blankFor(current, nextQuestionId);
    blankAnswersRef.current = nextBlanks;
    setBlankAnswers(nextBlanks);
    setOutputTab(current.student.results?.[nextQuestionId] ? 'submit' : 'run');
  };

  const handleRun = useCallback(async () => {
    if (!viewRef.current || busyRef.current || !canWork) return;
    busyRef.current = 'run';
    setBusy('run');
    setError('');
    try {
      const response = await api.run(
        session.studentId,
        session.token,
        questionRef.current,
        languageRef.current,
        codeRef.current,
      );
      setRunResults((previous) => ({ ...previous, [questionRef.current]: response.result }));
      setOutputTab('run');
      setShowOutput(true);
    } catch (caught) {
      handleError(caught);
    } finally {
      busyRef.current = null;
      setBusy(null);
    }
  }, [canWork, handleError, session.studentId, session.token]);

  const handleSubmit = useCallback(async () => {
    const current = viewRef.current;
    if (!current || busyRef.current || !canWork) return;
    const currentQuestionId = questionRef.current;
    const currentQuestion = current.exam.questions.find((question) => question.id === currentQuestionId);
    const blank = currentQuestion?.type === 'blank';
    const attempt = current.student.results?.[currentQuestionId]?.attempts ?? 0;
    const confirmed = window.confirm(
      blank
        ? `提交「${currentQuestion?.title ?? '本题'}」的填空答案？可以多次提交，成绩取最高一次。`
        : `提交「${currentQuestion?.title ?? '本题'}」？可以多次提交，成绩取最高一次。` +
            (attempt ? `（已提交 ${attempt} 次）` : ''),
    );
    if (!confirmed) return;
    busyRef.current = 'submit';
    setBusy('submit');
    setError('');
    try {
      const response = blank
        ? await api.submitAnswers(
            session.studentId,
            session.token,
            currentQuestionId,
            blankAnswersRef.current,
          )
        : await api.submit(
            session.studentId,
            session.token,
            currentQuestionId,
            languageRef.current,
            codeRef.current,
          );
      applyView(response.state);
      setRunResults((previous) => ({ ...previous, [currentQuestionId]: response.result }));
      setOutputTab('submit');
      setShowOutput(true);
      const answered = response.state.student.answeredCount;
      const total = response.state.student.questionCount;
      showNotice(
        answered >= total
          ? `全部题目已提交，总分 ${response.state.student.score ?? 0}；仍可返回修改并重新提交`
          : `第 ${current.exam.questions.findIndex((question) => question.id === currentQuestionId) + 1} 题已提交（可重新提交），可继续作答其他题目`,
      );
    } catch (caught) {
      handleError(caught);
    } finally {
      busyRef.current = null;
      setBusy(null);
    }
  }, [applyView, handleError, canWork, session.studentId, session.token, showNotice]);

  const handleLanguageChange = (nextLanguage: string) => {
    if (!view || nextLanguage === languageRef.current || isFinal || questionSubmitted) return;
    const previousLanguage = languageRef.current;
    const previousCode = codeRef.current;
    codesRef.current[questionRef.current] ??= {};
    codesRef.current[questionRef.current][previousLanguage] = previousCode;
    const nextCode =
      codesRef.current[questionRef.current]?.[nextLanguage] ??
      view.starterCode[nextLanguage] ??
      '';
    languageRef.current = nextLanguage;
    codeRef.current = nextCode;
    codeTouched.current = true;
    skipNextSave.current = false;
    setLanguageId(nextLanguage);
    setCode(nextCode);
    void api
      .saveCode(
        session.studentId,
        session.token,
        questionRef.current,
        previousLanguage,
        previousCode,
      )
      .catch(() => {});
  };

  const handleReset = () => {
    if (!view || isFinal) return;
    const confirmed = window.confirm('恢复当前语言模板？你写的代码会被覆盖。');
    if (!confirmed) return;
    const starter = view.starterCode[languageRef.current] ?? '';
    codeRef.current = starter;
    codesRef.current[questionRef.current] ??= {};
    codesRef.current[questionRef.current][languageRef.current] = starter;
    codeTouched.current = true;
    skipNextSave.current = false;
    setCode(starter);
    setRunResults((previous) => {
      const next = { ...previous };
      delete next[questionRef.current];
      return next;
    });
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
    if (!isFinal && !window.confirm('退出后本场考试仍可重新进入，但未提交的题目不会自动提交。确定退出？')) {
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

  if (!activeQuestion) {
    return (
      <div className="full-screen-state">
        <div className="state-mark">!</div>
        <strong>本场考试还没有题目</strong>
        <span>请联系监考老师添加题目后再进入。</span>
        <button type="button" className="button primary" onClick={onExit}>
          返回首页
        </button>
      </div>
    );
  }

  const timerTone = remaining !== null && remaining <= 5 * 60_000 ? 'urgent' : '';
  const answered = view.student.answeredCount ?? 0;
  const totalQuestions = view.student.questionCount ?? view.exam.questions.length;
  const allSubmitted = view.student.status === 'submitted' || view.student.status === 'forced';
  const readingPercent = Math.round(readingScale * 100);
  const readingStyle = {
    '--reading-title': `${(26 * readingScale).toFixed(2)}px`,
    '--reading-statement': `${(16 * readingScale).toFixed(2)}px`,
    '--reading-spec': `${(14 * readingScale).toFixed(2)}px`,
    '--reading-label': `${(11 * readingScale).toFixed(2)}px`,
    '--reading-meta': `${(12 * readingScale).toFixed(2)}px`,
  } as CSSProperties;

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
          <div className="question-picker-wrap" ref={questionMenuRef}>
            <button
              type="button"
              className={classNames('question-picker', questionMenuOpen && 'open')}
              onClick={() => setQuestionMenuOpen((open) => !open)}
              aria-haspopup="menu"
              aria-expanded={questionMenuOpen}
              aria-label={`当前第 ${activeIndex + 1} 题，共 ${totalQuestions} 题；单击选择题号`}
              title="选择题号"
            >
              <span className="question-picker-label">题号</span>
              <strong>{activeIndex + 1}</strong>
              <span className="question-picker-total">/ {totalQuestions}</span>
              <span className="question-picker-caret" aria-hidden="true">
                ▾
              </span>
            </button>
            {questionMenuOpen && (
              <div className="question-menu" role="menu" aria-label="选择题目">
                <div className="question-menu-head">
                  <strong>全部题目</strong>
                  <span>
                    {answered}/{totalQuestions} 已提交
                  </span>
                </div>
                <div className="question-menu-grid">
                  {view.exam.questions.map((question, index) => {
                    const done = view.student.submittedQuestionIds?.includes(question.id);
                    return (
                      <button
                        type="button"
                        key={question.id}
                        role="menuitem"
                        className={classNames(
                          'question-menu-item',
                          question.id === activeQuestion.id && 'active',
                          done && 'done',
                        )}
                        onClick={() => handleQuestionChange(question.id)}
                        disabled={busy !== null}
                        title={`第 ${index + 1} 题：${question.title}${done ? '（已提交）' : ''}`}
                        aria-current={question.id === activeQuestion.id ? 'true' : undefined}
                      >
                        <span>{index + 1}</span>
                        {done && <small>✓</small>}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
          <button type="button" className="text-button" onClick={exit}>
            退出
          </button>
        </div>
      </header>

      {view.exam.status === 'waiting' && (
        <div className="banner info">
          <strong>等待监考开始。</strong>
          你可以先阅读题目、切换题目、编写代码和切换语言；开考后才能运行样例与提交。
        </div>
      )}
      {view.exam.status === 'ended' && (
        <div className="banner warn">
          <strong>本场考试已结束。</strong>
          代码已锁定，不能再运行或提交；未提交的题目按 0 分计。
        </div>
      )}
      {allSubmitted && (
        <div className="banner good">
          <strong>{view.student.status === 'forced' ? '监考已强制交卷。' : '全部题目已提交。'}</strong>
          总分 <b>{view.student.score ?? 0}</b> 分 · 已提交 {answered}/{totalQuestions} 题
          {view.student.submittedAt
            ? ` · ${new Date(view.student.submittedAt).toLocaleTimeString('zh-CN', { hour12: false })}`
            : ''}
          。代码已锁定。
        </div>
      )}
      {view.student.status === 'partial' && view.exam.status === 'running' && (
        <div className="banner info">
          <strong>已提交 {answered}/{totalQuestions} 题。</strong>
          当前总分 <b>{view.student.score ?? 0}</b>；可以切换到其他题目继续作答。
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
        <section className="problem-panel" style={readingStyle}>
          <div className="panel-heading">
            <div className="panel-title">
              <span className="panel-kicker">
                PROBLEM {activeIndex + 1} / {view.exam.questions.length}
              </span>
              <h1>{activeQuestion.title}</h1>
            </div>
            <div className="problem-head-actions">
              <div className="font-size-wrap" ref={fontMenuRef}>
                <button
                  type="button"
                  className={classNames('font-size-trigger', fontMenuOpen && 'open')}
                  onClick={() => setFontMenuOpen((open) => !open)}
                  aria-haspopup="dialog"
                  aria-expanded={fontMenuOpen}
                  aria-label={`题目字号 ${readingPercent}%；点击调整`}
                  title="调整题目字号"
                >
                  <span>字号</span>
                  <strong>{readingPercent}%</strong>
                  <span className="font-size-caret" aria-hidden="true">
                    ▾
                  </span>
                </button>
                {fontMenuOpen && (
                  <div className="font-menu" role="dialog" aria-label="题目字号设置">
                    <div className="font-menu-head">
                      <div>
                        <strong>题目字号</strong>
                        <span>只影响题目阅读区</span>
                      </div>
                      <b>{readingPercent}%</b>
                    </div>
                    <div className="font-slider-row">
                      <span className="font-small">A</span>
                      <input
                        type="range"
                        min={READING_SCALE_MIN * 100}
                        max={READING_SCALE_MAX * 100}
                        step={1}
                        value={readingPercent}
                        onChange={(event) => applyReadingScale(Number(event.target.value) / 100)}
                        aria-label="拖动调整题目字号"
                        aria-valuetext={`${readingPercent}%`}
                      />
                      <span className="font-large">A</span>
                    </div>
                    <div className="font-preset-row">
                      {[
                        { label: '小', value: 0.9 },
                        { label: '标准', value: 1 },
                        { label: '大', value: 1.15 },
                        { label: '特大', value: 1.3 },
                      ].map((preset) => (
                        <button
                          type="button"
                          key={preset.label}
                          className={classNames(
                            'font-preset',
                            Math.abs(readingScale - preset.value) < 0.005 && 'active',
                          )}
                          onClick={() => applyReadingScale(preset.value)}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                    <div className="font-menu-foot">
                      <span>85% – 150%</span>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => applyReadingScale(READING_SCALE_DEFAULT)}
                      >
                        恢复默认
                      </button>
                    </div>
                  </div>
                )}
              </div>
              <span className="problem-score">本题 100 分</span>
            </div>
          </div>
          <div className="problem-body">
            <div className="problem-section">
              <h2 className="problem-section-title">题目描述</h2>
              <p className="problem-statement">{activeQuestion.statement}</p>
            </div>

            <div className="spec-grid">
              <div className="spec">
                <span>输入格式</span>
                <p>{activeQuestion.inputFormat}</p>
              </div>
              <div className="spec">
                <span>输出格式</span>
                <p>{activeQuestion.outputFormat}</p>
              </div>
            </div>

            {activeQuestion.constraints && (
              <div className="constraints">
                <span>数据范围</span>
                <p>{activeQuestion.constraints}</p>
              </div>
            )}

            <div className="samples">
              <div className="section-label">样例</div>
              {activeQuestion.sampleTests.length === 0 ? (
                <div className="empty-block small">本题没有公开样例。</div>
              ) : (
                activeQuestion.sampleTests.map((sample, index) => (
                  <div className="sample-card" key={`${sample.input}-${index}`}>
                    <div className="sample-head">
                      <strong>样例 {index + 1}</strong>
                      {sample.name && <span>{sample.name}</span>}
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
                ))
              )}
            </div>

            <div className="problem-foot">
              <span>考试码：{view.exam.joinCode}</span>
              <span>本场无 AI 提示 / 无 Agent 辅助</span>
            </div>
          </div>
        </section>

        <section className={classNames('workspace', !showOutput && 'output-hidden')}>
          <div className="workspace-toolbar">
            <div className="toolbar-left">
              <label className="language-select">
                <span>语言</span>
                <select
                  value={languageId}
                  onChange={(event) => handleLanguageChange(event.target.value)}
                  disabled={isFinal || isBlank}
                >
                  {availableLanguages.map((language) => (
                    <option value={language.id} key={language.id}>
                      {language.label}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="button ghost small"
                onClick={handleReset}
                disabled={isFinal || isBlank}
              >
                恢复模板
              </button>
              <button
                type="button"
                className="button ghost small"
                onClick={() => setShowOutput((value) => !value)}
              >
                {showOutput ? '隐藏运行区' : '显示运行区'}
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
                disabled={!canWork || busy !== null || isBlank}
              >
                {busy === 'run' ? <span className="button-spinner" /> : '▶'} 运行样例
              </button>
              <button
                type="button"
                className="button primary small"
                onClick={() => void handleSubmit()}
                disabled={!canWork || busy !== null}
              >
                {busy === 'submit' ? <span className="button-spinner" /> : '⇧'}{' '}
                {isBlank ? '提交答案' : questionSubmitted ? '重新提交' : '提交本题'}
              </button>
            </div>
          </div>

          {isBlank ? (
            <div className="blank-wrap">
              {(activeQuestion.blanks ?? []).map((blank, index) => (
                <label className="blank-row" key={blank.id ?? index}>
                  <span className="blank-label">{blank.label ?? `第 ${index + 1} 空`}</span>
                  <input
                    value={blankAnswers[index] ?? ''}
                    onChange={(event) => {
                      const next = [...blankAnswers];
                      next[index] = event.target.value;
                      blankAnswersRef.current = next;
                      setBlankAnswers(next);
                    }}
                    disabled={isFinal}
                    placeholder="填写这一空的答案"
                    autoComplete="off"
                  />
                </label>
              ))}
              {(activeQuestion.blanks ?? []).length === 0 && (
                <p className="muted">本题还没有设置空，请联系监考老师。</p>
              )}
              <div className="blank-foot">
                共 {activeQuestion.blanks?.length ?? 0} 空 · 可以多次提交，成绩取最高一次
              </div>
            </div>
          ) : (
          <div className="editor-wrap">
            <CodeEditor
              value={code}
              language={monacoLanguage}
              readOnly={isFinal}
              diagnostics={activeResult?.diagnostics ?? []}
              path={`student-${view.student.id}-${activeQuestion.id}`}
              onEditorReady={(editor) => {
                editorRef.current = editor;
              }}
              onChange={(next) => {
                codeRef.current = next;
                codesRef.current[questionRef.current] ??= {};
                codesRef.current[questionRef.current][languageRef.current] = next;
                codeTouched.current = true;
                setCode(next);
              }}
            />
            {(isFinal || questionSubmitted) && (
              <div className="editor-lock">
                <span>
                  {isFinal
                    ? view.exam.status === 'waiting'
                      ? '开考后可运行与提交'
                      : '考试已结束，代码已锁定'
                    : '已提交过，可以继续修改并重新提交'}
                </span>
              </div>
            )}
          </div>
          )}

          {showOutput && (
            <div className="output-panel">
              <div className="output-tabs">
                <button
                  type="button"
                  className={classNames('output-tab', outputTab === 'run' && 'active')}
                  onClick={() => setOutputTab('run')}
                >
                  运行结果
                  {runResults[questionId] && (
                    <span
                      className={classNames(
                        'tab-dot',
                        runResults[questionId].passed ? 'good' : 'bad',
                      )}
                    />
                  )}
                </button>
                <button
                  type="button"
                  className={classNames('output-tab', outputTab === 'submit' && 'active')}
                  onClick={() => setOutputTab('submit')}
                >
                  提交结果
                  {view.student.results?.[questionId] && (
                    <span
                      className={classNames(
                        'tab-score',
                        view.student.results[questionId].passed ? 'good' : 'warn',
                      )}
                    >
                      {view.student.results[questionId].score}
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
                      ? '提交本题后显示最终判题结果；隐藏用例只显示通过情况。'
                      : '点击“运行样例”检查本题代码；这里会显示编译、运行和逐用例结果。'
                  }
                />
              </div>
            </div>
          )}
        </section>
      </main>

      <footer className="exam-statusbar">
        <span>
          考生：<b>{view.student.name}</b>（{view.student.studentNo}）
        </span>
        <span>状态：{studentStatusText[view.student.status] ?? view.student.status}</span>
        <span>
          题目：{activeIndex + 1}/{view.exam.questions.length} · 已提交 {answered}/{totalQuestions}
        </span>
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