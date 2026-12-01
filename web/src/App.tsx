import { useEffect, useState } from 'react';
import Landing from './pages/Landing';
import StudentPage, { type StudentSession } from './pages/StudentPage';
import ProctorPage from './pages/ProctorPage';
import type { JoinResponse, ProctorLoginResponse } from './types';

type Route = 'home' | 'student' | 'proctor';

function readRoute(): Route {
  const hash = window.location.hash.replace(/^#\/?/, '');
  if (hash === 'student' || hash === 'proctor') return hash;
  return 'home';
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
    const onHashChange = () => setRoute(readRoute());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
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
    window.location.hash = next === 'home' ? '/' : `/${next}`;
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

  if (route === 'student' && studentSession) {
    return (
      <StudentPage
        key={studentSession.studentId}
        session={studentSession}
        onExit={exitStudent}
      />
    );
  }

  if (route === 'proctor' && proctorToken) {
    return <ProctorPage key={proctorToken} token={proctorToken} onExit={exitProctor} />;
  }

  return (
    <Landing
      onStudentJoined={handleStudentJoined}
      onProctorLoggedIn={handleProctorLoggedIn}
    />
  );
}