import { useEffect, useState } from 'react';
import Landing from './pages/Landing';
import ProctorEntry from './pages/ProctorEntry';
import StudentEntry from './pages/StudentEntry';
import StudentPage, { type StudentSession } from './pages/StudentPage';
import ProctorPage from './pages/ProctorPage';
import AccountPage from './pages/AccountPage';
import WeeklyPage from './pages/WeeklyPage';
import WeeklyAdminPage from './pages/WeeklyAdminPage';
import type { AccountSession, JoinResponse, ProctorLoginResponse } from './types';

type Route = 'home' | 'student' | 'proctor' | 'account' | 'weekly' | 'weekly-admin';

const ROUTE_PATHS: Record<Route, string> = {
  home: '/',
  student: '/student',
  proctor: '/proctor',
  account: '/account',
  weekly: '/weekly',
  'weekly-admin': '/weekly-admin',
};

function readRoute(): Route {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/student' || path === '/student.html') return 'student';
  if (path === '/proctor' || path === '/proctor.html') return 'proctor';
  if (path === '/account' || path === '/login') return 'account';
  if (path === '/weekly' || path === '/me') return 'weekly';
  if (path === '/weekly-admin' || path === '/admin/weekly') return 'weekly-admin';

  // 兼容旧版 hash 链接：/#/student、/#/proctor
  const hash = window.location.hash.replace(/^#\/?/, '');
  if (hash === 'student' || hash === 'proctor') return hash;
  if (hash === 'account') return 'account';
  if (hash === 'weekly') return 'weekly';
  if (hash === 'weekly-admin') return 'weekly-admin';
  return 'home';
}

function routePath(route: Route) {
  return ROUTE_PATHS[route];
}

function readJson<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown) {
  window.localStorage.setItem(key, JSON.stringify(value));
}

export default function App() {
  const [route, setRoute] = useState<Route>(readRoute);
  const [studentSession, setStudentSession] = useState<StudentSession | null>(() =>
    readJson<StudentSession>('code-exam.student'),
  );
  const [proctorToken, setProctorToken] = useState<string | null>(() => {
    const stored = readJson<{ token: string }>('code-exam.proctor');
    return stored?.token ?? null;
  });
  const [accountSession, setAccountSession] = useState<AccountSession | null>(() =>
    readJson<AccountSession>('code-exam.account'),
  );

  useEffect(() => {
    const onPopState = () => setRoute(readRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    document.title =
      route === 'student'
        ? '考场 · CodeExam'
        : route === 'proctor'
          ? '监考台 · CodeExam'
          : route === 'account'
            ? '登录 · 每周记录 · CodeExam'
            : route === 'weekly'
              ? '每周记录 · CodeExam'
              : route === 'weekly-admin'
                ? '周记总览 · 监考台 · CodeExam'
                : 'CodeExam · 程序机试';
  }, [route]);

  const navigate = (next: Route) => {
    const path = routePath(next);
    if (window.location.pathname !== path || window.location.hash) {
      window.history.pushState(null, '', path);
    }
    setRoute(next);
  };

  const handleStudentJoined = (data: JoinResponse) => {
    const session = { studentId: data.studentId, token: data.token };
    setStudentSession(session);
    writeJson('code-exam.student', session);
    navigate('student');
  };

  const handleProctorLoggedIn = (data: ProctorLoginResponse) => {
    setProctorToken(data.token);
    writeJson('code-exam.proctor', { token: data.token });
    navigate('proctor');
  };

  const handleAccountAuthed = (session: AccountSession) => {
    setAccountSession(session);
    writeJson('code-exam.account', session);
    navigate('weekly');
  };

  const exitStudent = () => {
    setStudentSession(null);
    window.localStorage.removeItem('code-exam.student');
    navigate('home');
  };

  const exitProctor = () => {
    setProctorToken(null);
    window.localStorage.removeItem('code-exam.proctor');
    navigate('home');
  };

  const exitAccount = () => {
    setAccountSession(null);
    window.localStorage.removeItem('code-exam.account');
    navigate('account');
  };

  if (route === 'student') {
    return studentSession ? (
      <StudentPage
        key={studentSession.studentId}
        session={studentSession}
        onExit={exitStudent}
      />
    ) : (
      <StudentEntry
        onJoined={handleStudentJoined}
        accountSession={accountSession}
        onOpenWeekly={() => navigate('weekly')}
        onNeedAccount={() => navigate('account')}
      />
    );
  }

  if (route === 'proctor') {
    return proctorToken ? (
      <ProctorPage key={proctorToken} token={proctorToken} onExit={exitProctor} />
    ) : (
      <ProctorEntry onLoggedIn={handleProctorLoggedIn} />
    );
  }

  if (route === 'account') {
    return <AccountPage onAuthed={handleAccountAuthed} onBack={() => navigate('home')} />;
  }

  if (route === 'weekly') {
    return accountSession ? (
      <WeeklyPage key={accountSession.accountId} session={accountSession} onExit={exitAccount} />
    ) : (
      <AccountPage onAuthed={handleAccountAuthed} onBack={() => navigate('home')} />
    );
  }

  if (route === 'weekly-admin') {
    return <WeeklyAdminPage onExit={() => navigate('proctor')} />;
  }

  return <Landing />;
}
