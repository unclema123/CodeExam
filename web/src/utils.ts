import { useEffect, useState } from 'react';
import type { ExamStatus, LanguageInfo, StudentStatus } from './types';

export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}

export function useRemaining(endsAt: number | null, serverTime?: number): number | null {
  const now = useNow(1000);
  if (!endsAt) return null;
  const offset = serverTime ? serverTime - Date.now() : 0;
  return Math.max(0, endsAt - (now + offset));
}

export function formatClock(milliseconds: number | null): string {
  if (milliseconds === null || !Number.isFinite(milliseconds)) return '--:--';
  const total = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, '0')).join(':');
}

export function formatTime(timestamp: number | null): string {
  if (!timestamp) return '—';
  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(timestamp));
}

export function formatDateTime(timestamp: number | null): string {
  if (!timestamp) return '—';
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(timestamp));
}

export function relativeTime(timestamp: number | null, now = Date.now()): string {
  if (!timestamp) return '—';
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000));
  if (seconds < 5) return '刚刚';
  if (seconds < 60) return `${seconds} 秒前`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} 分钟前`;
  return `${Math.floor(minutes / 60)} 小时前`;
}

export const examStatusText: Record<ExamStatus, string> = {
  waiting: '待开始',
  running: '进行中',
  ended: '已结束',
};

export const studentStatusText: Record<StudentStatus, string> = {
  joined: '已进入',
  coding: '答题中',
  partial: '部分交卷',
  submitted: '已交卷',
  forced: '强制交卷',
  absent: '未交卷',
  removed: '已剔除',
};

export function languageLabel(id: string, languages: LanguageInfo[]): string {
  return languages.find((language) => language.id === id)?.label ?? id;
}

export const eventText: Record<string, string> = {
  join: '进入考场',
  run: '运行代码',
  submit: '交卷',
  force_submit: '强制交卷',
  removed: '剔除考生',
  tab_hidden: '切换标签页',
  window_blur: '窗口失焦',
  paste: '粘贴内容',
  copy: '复制内容',
  fullscreen_exit: '退出全屏',
  fullscreen_enter: '进入全屏',
  network_offline: '网络断开',
  network_online: '网络恢复',
  start_exam: '开始考试',
  end_exam: '结束考试',
  reset_exam: '重置考试',
};

export function eventTone(type: string): string {
  if (type === 'removed') return 'danger';
  if (['tab_hidden', 'window_blur', 'fullscreen_exit', 'paste', 'copy'].includes(type)) return 'warn';
  if (['submit', 'force_submit', 'start_exam', 'end_exam'].includes(type)) return 'good';
  if (type === 'join') return 'info';
  return 'neutral';
}

export function classNames(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(' ');
}

export function splitLines(value: string): string[] {
  return value.replace(/\r\n/g, '\n').split('\n');
}

export function truncate(value: string, length = 80): string {
  return value.length > length ? `${value.slice(0, length)}…` : value;
}