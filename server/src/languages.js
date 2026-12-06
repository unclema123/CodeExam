import { spawnSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';

const isWindows = process.platform === 'win32';

function javaTool(name) {
  const home = process.env.JAVA_HOME;
  if (home) {
    const candidate = path.join(home, 'bin', isWindows ? `${name}.exe` : name);
    try {
      const probe = spawnSync(candidate, ['-version'], { timeout: 5000, windowsHide: true });
      if (probe.status === 0) return candidate;
    } catch {
      // fall through to PATH lookup
    }
  }
  return name;
}

function works(command, args) {
  try {
    const result = spawnSync(command, args, {
      timeout: 5000,
      windowsHide: true,
      encoding: 'utf8',
    });
    return result.status === 0;
  } catch {
    return false;
  }
}

function findPython() {
  const candidates = [
    process.env.PYTHON_BIN,
    isWindows ? 'python' : 'python3',
    isWindows ? 'py' : null,
  ].filter(Boolean);
  for (const candidate of candidates) {
    const args = candidate === 'py' ? ['-3', '--version'] : ['--version'];
    if (works(candidate, args)) {
      return candidate === 'py' ? { command: 'py', prefix: ['-3'] } : { command: candidate, prefix: [] };
    }
  }
  return null;
}

const python = findPython();
const javac = javaTool('javac');
const java = javaTool('java');
const hasJava = works(javac, ['-version']) && works(java, ['-version']);
const hasC = works('gcc', ['--version']);
const hasCpp = works('g++', ['--version']);

const base = {
  python: {
    id: 'python',
    label: 'Python 3',
    monaco: 'python',
    extension: '.py',
    available: Boolean(python),
    reason: python ? '' : '未找到 Python 3',
    starter: `import sys


def main():
    data = sys.stdin.read().split()
    if not data:
        return
    # TODO: 在这里编写你的代码
    print(0)


if __name__ == "__main__":
    main()
`,
    compile: python
      ? { command: python.command, args: [...python.prefix, '-I', '-m', 'py_compile', 'main.py'] }
      : null,
    run: python ? { command: python.command, args: [...python.prefix, '-I', 'main.py'] } : null,
  },
  java: {
    id: 'java',
    label: 'Java 21',
    monaco: 'java',
    extension: '.java',
    available: hasJava,
    reason: hasJava ? '' : '未找到 javac/java',
    starter: `import java.io.*;
import java.util.*;

public class Main {
    public static void main(String[] args) throws Exception {
        Scanner sc = new Scanner(System.in);
        // TODO: 在这里编写你的代码
        System.out.println(0);
    }
}
`,
    compile: hasJava
      ? {
          command: javac,
          args: ['-J-Duser.language=en', '-J-Duser.country=US', '-encoding', 'UTF-8', 'Main.java'],
        }
      : null,
    run: hasJava
      ? {
          command: java,
          args: [
            '-Xmx256m',
            '-Duser.language=en',
            '-Duser.country=US',
            '-Dfile.encoding=UTF-8',
            'Main',
          ],
        }
      : null,
  },
  javascript: {
    id: 'javascript',
    label: 'JavaScript (Node.js)',
    monaco: 'javascript',
    extension: '.js',
    available: true,
    reason: '',
    starter: `const fs = require('node:fs');

const input = fs.readFileSync(0, 'utf8').trim().split(/\\s+/);
if (input.length === 1 && input[0] === '') {
  process.exit(0);
}
// TODO: 在这里编写你的代码
console.log(0);
`,
    compile: {
      command: process.execPath,
      args: ['--check', 'main.js'],
    },
    run: {
      command: process.execPath,
      args: ['--max-old-space-size=128', 'main.js'],
    },
  },
  c: {
    id: 'c',
    label: 'C11',
    monaco: 'c',
    extension: '.c',
    available: hasC,
    reason: hasC ? '' : '未找到 gcc（Windows 可安装 MinGW / MSYS2）',
    starter: `#include <stdio.h>

int main(void) {
    /* TODO: 在这里编写你的代码 */
    printf("%d\\n", 0);
    return 0;
}
`,
    compile: hasC
      ? { command: 'gcc', args: ['-std=c11', '-O2', '-pipe', 'main.c', '-o', isWindows ? 'main.exe' : 'main'] }
      : null,
    run: hasC
      ? { command: isWindows ? '.\\main.exe' : './main', args: [] }
      : null,
  },
  cpp: {
    id: 'cpp',
    label: 'C++17',
    monaco: 'cpp',
    extension: '.cpp',
    available: hasCpp,
    reason: hasCpp ? '' : '未找到 g++（Windows 可安装 MinGW / MSYS2）',
    starter: `#include <iostream>
#include <vector>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    // TODO: 在这里编写你的代码
    cout << 0 << "\\n";
    return 0;
}
`,
    compile: hasCpp
      ? { command: 'g++', args: ['-std=c++17', '-O2', '-pipe', 'main.cpp', '-o', isWindows ? 'main.exe' : 'main'] }
      : null,
    run: hasCpp
      ? { command: isWindows ? '.\\main.exe' : './main', args: [] }
      : null,
  },
};

export const LANGUAGES = Object.fromEntries(
  Object.entries(base).map(([id, language]) => [
    id,
    Object.freeze({
      ...language,
      sourceName: `main${language.extension}`,
      compile: language.compile ? Object.freeze(language.compile) : null,
      run: language.run ? Object.freeze(language.run) : null,
    }),
  ]),
);

export const LANGUAGE_IDS = Object.keys(LANGUAGES);

export function languageList() {
  return LANGUAGE_IDS.map((id) => {
    const language = LANGUAGES[id];
    return {
      id,
      label: language.label,
      monaco: language.monaco,
      available: language.available,
      reason: language.reason,
    };
  });
}

export function availableLanguageIds() {
  return LANGUAGE_IDS.filter((id) => LANGUAGES[id].available);
}

export function getLanguage(id) {
  const language = LANGUAGES[id];
  if (!language) throw new Error(`不支持的语言：${id}`);
  if (!language.available) throw new Error(`${language.label} 未安装或不可用：${language.reason}`);
  return language;
}

export function starterCodes(languageIds = availableLanguageIds()) {
  return Object.fromEntries(languageIds.filter((id) => LANGUAGES[id]).map((id) => [id, LANGUAGES[id].starter]));
}