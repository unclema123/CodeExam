import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import type { AccountSession } from '../types';

interface AccountPageProps {
  onAuthed: (session: AccountSession) => void;
  onBack: () => void;
}

function initialMode(): 'login' | 'register' {
  const search = window.location.search.toLowerCase();
  const hash = window.location.hash.toLowerCase();
  return search.includes('register') || hash.includes('register') ? 'register' : 'login';
}

export default function AccountPage({ onAuthed, onBack }: AccountPageProps) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    const name = username.trim();
    if (!/^[A-Za-z0-9_]{3,20}$/.test(name)) {
      setError('用户名需为 3–20 位字母、数字或下划线');
      return;
    }
    if (password.length < 6) {
      setError('密码至少 6 位');
      return;
    }
    if (mode === 'register' && password !== confirm) {
      setError('两次输入的密码不一致');
      return;
    }
    setBusy(true);
    try {
      const data =
        mode === 'login'
          ? await api.accountLogin(name, password)
          : await api.accountRegister(name, password, displayName.trim());
      onAuthed({
        accountId: data.accountId,
        token: data.token,
        username: data.account.username,
        displayName: data.account.displayName,
      });
    } catch (caught) {
      setError(caught instanceof ApiError || caught instanceof Error ? caught.message : '操作失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="landing">
      <header className="landing-nav">
        <a
          className="brand"
          href="/"
          onClick={(event) => {
            event.preventDefault();
            onBack();
          }}
        >
          <span className="brand-mark">CE</span>
          <span>
            <strong>CodeExam</strong>
            <small>每周记录 · 个人账号</small>
          </span>
        </a>
        <nav>
          <a href="/" onClick={(event) => { event.preventDefault(); onBack(); }}>
            返回首页
          </a>
        </nav>
      </header>

      <main className="account-main">
        <section className="role-card account-card">
          <div className="role-icon">✎</div>
          <div className="role-kicker">WEEKLY LOG</div>
          <h3>{mode === 'login' ? '登录你的周记' : '注册一个账号'}</h3>
          <p>每周写一次这周干了什么。记录只有你和管理员能看到，别人看不到。</p>

          <div className="account-tabs">
            <button
              type="button"
              className={mode === 'login' ? 'tab active' : 'tab'}
              onClick={() => setMode('login')}
            >
              登录
            </button>
            <button
              type="button"
              className={mode === 'register' ? 'tab active' : 'tab'}
              onClick={() => setMode('register')}
            >
              注册
            </button>
          </div>

          <form onSubmit={submit} className="stack">
            <label>
              用户名
              <input
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="3–20 位字母、数字或下划线"
                autoComplete="username"
                required
              />
            </label>

            {mode === 'register' && (
              <label>
                显示名（可选）
                <input
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  placeholder="监考端看到的称呼，最多 12 个字符"
                  maxLength={12}
                />
              </label>
            )}

            <label>
              密码
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="至少 6 位"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                required
              />
            </label>

            {mode === 'register' && (
              <label>
                再输入一次密码
                <input
                  type="password"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  autoComplete="new-password"
                  required
                />
              </label>
            )}

            {error && <div className="inline-error">{error}</div>}

            <button className="button primary full" type="submit" disabled={busy}>
              {busy ? '请稍候…' : mode === 'login' ? '登录 →' : '注册并登录 →'}
            </button>
            <p className="form-note">
              {mode === 'login' ? '还没有账号？点上面的「注册」。' : '账号只用于周记，不影响考试登录。'}
            </p>
          </form>
        </section>
      </main>

      <footer className="landing-footer">
        <span>CodeExam · 每周记录</span>
        <span>个人记录仅本人可见 · 监考端可查</span>
      </footer>
    </div>
  );
}
