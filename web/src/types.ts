export type ExamStatus = 'waiting' | 'running' | 'ended';
export type StudentStatus = 'joined' | 'coding' | 'submitted' | 'forced' | 'absent';

export interface LanguageInfo {
  id: string;
  label: string;
  monaco: string;
  available: boolean;
  reason?: string;
}

export interface SampleCase {
  input: string;
  output: string;
  explanation?: string;
}

export interface Problem {
  title: string;
  statement: string;
  inputFormat: string;
  outputFormat: string;
  constraints: string;
  samples: SampleCase[];
}

export interface TestCase {
  name: string;
  input: string;
  output: string;
  hidden?: boolean;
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
  problem: Problem;
  sampleTests: TestCase[];
}

export interface ExamFull extends ExamPublic {
  hiddenTests: TestCase[];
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
  codes: Record<string, string>;
  submittedAt: number | null;
  score: number | null;
  violations: Violations;
  result: RunResult | null;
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
  averageScore: number;
  violationCount: number;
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
  problem?: Problem;
  sampleTests?: TestCase[];
  hiddenTests?: TestCase[];
}