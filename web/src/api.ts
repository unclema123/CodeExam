import type {
  AccountAuthResponse,
  AccountWeeklyView,
  ExamPatch,
  JoinResponse,
  ProctorLoginResponse,
  ProctorView,
  PublicConfig,
  RunResult,
  StudentView,
  WeeklyAdminView,
  WeeklySaveResponse,
} from './types';

export class ApiError extends Error {
  status: number;

  constructor(message: string, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new ApiError('无法连接服务器，请检查后端是否启动');
  }
  const text = await response.text();
  let payload: unknown = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const message =
      payload && typeof payload === 'object' && 'error' in payload
        ? String((payload as { error: unknown }).error)
        : `请求失败（HTTP ${response.status}）`;
    throw new ApiError(message, response.status);
  }
  return payload as T;
}

function json(body: unknown): RequestInit {
  return { method: 'POST', body: JSON.stringify(body) };
}

export const api = {
  config: () => request<PublicConfig>('/api/config'),

  joinStudent: (name: string, studentNo: string, code: string) =>
    request<JoinResponse>('/api/student/join', json({ name, studentNo, code })),

  studentState: (studentId: string, token: string) =>
    request<StudentView>(
      `/api/student/state?studentId=${encodeURIComponent(studentId)}&token=${encodeURIComponent(token)}`,
    ),

  saveCode: (
    studentId: string,
    token: string,
    questionId: string,
    language: string,
    code: string,
  ) =>
    request<{ ok: true; savedAt: number }>(
      '/api/student/save',
      json({ studentId, token, questionId, language, code }),
    ),

  heartbeat: (studentId: string, token: string) =>
    request<{ ok: true; serverTime: number }>(
      '/api/student/heartbeat',
      json({ studentId, token }),
    ),

  reportEvent: (studentId: string, token: string, type: string, detail = '') =>
    request<{ ok: true }>('/api/student/event', json({ studentId, token, type, detail })),

  run: (studentId: string, token: string, questionId: string, language: string, code: string) =>
    request<{ result: RunResult }>(
      '/api/student/run',
      json({ studentId, token, questionId, language, code }),
    ),

  submit: (studentId: string, token: string, questionId: string, language: string, code: string) =>
    request<{ result: RunResult; state: StudentView }>(
      '/api/student/submit',
      json({ studentId, token, questionId, language, code }),
    ),

  submitAnswers: (studentId: string, token: string, questionId: string, answers: string[]) =>
    request<{ result: RunResult; state: StudentView }>(
      '/api/student/answer',
      json({ studentId, token, questionId, answers }),
    ),

  proctorLogin: (key: string) =>
    request<ProctorLoginResponse>('/api/proctor/login', json({ key })),

  proctorState: (token: string) =>
    request<ProctorView>(`/api/proctor/state?token=${encodeURIComponent(token)}`),

  startExam: (token: string) =>
    request<{ ok: boolean; state: ProctorView }>('/api/proctor/exam/start', json({ token })),

  endExam: (token: string) =>
    request<{ ok: boolean; state: ProctorView }>('/api/proctor/exam/end', json({ token })),

  resetExam: (token: string) =>
    request<{ ok: true; state: ProctorView }>('/api/proctor/exam/reset', json({ token })),

  updateExam: (token: string, patch: ExamPatch) =>
    request<{ ok: true; state: ProctorView }>('/api/proctor/exam', {
      method: 'PUT',
      body: JSON.stringify({ token, ...patch }),
    }),

  requestCredentialChange: (
    token: string,
    payload: { currentKey: string; joinCode: string; proctorKey: string; confirmKey: string },
  ) =>
    request<{
      ok: true;
      requestId: string;
      expiresAt: number;
      ownerEmail: string;
      localApproval: boolean;
      approvePath: string | null;
      rejectPath: string | null;
      state: ProctorView;
    }>('/api/proctor/credentials/request', json({ token, ...payload })),

  forceSubmit: (token: string, studentId: string) =>
    request<{ ok: true; state: ProctorView }>(
      `/api/proctor/student/${encodeURIComponent(studentId)}/force-submit`,
      json({ token }),
    ),

  removeStudent: (token: string, studentId: string) =>
    request<{ ok: true; state: ProctorView }>(
      `/api/proctor/student/${encodeURIComponent(studentId)}/remove`,
      json({ token }),
    ),

  exportUrl: (token: string) => `/api/proctor/export?token=${encodeURIComponent(token)}`,

  accountRegister: (username: string, password: string, displayName: string) =>
    request<AccountAuthResponse>(
      '/api/account/register',
      json({ username, password, displayName }),
    ),

  accountLogin: (username: string, password: string) =>
    request<AccountAuthResponse>('/api/account/login', json({ username, password })),

  accountWeekly: (accountId: string, token: string) =>
    request<AccountWeeklyView>(
      `/api/account/weekly?accountId=${encodeURIComponent(accountId)}&token=${encodeURIComponent(token)}`,
    ),

  saveWeek: (accountId: string, token: string, weekKey: string, content: string) =>
    request<WeeklySaveResponse>('/api/account/weekly', {
      method: 'PUT',
      body: JSON.stringify({ accountId, token, weekKey, content }),
    }),

  deleteWeek: (accountId: string, token: string, weekId: string) =>
    request<{ ok: true; weeks: WeeklySaveResponse['weeks'] }>(
      `/api/account/weekly/${encodeURIComponent(weekId)}`,
      { method: 'DELETE', body: JSON.stringify({ accountId, token }) },
    ),

  proctorWeekly: (token: string) =>
    request<WeeklyAdminView>(`/api/proctor/weekly?token=${encodeURIComponent(token)}`),

  streamUrl: (role: 'student' | 'proctor', token: string, studentId?: string) => {
    const params = new URLSearchParams({ role, token });
    if (studentId) params.set('studentId', studentId);
    return `/api/stream?${params.toString()}`;
  },
};