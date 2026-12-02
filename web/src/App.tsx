import { useEffect, useState } from 'react';
import Landing from './pages/Landing';
import ProctorEntry from './pages/ProctorEntry';
import StudentEntry from './pages/StudentEntry';
import StudentPage, { type StudentSession } from './pages/StudentPage';
import ProctorPage from './pages/ProctorPage';
import type { JoinResponse, ProctorLoginResponse } from './types';

type Route = 'home' | 'student' | 'proctor';

function readRoute(): Route {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/student' || path === '/student.html') return 'student';
  if (path === '/proctor' || path === '/proctor.html') return 'proctor';

  // 兼容旧版 hash 链接：/#/student、/#/proctor
  const hash = window.location.hash.replace(/^#\/?/, '');
  if (hash === 'student' || hash === 'proctor') return hash;
  return 'home';
}

function routePath(route: Route) {
  return route === 'home' ? '/' : `/${route}`;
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

  if (route === 'student') {
    return studentSession ? (
      <StudentPage
        key={studentSession.studentId}
        session={studentSession}
        onExit={exitStudent}
      />
    ) : (
      <StudentEntry onJoined={handleStudentJoined} />
    );
  }

  if (route === 'proctor') {
    return proctorToken ? (
      <ProctorPage key={proctorToken} token={proctorToken} onExit={exitProctor} />
    ) : (
      <ProctorEntry onLoggedIn={handleProctorLoggedIn} />
    );
  }

  return <Landing />;
}