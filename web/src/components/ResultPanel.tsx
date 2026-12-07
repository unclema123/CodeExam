import type { Diagnostic, RunResult, RunTest } from '../types';
import { classNames, eventText } from '../utils';

interface ResultPanelProps {
  result: RunResult | null;
  onDiagnosticClick?: (diagnostic: Diagnostic) => void;
  emptyText?: string;
}

const statusLabels: Record<string, string> = {
  passed: '通过',
  wrong_answer: '答案错误',
  runtime_error: '运行错误',
  timeout: '超时',
  output_limit: '输出超限',
};

const compareLabels: Record<string, string> = {
  strict: '严格比对',
  ignoreCase: '忽略大小写',
  ignoreSpaces: '忽略空白',
  float: '浮点容差',
};

function StatusIcon({ status }: { status: string }) {
  if (status === 'passed') return <span className="result-icon good">✓</span>;
  if (status === 'timeout') return <span className="result-icon warn">◷</span>;
  if (status === 'output_limit') return <span className="result-icon warn">!</span>;
  return <span className="result-icon bad">×</span>;
}

function TestCard({
  test,
  onDiagnosticClick,
}: {
  test: RunTest;
  onDiagnosticClick?: (diagnostic: Diagnostic) => void;
}) {
  const hasDetails = test.expected !== undefined || test.actual !== undefined || test.input !== undefined;
  const failed = !test.passed;
  return (
    <details className={classNames('test-card', test.passed ? 'passed' : 'failed')} open={failed}>
      <summary>
        <StatusIcon status={test.status} />
        <span className="test-name">{test.name}</span>
        <span className={classNames('test-status', test.status)}>{statusLabels[test.status] ?? test.status}</span>
        <span className="test-time">{test.durationMs} ms</span>
        {test.hidden && <span className="tag muted">隐藏</span>}
      </summary>
      {failed && !hasDetails && (
        <div className="test-hidden-note">隐藏用例只返回通过情况，不展示输入和期望输出。</div>
      )}
      {failed && test.status === 'wrong_answer' && test.firstDiff && (
        <div className="diff-hint">
          <div>
            第 <b>{test.firstDiff.line}</b> 行
            {test.firstDiff.column ? `第 ${test.firstDiff.column} 个字符` : ''}开始不同
          </div>
          <div className="diff-line">
            <span className="diff-label">期望</span>
            <code>{test.firstDiff.expectedLine || '（空行）'}</code>
          </div>
          <div className="diff-line">
            <span className="diff-label">实际</span>
            <code>{test.firstDiff.actualLine || '（空行）'}</code>
          </div>
          {test.firstDiff.extraLine && <div className="diff-note">你的输出比期望多出内容</div>}
          {test.firstDiff.missingLine && <div className="diff-note">你的输出提前结束，缺少这一行</div>}
        </div>
      )}
      {test.compare && test.compare !== 'strict' && (
        <div className="compare-note">判定方式：{compareLabels[test.compare] ?? test.compare}</div>
      )}
      {hasDetails && (
        <div className="test-detail-grid">
          {test.input !== undefined && (
            <div>
              <div className="detail-label">输入</div>
              <pre>{test.input || '（空）'}</pre>
            </div>
          )}
          {test.expected !== undefined && (
            <div>
              <div className="detail-label">期望输出</div>
              <pre>{test.expected || '（空）'}</pre>
            </div>
          )}
          {test.actual !== undefined && (
            <div>
              <div className="detail-label">你的输出</div>
              <pre className={test.passed ? '' : 'diff'}>{test.actual || '（空）'}</pre>
            </div>
          )}
        </div>
      )}
      {test.stderr && (
        <div>
          <div className="detail-label">stderr</div>
          <pre className="error-pre">{test.stderr}</pre>
        </div>
      )}
      {test.diagnostics && test.diagnostics.length > 0 && (
        <div className="diagnostic-list">
          {test.diagnostics.map((diagnostic, index) => (
            <button
              type="button"
              className="diagnostic-item"
              key={`${diagnostic.line}-${index}`}
              onClick={() => onDiagnosticClick?.(diagnostic)}
            >
              <span className="diagnostic-location">
                第 {diagnostic.line} 行{diagnostic.column ? `:${diagnostic.column}` : ''}
              </span>
              <span>{diagnostic.message}</span>
            </button>
          ))}
        </div>
      )}
    </details>
  );
}

export default function ResultPanel({ result, onDiagnosticClick, emptyText }: ResultPanelProps) {
  if (!result) {
    return (
      <div className="result-empty">
        <div className="result-empty-mark">⌘</div>
        <p>{emptyText ?? '运行样例或提交后，这里会显示编译、运行和判题结果。'}</p>
        <span>支持编译错误定位、运行时异常、超时与逐用例对比。</span>
      </div>
    );
  }

  const compileFailed = result.phase === 'compile';
  const headline = compileFailed
    ? '编译 / 语法未通过'
    : result.passed
      ? '全部用例通过'
      : `${result.totalCount - result.passedCount} 个用例未通过`;

  return (
    <div className="result-panel">
      <div className={classNames('result-summary', compileFailed ? 'bad' : result.passed ? 'good' : 'warn')}>
        <div>
          <div className="result-headline">{headline}</div>
          <div className="result-subline">
            {result.phase === 'compile'
              ? '先修复错误，再运行或交卷'
              : `通过 ${result.passedCount} / ${result.totalCount} · 用时 ${result.durationMs} ms`}
            {result.message ? ` · ${result.message}` : ''}
          </div>
        </div>
        {!compileFailed && (
          <div className="score-pill">
            <strong>{result.score}</strong>
            <span>分</span>
          </div>
        )}
      </div>

      {result.diagnostics.length > 0 && (
        <div className="diagnostics">
          <div className="section-label">错误定位</div>
          {result.diagnostics.map((diagnostic, index) => (
            <button
              type="button"
              className="diagnostic-item"
              key={`${diagnostic.line}-${index}`}
              onClick={() => onDiagnosticClick?.(diagnostic)}
            >
              <span className="diagnostic-location">
                第 {diagnostic.line} 行{diagnostic.column ? `:${diagnostic.column}` : ''}
              </span>
              <span>{diagnostic.message}</span>
            </button>
          ))}
          <div className="click-hint">点击错误可跳转到编辑器对应行</div>
        </div>
      )}

      {compileFailed && result.stderr && (
        <div>
          <div className="section-label">编译器输出</div>
          <pre className="error-pre">{result.stderr}</pre>
        </div>
      )}

      {result.tests.length > 0 && (
        <div className="test-list">
          <div className="section-label">
            用例结果
            <span className="section-note">点击展开失败详情</span>
          </div>
          {result.tests.map((test, index) => (
            <TestCard
              key={`${test.name}-${index}`}
              test={test}
              onDiagnosticClick={onDiagnosticClick}
            />
          ))}
        </div>
      )}

      {!compileFailed && result.phase === 'done' && !result.passed && (
        <div className="result-hint">
          {result.tests.some((test) => test.hidden && !test.passed)
            ? '隐藏用例未通过：检查边界条件、空输入、负数、极值等情况。'
            : '对照“期望输出”和“你的输出”，注意空格、换行与大小写。'}
        </div>
      )}

      {result.stderr && !compileFailed && result.phase === 'done' && (
        <details className="stderr-details">
          <summary>{eventText.run} stderr（调试信息）</summary>
          <pre className="error-pre">{result.stderr}</pre>
        </details>
      )}
    </div>
  );
}