import WeeklyAdminPanel from '../components/WeeklyAdminPanel';

interface WeeklyAdminPageProps {
  onExit: () => void;
}

function readProctorToken(): string | null {
  try {
    const raw = window.localStorage.getItem('code-exam.proctor');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { token?: string };
    return parsed?.token ?? null;
  } catch {
    return null;
  }
}

export default function WeeklyAdminPage({ onExit }: WeeklyAdminPageProps) {
  const token = readProctorToken();

  return (
    <div className="weekly-page">
      <header className="exam-topbar">
        <div className="exam-brand">
          <span className="brand-mark small">CE</span>
          <span>
            <strong>周记总览</strong>
            <small>管理员 · 只读</small>
          </span>
        </div>
        <div className="exam-meta">
          <button type="button" className="text-button" onClick={onExit}>
            返回监考台
          </button>
        </div>
      </header>

      <main className="weekly-admin-main">
        <WeeklyAdminPanel
          token={token}
          onNeedLogin={() => {
            window.location.href = '/proctor';
          }}
        />
      </main>
    </div>
  );
}
