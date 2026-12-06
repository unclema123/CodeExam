import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import type { AccountPublic, AccountSession, WeekEntry } from '../types';

interface WeeklyPageProps {
  session: AccountSession;
  onExit: () => void;
}

interface WeekSlot {
  key: string;
  label: string;
}

function weekLabel(key: string) {
  const match = /^(\d{4})-W(\d{2})$/.exec(key);
  if (!match) return key;
  return `${match[1]} 年第 ${Number(match[2])} 周`;
}

function recentWeeks(currentWeek: string, count = 8): WeekSlot[] {
  const match = /^(\d{4})-W(\d{2})$/.exec(currentWeek);
  const slots: WeekSlot[] = [];
  if (!match) return [{ key: currentWeek, label: weekLabel(currentWeek) }];
  let year = Number(match[1]);
  let week = Number(match[2]);
  for (let i = 0; i < count; i += 1) {
    const key = `${year}-W${String(week).padStart(2, '0')}`;
    slots.push({ key, label: weekLabel(key) });
    week -= 1;
    if (week < 1) {
      year -= 1;
      week = 52;
    }
  }
  return slots;
}

function formatTime(value: number) {
  return new Date(value).toLocaleString('zh-CN', { hour12: false });
}

export default function WeeklyPage({ session, onExit }: WeeklyPageProps) {
  const [account, setAccount] = useState<AccountPublic | null>(null);
  const [weeks, setWeeks] = useState<WeekEntry[]>([]);
  const [currentWeek, setCurrentWeek] = useState('');
  const [weekKey, setWeekKey] = useState('');
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  const load = async () => {
    setError('');
    try {
      const data = await api.accountWeekly(session.accountId, session.token);
      setAccount(data.account);
      setWeeks(data.weeks);
      setCurrentWeek(data.currentWeek);
      const existing = data.weeks.find((item) => item.weekKey === data.currentWeek);
      setWeekKey(data.currentWeek);
      setDraft(existing?.content ?? '');
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        setError('登录已失效，请重新登录。');
        return;
      }
      setError(caught instanceof Error ? caught.message : '读取失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 2000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const pickWeek = (key: string) => {
    setWeekKey(key);
    const existing = weeks.find((item) => item.weekKey === key);
    setDraft(existing?.content ?? '');
    setError('');
  };

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const data = await api.saveWeek(session.accountId, session.token, weekKey, draft);
      setWeeks(data.weeks);
      setToast(draft.trim() ? '已保存' : '已清空本周记录');
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        setError('登录已失效，请重新登录。');
      } else {
        setError(caught instanceof Error ? caught.message : '保存失败');
      }
    } finally {
      setSaving(false);
    }
  };

  const remove = async (entry: WeekEntry) => {
    if (!window.confirm(`删除「${entry.label}」的记录？删除后无法恢复。`)) return;
    try {
      const data = await api.deleteWeek(session.accountId, session.token, entry.id);
      setWeeks(data.weeks);
      if (entry.weekKey === weekKey) setDraft('');
      setToast('已删除');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '删除失败');
    }
  };

  const slots = currentWeek ? recentWeeks(currentWeek) : [];
  const editing = weeks.find((item) => item.weekKey === weekKey);

  return (
    <div className="weekly-page">
      <header className="exam-topbar">
        <div className="exam-brand">
          <span className="brand-mark small">CE</span>
          <span>
            <strong>每周记录</strong>
            <small>{account ? account.displayName : '读取中…'}</small>
          </span>
        </div>
        <div className="exam-meta">
          <span className="connection">
            <span className="dot online" />
            仅本人可见
          </span>
          <button type="button" className="text-button" onClick={onExit}>
            退出登录
          </button>
        </div>
      </header>

      <main className="weekly-main">
        <section className="weekly-editor panel">
          <div className="weekly-editor-head">
            <div>
              <div className="section-label">本周写点</div>
              <select
                value={weekKey}
                onChange={(event) => pickWeek(event.target.value)}
                aria-label="选择周次"
              >
                {slots.map((slot) => (
                  <option key={slot.key} value={slot.key}>
                    {slot.label}
                    {weeks.some((item) => item.weekKey === slot.key) ? ' · 已记录' : ''}
                  </option>
                ))}
              </select>
            </div>
            <span className="weekly-count">{draft.length} / 8000</span>
          </div>

          <textarea
            className="weekly-textarea"
            value={draft}
            onChange={(event) => setDraft(event.target.value.slice(0, 8000))}
            placeholder={
              '这一周做了什么、卡在哪里、下周想做什么……\n例如：\n- 周一三五刷组成原理，74LS181 的进位总算弄明白了\n- 周四把 CodeExam 的语言加到 C11，测试跑通\n- 下周：把实验报告补完'
            }
          />

          <div className="weekly-actions">
            <button
              type="button"
              className="button primary"
              onClick={() => void save()}
              disabled={saving}
            >
              {saving ? '保存中…' : editing ? '保存修改' : '保存本周'}
            </button>
            {editing && (
              <button type="button" className="button danger" onClick={() => void remove(editing)}>
                删除这条
              </button>
            )}
            <span className="weekly-hint">
              只有你自己和监考端能看到；其他人登录后看不到你的任何记录。
            </span>
          </div>

          {error && <div className="inline-error">{error}</div>}
          {toast && <div className="weekly-toast">{toast}</div>}
        </section>

        <section className="weekly-history">
          <div className="section-label">历史记录（{weeks.length}）</div>
          {loading && <p className="muted">读取中…</p>}
          {!loading && weeks.length === 0 && (
            <div className="empty-block small">
              <strong>还没有记录</strong>
              <span>从本周开始写第一条吧。</span>
            </div>
          )}
          {weeks.map((entry) => (
            <article key={entry.id} className="week-card">
              <header className="week-card-head">
                <strong>{entry.label}</strong>
                <span>{formatTime(entry.updatedAt)}</span>
              </header>
              <p className="week-card-body">{entry.content}</p>
              <div className="week-card-actions">
                <button type="button" className="text-button" onClick={() => pickWeek(entry.weekKey)}>
                  编辑
                </button>
                <button type="button" className="text-button" onClick={() => void remove(entry)}>
                  删除
                </button>
              </div>
            </article>
          ))}
        </section>
      </main>
    </div>
  );
}
