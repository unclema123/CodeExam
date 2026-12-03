import { useEffect, useRef } from 'react';
import Editor, { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import { useTheme } from '../theme';
import type { Diagnostic } from '../types';

const workerScope = self as unknown as {
  MonacoEnvironment?: { getWorker: () => Worker };
};
workerScope.MonacoEnvironment = {
  getWorker: () => new EditorWorker(),
};
loader.config({ monaco });

let themesReady = false;

function ensureThemes() {
  if (themesReady) return;
  themesReady = true;
  monaco.editor.defineTheme('code-exam-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '6b7c93', fontStyle: 'italic' },
      { token: 'keyword', foreground: '7ee787' },
      { token: 'string', foreground: 'ffd479' },
      { token: 'number', foreground: '79c0ff' },
      { token: 'type', foreground: 'd2a8ff' },
    ],
    colors: {
      'editor.background': '#0d131b',
      'editor.foreground': '#d7e2f0',
      'editorLineNumber.foreground': '#3f5064',
      'editorLineNumber.activeForeground': '#9fb3c8',
      'editor.selectionBackground': '#214a63',
      'editor.inactiveSelectionBackground': '#183446',
      'editor.lineHighlightBackground': '#111c27',
      'editorCursor.foreground': '#39d98a',
      'editorIndentGuide.background1': '#1a2735',
      'editorIndentGuide.activeBackground1': '#30465b',
      'editorWidget.background': '#111821',
      'editorWidget.border': '#223041',
      'editorSuggestWidget.background': '#111821',
      'editorSuggestWidget.border': '#223041',
      'editorHoverWidget.background': '#111821',
      'editorHoverWidget.border': '#223041',
      'scrollbarSlider.background': '#22304166',
      'scrollbarSlider.hoverBackground': '#2c405466',
      'scrollbarSlider.activeBackground': '#3a546b66',
    },
  });
  monaco.editor.defineTheme('code-exam-light', {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '6a7b8c', fontStyle: 'italic' },
      { token: 'keyword', foreground: '0b7a53' },
      { token: 'string', foreground: '946200' },
      { token: 'number', foreground: '1f5fa8' },
      { token: 'type', foreground: '6f42c1' },
    ],
    colors: {
      'editor.background': '#ffffff',
      'editor.foreground': '#24394d',
      'editorLineNumber.foreground': '#9aabb9',
      'editorLineNumber.activeForeground': '#4c637a',
      'editor.selectionBackground': '#cfe7fb',
      'editor.inactiveSelectionBackground': '#e6f1fa',
      'editor.lineHighlightBackground': '#f3f7fb',
      'editorCursor.foreground': '#0f9f6e',
      'editorIndentGuide.background1': '#e3eaf1',
      'editorIndentGuide.activeBackground1': '#c7d4e0',
      'editorWidget.background': '#ffffff',
      'editorWidget.border': '#d6e0ea',
      'editorSuggestWidget.background': '#ffffff',
      'editorSuggestWidget.border': '#d6e0ea',
      'editorHoverWidget.background': '#ffffff',
      'editorHoverWidget.border': '#d6e0ea',
      'scrollbarSlider.background': '#9aabb933',
      'scrollbarSlider.hoverBackground': '#7d92a555',
      'scrollbarSlider.activeBackground': '#647d9466',
    },
  });
}

interface CodeEditorProps {
  value: string;
  language: string;
  onChange?: (value: string) => void;
  readOnly?: boolean;
  diagnostics?: Diagnostic[];
  height?: string;
  path?: string;
  onEditorReady?: (editor: monaco.editor.IStandaloneCodeEditor) => void;
}

export default function CodeEditor({
  value,
  language,
  onChange,
  readOnly = false,
  diagnostics = [],
  height = '100%',
  path = 'main',
  onEditorReady,
}: CodeEditorProps) {
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const { theme } = useTheme();

  useEffect(() => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    if (!model) return;
    const markers = diagnostics.map((item) => ({
      startLineNumber: Math.max(1, item.line),
      startColumn: Math.max(1, item.column ?? 1),
      endLineNumber: Math.max(1, item.line),
      endColumn: Math.max(2, (item.column ?? 1) + 1),
      message: item.message,
      severity: item.severity === 'warning' ? monaco.MarkerSeverity.Warning : monaco.MarkerSeverity.Error,
    }));
    monaco.editor.setModelMarkers(model, 'code-exam', markers);
    return () => {
      const current = editorRef.current?.getModel();
      if (current) monaco.editor.setModelMarkers(current, 'code-exam', []);
    };
  }, [diagnostics, value]);

  return (
    <Editor
      height={height}
      path={path}
      language={language}
      value={value}
      theme={theme === 'light' ? 'code-exam-light' : 'code-exam-dark'}
      beforeMount={ensureThemes}
      onMount={(editor) => {
        editorRef.current = editor;
        onEditorReady?.(editor);
      }}
      onChange={(next) => onChange?.(next ?? '')}
      loading={<div className="editor-loading">正在加载编辑器…</div>}
      options={{
        readOnly,
        domReadOnly: readOnly,
        fontSize: 14,
        lineHeight: 22,
        fontFamily: "'JetBrains Mono', 'Cascadia Code', Consolas, 'Courier New', monospace",
        fontLigatures: true,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        automaticLayout: true,
        tabSize: 4,
        insertSpaces: true,
        wordWrap: 'off',
        renderWhitespace: 'selection',
        renderLineHighlight: 'all',
        cursorBlinking: 'smooth',
        cursorSmoothCaretAnimation: 'on',
        smoothScrolling: true,
        padding: { top: 14, bottom: 18 },
        bracketPairColorization: { enabled: true },
        guides: { bracketPairs: true, indentation: true },
        scrollbar: {
          verticalScrollbarSize: 9,
          horizontalScrollbarSize: 9,
          useShadows: false,
        },
        overviewRulerBorder: false,
        hideCursorInOverviewRuler: true,
        contextmenu: !readOnly,
        quickSuggestions: false,
        suggestOnTriggerCharacters: false,
        acceptSuggestionOnEnter: 'off',
        tabCompletion: 'off',
        parameterHints: { enabled: false },
      }}
    />
  );
}