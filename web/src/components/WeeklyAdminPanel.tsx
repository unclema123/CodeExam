import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../api';
import type { WeeklyAdminView } from '../types';

interface WeeklyAdminPanelProps {
  token: string | null;
  onNeedLogin?: () => void;
}

function formatTime(value: number) {
  return new Date(value).toLocaleString('zh-CN', { hour12: false });
}

export default function WeeklyAdminPanel({ token, onNeedLogin }: WeeklyAdminPanelProps) {
  const [view, setView] = useState<WeeklyAdminView | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(Boolean(token));

  useEffect(() => {
    if (!token) return;
    let alive = true;
    setLoading(true);
    api
      .proctorWeekly(token)
      .then((data) => {
        if (!alive) return;
        setView(data);
        setSelectedId((current) => current || data.accounts[0]?.id || '');
      })
      .catch((caught) => {
        if (!alive) return;
        setError(
          caught instanceof ApiError && caught.status === 401
            ? '监考登录已失效，请回监考台重新登录。'
            : caught instanceof Error
              ? caught.message
              : '读取失败',
        );
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [token]);

  const selected = useMemo(
    () => view?.accounts.find((item) => item.id === selectedId) ?? null,
    [view, selectedId],
  );

  if (!token) {
    return (
      <section className="panel weekly-empty-admin">
        <strong>需要监考口令</strong>
        <p>周记总览属于管理员端，请先登录监考台。</p>
        {onNeedLogin && (
          <div className="weekly-actions">
            <button type="button" className="button primary" onClick={onNeedLogin}>
              去登录
            </button>
          </div>
        )}
      </section>
    );
  }

  const totalWeeks = view?.accounts.reduce((sum, item) => sum + item.weeks.length, 0) ?? 0;

  return (
    <div className="weekly-admin-wrap">
      <div className="weekly-admin-summary">
        <div className="eyebrow">WEEKLY LOGS</div>
        <h2>周记总览</h2>
        <p>
          {view ? `${view.accounts.length} 个账号 · ${totalWeeks} 条记录` : '读取中…'}
          {' · '}
          只读，当前周 {view?.currentWeek.replace('-W', ' 第 ')} 周
        </p>
      </div>

      {error && <div className="banner error">{error}</div>}
      {loading && !view && <p className="muted">读取中…</p>}

      {view && (
        <div className="weekly-admin-grid">
          <aside className="weekly-admin-list panel">
            <div className="section-label">账号（{view.accounts.length}）</div>
            {view.accounts.length === 0 && (
              <div className="empty-block small">
                <strong>还没有人注册</strong>
                <span>学生从学生端注册后，这里就会出现。</span>
              </div>
            )}
            {view.accounts.map((account) => (
              <button
                key={account.id}
                type="button"
                className={account.id === selectedId ? 'weekly-account selected' : 'weekly-account'}
                onClick={() => setSelectedId(account.id)}
              >
                <span className="weekly-account-name">{account.displayName}</span>
                <span className="weekly-account-meta">
                  @{account.username} · {account.weeks.length} 条
                </span>
              </button>
            ))}
          </aside>

          <section className="weekly-admin-detail panel">
            {!selected && <p className="muted">选择左侧账号查看周记。</p>}
            {selected && (
              <>
                <div className="weekly-admin-head">
                  <div>
                    <div className="section-label">{selected.displayName}</div>
                    <p className="muted">
                      @{selected.username} · 注册于 {formatTime(selected.createdAt)}
                    </p>
                  </div>
                  <span className="weekly-count">{selected.weeks.length} 条</span>
                </div>

                {selected.weeks.length === 0 ? (
                  <div className="empty-block small">
                    <strong>这个账号还没有周记</strong>
                    <span>学生写完后会出现在这里。</span>
                  </div>
                ) : (
                  selected.weeks.map((entry) => (
                    <article key={entry.id} className="week-card">
                      <header className="week-card-head">
                        <strong>{entry.label}</strong>
                        <span>更新 {formatTime(entry.updatedAt)}</span>
                      </header>
                      <p className="week-card-body">{entry.content}</p>
                    </article>
                  ))
                )}
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
