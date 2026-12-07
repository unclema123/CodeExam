export type ExamStatus = 'waiting' | 'running' | 'ended';
export type StudentStatus =
  | 'joined'
  | 'coding'
  | 'partial'
  | 'submitted'
  | 'forced'
  | 'absent'
  | 'removed';

export interface LanguageInfo {
  id: string;
  label: string;
  monaco: string;
  available: boolean;
  reason?: string;
}

export interface TestCase {
  name: string;
  input: string;
  output: string;
  hidden?: boolean;
}

/** 判定方式：严格 / 忽略大小写 / 忽略所有空白 / 浮点容差 */
export type CompareMode = 'strict' | 'ignoreCase' | 'ignoreSpaces' | 'float';

/** 判断题/填空题的一个空 */
export interface BlankItem {
  id?: string;
  label?: string;
  answer?: string;
  compare?: CompareMode;
}

export interface FirstDiff {
  line: number;
  column: number;
  expectedLine: string;
  actualLine: string;
  missingLine?: boolean;
  extraLine?: boolean;
}

export interface Question {
  id: string;
  type?: 'code' | 'blank';
  title: string;
  statement: string;
  inputFormat: string;
  outputFormat: string;
  constraints: string;
  compare?: CompareMode;
  blanks?: BlankItem[];
  sampleTests: TestCase[];
  hiddenTests?: TestCase[];
}

export interface ExamPublic {
  id: string;
  title: string;
  status: ExamStatus;
  durationMinutes: number;
  startsAt: number | null;
  endsAt: number | null;
  createdAt: number;
  joinCode: string;
  allowedLanguages: string[];
  questions: Question[];
}

export interface ExamFull extends ExamPublic {
  questions: Question[];
}

export interface Diagnostic {
  line: number;
  column?: number;
  message: string;
  severity?: 'error' | 'warning';
}

export type TestStatus = 'passed' | 'wrong_answer' | 'runtime_error' | 'timeout' | 'output_limit';

export interface RunTest {
  name: string;
  hidden: boolean;
  passed: boolean;
  status: TestStatus;
  durationMs: number;
  input?: string;
  expected?: string;
  actual?: string;
  compare?: CompareMode;
  firstDiff?: FirstDiff | null;
  stderr?: string;
  diagnostics?: Diagnostic[];
}

export interface RunResult {
  phase: 'compile' | 'done';
  passed: boolean;
  passedCount: number;
  totalCount: number;
  score: number;
  durationMs: number;
  diagnostics: Diagnostic[];
  tests: RunTest[];
  attempts?: number;
  bestScore?: number;
  lastScore?: number;
  lastSubmittedAt?: number;
  stdout?: string;
  stderr?: string;
  message?: string;
}

export interface Violations {
  [type: string]: number;
}

export interface StudentInfo {
  id: string;
  name: string;
  studentNo: string;
  status: StudentStatus;
  language: string;
  codes: Record<string, Record<string, string>>;
  results: Record<string, RunResult>;
  submittedQuestionIds: string[];
  answeredCount: number;
  questionCount: number;
  submittedAt: number | null;
  score: number | null;
  violations: Violations;
}

export interface StudentView {
  exam: ExamPublic;
  student: StudentInfo;
  languages: LanguageInfo[];
  starterCode: Record<string, string>;
  serverTime: number;
}

export interface ProctorStudent extends StudentInfo {
  joinedAt: number;
  lastSeen: number;
  online: boolean;
}

export interface ExamEvent {
  id: string;
  at: number;
  studentId: string | null;
  studentName: string;
  type: string;
  detail: string;
}

export interface ExamStats {
  total: number;
  online: number;
  submitted: number;
  partial: number;
  averageScore: number;
  violationCount: number;
  totalQuestions: number;
}

export interface CredentialRequestSummary {
  id: string;
  joinCode: string;
  status: 'pending' | 'approved' | 'rejected' | 'expired' | 'email_failed';
  createdAt: number;
  expiresAt: number;
  resolvedAt: number | null;
}

export interface ProctorView {
  exam: ExamFull;
  students: ProctorStudent[];
  events: ExamEvent[];
  stats: ExamStats;
  credentialRequests: CredentialRequestSummary[];
  languages: LanguageInfo[];
  serverTime: number;
}

export interface PublicConfig {
  exam: ExamPublic;
  languages: LanguageInfo[];
  serverTime: number;
}

export interface JoinResponse {
  studentId: string;
  token: string;
  state: StudentView;
}

export interface ProctorLoginResponse {
  token: string;
  state: ProctorView;
}

export interface ExamPatch {
  title?: string;
  durationMinutes?: number;
  joinCode?: string;
  allowedLanguages?: string[];
  questions?: Question[];
}
// ---------- 周记账号 ----------

export interface AccountPublic {
  id: string;
  username: string;
  displayName: string;
  createdAt: number;
  lastLoginAt: number;
}

export interface AccountSession {
  accountId: string;
  token: string;
  username?: string;
  displayName?: string;
}

export interface AccountAuthResponse {
  accountId: string;
  token: string;
  account: AccountPublic;
}

export interface WeekEntry {
  id: string;
  weekKey: string;
  label: string;
  start: string;
  end: string;
  content: string;
  createdAt: number;
  updatedAt: number;
}

export interface AccountWeeklyView {
  account: AccountPublic;
  currentWeek: string;
  weeks: WeekEntry[];
}

export interface WeeklySaveResponse {
  ok: true;
  week: WeekEntry | null;
  currentWeek: string;
  weeks: WeekEntry[];
}

export interface WeeklyAdminView {
  currentWeek: string;
  accounts: Array<AccountPublic & { weeks: WeekEntry[] }>;
}
