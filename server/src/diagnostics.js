const MAX_DIAGNOSTICS = 20;

function push(list, seen, line, column, message) {
  const clean = String(message ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return;
  const row = Math.max(1, Number(line) || 1);
  const col = Math.max(1, Number(column) || 1);
  const key = `${row}:${col}:${clean}`;
  if (seen.has(key) || list.length >= MAX_DIAGNOSTICS) return;
  seen.add(key);
  list.push({ line: row, column: col, message: clean, severity: 'error' });
}

function linesOf(text) {
  return String(text ?? '').replace(/\r\n/g, '\n').split('\n');
}

function parsePython(stderr) {
  const list = [];
  const seen = new Set();
  const lines = linesOf(stderr);

  // Python reports the most useful location as the last "File ... line N" entry.
  let lastFileLine = 0;
  for (const line of lines) {
    const match = line.match(/File "([^"]+)", line (\d+)/);
    if (match) lastFileLine = Number(match[2]);
  }

  let message = '';
  for (const line of lines) {
    const match = line.match(/^(?:[A-Za-z_]*Error|Exception):\s*(.+)$/);
    if (match) message = match[1];
  }
  if (lastFileLine > 0) {
    push(list, seen, lastFileLine, 1, message || 'Python 运行错误');
  }

  // SyntaxError: invalid syntax (main.py, line 3)
  for (const line of lines) {
    const match = line.match(/\(([^()]+\.py), line (\d+)\)/);
    if (match) push(list, seen, match[2], 1, message || 'Python 语法错误');
  }

  if (!list.length) {
    for (const line of lines) {
      const match = line.match(/line\s+(\d+)/i);
      if (match) push(list, seen, match[1], 1, message || 'Python 错误');
    }
  }
  return list;
}

function parseJava(stderr) {
  const list = [];
  const seen = new Set();
  for (const line of linesOf(stderr)) {
    const match = line.match(/([A-Za-z0-9_$]+\.java):(\d+):\s*(error|warning):\s*(.+)$/);
    if (match) {
      push(list, seen, match[2], 1, match[4]);
    }
  }
  if (!list.length) {
    for (const line of linesOf(stderr)) {
      const match = line.match(/line\s+(\d+)/i);
      if (match) push(list, seen, match[1], 1, 'Java 编译或运行错误');
    }
  }
  return list;
}

function parseJavaScript(stderr) {
  const list = [];
  const seen = new Set();
  const lines = linesOf(stderr);
  let message = '';
  for (const line of lines) {
    const match = line.match(/^(?:Uncaught\s+)?([A-Za-z_$][\w$]*Error|Error):\s*(.+)$/);
    if (match) message = match[2];
  }
  for (const line of lines) {
    const match = line.match(/main\.js:(\d+)(?::(\d+))?/);
    if (match) push(list, seen, match[1], match[2] ?? 1, message || 'JavaScript 错误');
  }
  if (!list.length && message) push(list, seen, 1, 1, message);
  return list;
}

function parseGcc(stderr, extension) {
  const list = [];
  const seen = new Set();
  const pattern = new RegExp(
    `main\\.${extension}:(\\d+):(\\d+):\\s*(?:fatal\\s+)?(?:error|warning):\\s*(.+)$`,
    'i',
  );
  for (const line of linesOf(stderr)) {
    const match = line.match(pattern);
    if (match) push(list, seen, match[1], match[2], match[3]);
  }
  return list;
}

export function parseDiagnostics(languageId, stderr) {
  if (!stderr) return [];
  try {
    switch (languageId) {
      case 'python':
        return parsePython(stderr);
      case 'java':
        return parseJava(stderr);
      case 'javascript':
        return parseJavaScript(stderr);
      case 'cpp':
        return parseGcc(stderr, 'cpp');
      case 'c':
        return parseGcc(stderr, 'c');
      default:
        return [];
    }
  } catch {
    return [];
  }
}

export function firstLine(text, limit = 500) {
  const line = String(text ?? '').replace(/\r\n/g, '\n').split('\n').find((item) => item.trim());
  return (line ?? '').trim().slice(0, limit);
}