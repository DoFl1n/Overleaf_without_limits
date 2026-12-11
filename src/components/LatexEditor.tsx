import React, { useEffect, useRef, useState } from 'react';
import { Sparkles, SlidersHorizontal, Activity, FunctionSquare } from 'lucide-react';
import { EditorState, StateEffect, StateField } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import {
  StreamLanguage,
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
  syntaxHighlighting,
  defaultHighlightStyle,
} from '@codemirror/language';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  type Completion,
  type CompletionContext,
} from '@codemirror/autocomplete';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { setDiagnostics, type Diagnostic } from '@codemirror/lint';
import { oneDark } from '@codemirror/theme-one-dark';
import type { LogEntry } from '../types/api';
import { shortcutLabel } from '../utils/platform';
import {
  parseLatexSelection,
  type ParsedLatexSelection,
} from '../utils/latexFormulaParser';
import { formatDerivativeName } from '../utils/odeSolver';

const STATIC_LATEX_COMPLETIONS: Completion[] = [
  { label: '\\section{}', type: 'keyword', apply: '\\section{', detail: 'Раздел' },
  { label: '\\subsection{}', type: 'keyword', apply: '\\subsection{', detail: 'Подраздел' },
  { label: '\\subsubsection{}', type: 'keyword', apply: '\\subsubsection{', detail: 'Подподраздел' },
  { label: '\\textbf{}', type: 'function', apply: '\\textbf{', detail: 'Жирный' },
  { label: '\\textit{}', type: 'function', apply: '\\textit{', detail: 'Курсив' },
  { label: '\\texttt{}', type: 'function', apply: '\\texttt{', detail: 'Моноширинный' },
  { label: '\\emph{}', type: 'function', apply: '\\emph{', detail: 'Выделение' },
  { label: '\\usepackage{}', type: 'keyword', apply: '\\usepackage{', detail: 'Пакет' },
  {
    label: '\\begin{figure}',
    type: 'snippet',
    detail: 'Блок рисунка',
    apply:
      '\\begin{figure}[H]\n  \\centering\n  \\includegraphics[width=0.8\\linewidth]{images/}\n  \\caption{}\n  \\label{fig:}\n\\end{figure}',
  },
  {
    label: '\\begin{equation}',
    type: 'snippet',
    detail: 'Нумерованная формула',
    apply: '\\begin{equation}\n  \n\\end{equation}',
  },
  {
    label: '\\begin{align}',
    type: 'snippet',
    detail: 'Выровненные формулы',
    apply: '\\begin{align}\n  \n\\end{align}',
  },
  {
    label: '\\begin{itemize}',
    type: 'snippet',
    detail: 'Маркированный список',
    apply: '\\begin{itemize}\n  \\item \n\\end{itemize}',
  },
  {
    label: '\\begin{enumerate}',
    type: 'snippet',
    detail: 'Нумерованный список',
    apply: '\\begin{enumerate}\n  \\item \n\\end{enumerate}',
  },
  {
    label: '\\begin{table}',
    type: 'snippet',
    detail: 'Таблица',
    apply:
      '\\begin{table}[H]\n  \\centering\n  \\begin{tabular}{lcc}\n    \\hline\n    A & B & C \\\\\n    \\hline\n    1 & 2 & 3 \\\\\n    \\hline\n  \\end{tabular}\n  \\caption{}\n  \\label{tab:}\n\\end{table}',
  },
  { label: '\\includegraphics', type: 'function', apply: '\\includegraphics[width=0.8\\linewidth]{', detail: 'Изображение' },
  { label: '\\frac{}{}', type: 'function', apply: '\\frac{}{}', detail: 'Дробь' },
  { label: '\\sqrt{}', type: 'function', apply: '\\sqrt{}', detail: 'Корень' },
  { label: '\\sum_{}^{}', type: 'function', apply: '\\sum_{i=1}^{n}', detail: 'Сумма' },
  { label: '\\int_{}^{}', type: 'function', apply: '\\int_{a}^{b}', detail: 'Интеграл' },
  { label: '\\label{}', type: 'keyword', apply: '\\label{', detail: 'Метка' },
  { label: '\\ref{}', type: 'keyword', apply: '\\ref{', detail: 'Ссылка' },
  { label: '\\eqref{}', type: 'keyword', apply: '\\eqref{', detail: 'Ссылка на формулу' },
  { label: '\\cite{}', type: 'keyword', apply: '\\cite{', detail: 'Цитирование' },
  { label: '\\caption{}', type: 'keyword', apply: '\\caption{', detail: 'Подпись' },
  { label: '\\alpha', type: 'constant' },
  { label: '\\beta', type: 'constant' },
  { label: '\\gamma', type: 'constant' },
  { label: '\\delta', type: 'constant' },
  { label: '\\lambda', type: 'constant' },
  { label: '\\sigma', type: 'constant' },
  { label: '\\omega', type: 'constant' },
  { label: '\\infty', type: 'constant' },
  { label: '\\partial', type: 'constant' },
  { label: '\\nabla', type: 'constant' },
];

function latexCompletionSource(context: CompletionContext) {
  // Dynamic \ref{...} / \eqref{...} label completion
  const refMatch = context.matchBefore(/\\(?:eq)?ref\{[^}]*/);
  if (refMatch) {
    const docText = context.state.doc.toString();
    const labels = new Set<string>();
    for (const m of docText.matchAll(/\\label\{([^}]+)\}/g)) {
      labels.add(m[1]);
    }
    const braceIdx = refMatch.text.indexOf('{');
    const from = refMatch.from + braceIdx + 1;
    return {
      from,
      options: Array.from(labels).map((lbl) => ({
        label: lbl,
        type: 'variable',
        detail: 'Метка',
      })),
    };
  }

  // Standard LaTeX command completion
  const word = context.matchBefore(/\\[a-zA-Z*]*/);
  if (!word || (word.from === word.to && !context.explicit)) return null;
  return {
    from: word.from,
    options: STATIC_LATEX_COMPLETIONS,
  };
}

// SyncTeX temporary line highlight effect
const setHighlightLinesEffect = StateEffect.define<{ startLine: number; endLine: number } | null>();

const highlightLinesField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(decorations, tr) {
    decorations = decorations.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setHighlightLinesEffect)) {
        if (!e.value) return Decoration.none;
        const { startLine, endLine } = e.value;
        const maxLines = tr.state.doc.lines;
        const fromLine = Math.max(1, Math.min(startLine, maxLines));
        const toLine = Math.max(fromLine, Math.min(endLine, maxLines));
        const decos = [];
        for (let ln = fromLine; ln <= toLine; ln++) {
          const lineObj = tr.state.doc.line(ln);
          decos.push(Decoration.line({ class: 'cm-synctex-highlight' }).range(lineObj.from));
        }
        return Decoration.set(decos);
      }
    }
    return decorations;
  },
  provide: (f) => EditorView.decorations.from(f),
});

export interface JumpRequest {
  line: number;
  endLine?: number;
  nonce: number;
}

export interface SelectionPlotAction {
  parsed: ParsedLatexSelection;
  endLine: number; // 1-based last line of highlighted selection
}

interface LatexEditorProps {
  filePath: string;
  content: string;
  logs: LogEntry[];
  jumpRequest: JumpRequest | null;
  onChange: (nextContent: string) => void;
  onSaveAndCompile: () => void;
  onForwardSync: (line: number, column: number) => void;
  onCursorLineChange?: (line: number, column: number) => void;
  onQuickPlotSelection?: (action: SelectionPlotAction) => void;
  onOpenStudioWithSelection?: (action: SelectionPlotAction) => void;
}

export const LatexEditor: React.FC<LatexEditorProps> = React.memo(({
  filePath,
  content,
  logs,
  jumpRequest,
  onChange,
  onSaveAndCompile,
  onForwardSync,
  onCursorLineChange,
  onQuickPlotSelection,
  onOpenStudioWithSelection,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSaveAndCompile);
  const onForwardSyncRef = useRef(onForwardSync);
  const onCursorChangeRef = useRef(onCursorLineChange);
  const highlightTimeoutRef = useRef<number | null>(null);
  const selectionParseTimerRef = useRef<number | null>(null);
  const lastExternalContentRef = useRef(content);
  const [detectedSelection, setDetectedSelection] = useState<SelectionPlotAction | null>(null);

  onChangeRef.current = onChange;
  onSaveRef.current = onSaveAndCompile;
  onForwardSyncRef.current = onForwardSync;
  onCursorChangeRef.current = onCursorLineChange;

  // Mount CodeMirror once per active file path
  useEffect(() => {
    if (!hostRef.current) return;

    const customTheme = EditorView.theme({
      '&': {
        backgroundColor: '#111318',
        color: '#e5e7eb',
        height: '100%',
      },
      '.cm-gutters': {
        backgroundColor: '#111318',
        borderRight: '1px solid rgba(255,255,255,0.06)',
        color: '#64748b',
      },
      '.cm-activeLineGutter': {
        backgroundColor: 'rgba(255,255,255,0.05)',
        color: '#cbd5e1',
      },
      '.cm-activeLine': {
        backgroundColor: 'rgba(255,255,255,0.03)',
      },
      '.cm-cursor': {
        borderLeftColor: '#10b981',
      },
    });

    const state = EditorState.create({
      doc: content,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        foldGutter(),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        highlightSelectionMatches(),
        StreamLanguage.define(stex),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        oneDark,
        customTheme,
        EditorView.lineWrapping,
        autocompletion({
          override: [latexCompletionSource],
        }),
        highlightLinesField,
        keymap.of([
          {
            key: 'Mod-s',
            preventDefault: true,
            run: () => {
              onSaveRef.current();
              return true;
            },
          },
          {
            key: 'Mod-Enter',
            preventDefault: true,
            run: () => {
              onSaveRef.current();
              return true;
            },
          },
          {
            key: 'Mod-j',
            preventDefault: true,
            run: (view) => {
              const pos = view.state.selection.main.head;
              const lineObj = view.state.doc.lineAt(pos);
              onForwardSyncRef.current(lineObj.number, pos - lineObj.from);
              return true;
            },
          },
          indentWithTab,
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...searchKeymap,
          ...historyKeymap,
          ...foldKeymap,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            const docStr = update.state.doc.toString();
            lastExternalContentRef.current = docStr;
            onChangeRef.current(docStr);
          }
          if (update.selectionSet) {
            const sel = update.state.selection.main;
            const pos = sel.head;
            const lineObj = update.state.doc.lineAt(pos);
            onCursorChangeRef.current?.(lineObj.number, pos - lineObj.from);

            if (selectionParseTimerRef.current) {
              window.clearTimeout(selectionParseTimerRef.current);
              selectionParseTimerRef.current = null;
            }
            if (!sel.empty && sel.to - sel.from <= 500) {
              const selectedText = update.state.sliceDoc(sel.from, sel.to);
              const endLine = update.state.doc.lineAt(sel.to).number;
              selectionParseTimerRef.current = window.setTimeout(() => {
                const parsed = parseLatexSelection(selectedText);
                setDetectedSelection(parsed ? { parsed, endLine } : null);
              }, 140);
            } else {
              setDetectedSelection(null);
            }
          }
        }),
      ],
    });

    const view = new EditorView({
      state,
      parent: hostRef.current,
    });
    viewRef.current = view;
    lastExternalContentRef.current = content;

    return () => {
      if (highlightTimeoutRef.current) {
        window.clearTimeout(highlightTimeoutRef.current);
      }
      if (selectionParseTimerRef.current) {
        window.clearTimeout(selectionParseTimerRef.current);
      }
      view.destroy();
      viewRef.current = null;
    };
  }, [filePath]);

  // Sync external content updates (e.g., when an image is dropped onto the PDF!)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const currentDoc = view.state.doc.toString();
    if (content !== currentDoc) {
      view.dispatch({
        changes: { from: 0, to: currentDoc.length, insert: content },
      });
      lastExternalContentRef.current = content;
    }
  }, [content]);

  // Push parsed LaTeX diagnostics into editor
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const totalLines = view.state.doc.lines;
    const diagnostics: Diagnostic[] = [];

    for (const entry of logs) {
      if (!entry.line) continue;
      if (entry.severity === 'warning' && /^(Overfull|Underfull)\s+\\hbox/.test(entry.message)) {
        continue;
      }
      if (entry.file && !filePath.endsWith(entry.file) && entry.file !== filePath) {
        continue;
      }
      const clampedLine = Math.max(1, Math.min(entry.line, totalLines));
      const lineObj = view.state.doc.line(clampedLine);
      diagnostics.push({
        from: lineObj.from,
        to: lineObj.to,
        severity: entry.severity === 'error' ? 'error' : 'warning',
        message: entry.message,
      });
    }

    view.dispatch(setDiagnostics(view.state, diagnostics));
  }, [logs, filePath]);

  // Handle SyncTeX / error line jump + flash animation
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !jumpRequest) return;

    const totalLines = view.state.doc.lines;
    const startLine = Math.max(1, Math.min(jumpRequest.line, totalLines));
    const endLine = jumpRequest.endLine
      ? Math.max(startLine, Math.min(jumpRequest.endLine, totalLines))
      : startLine;

    const lineObj = view.state.doc.line(startLine);

    view.dispatch({
      selection: { anchor: lineObj.from },
      effects: [
        EditorView.scrollIntoView(lineObj.from, { y: 'center' }),
        setHighlightLinesEffect.of({ startLine, endLine }),
      ],
    });
    view.focus();

    if (highlightTimeoutRef.current) {
      window.clearTimeout(highlightTimeoutRef.current);
    }
    highlightTimeoutRef.current = window.setTimeout(() => {
      viewRef.current?.dispatch({
        effects: setHighlightLinesEffect.of(null),
      });
    }, 1900);
  }, [jumpRequest]);

  return (
    <div className="relative h-full w-full flex flex-col bg-[#111318] overflow-hidden">
      <div className="h-8 px-3 border-b border-white/8 bg-[#151821] flex items-center justify-between text-xs shrink-0">
        <span className="font-mono text-slate-300 truncate">{filePath}</span>
        <span className="text-[11px] text-slate-500">
          {shortcutLabel('S')} собрать · {shortcutLabel('J')} в PDF
        </span>
      </div>
      <div ref={hostRef} className="flex-1 min-h-0 overflow-hidden" />

      {/* Floating Smart Plot Action Bar when user highlights a function or ODE in LaTeX */}
      {detectedSelection && (
        <div
          onMouseDown={(e) => e.preventDefault()}
          className="absolute bottom-3 right-3 z-30 max-w-[92%] px-3 py-2 rounded-xl bg-[#161a26]/95 border border-emerald-500/45 shadow-2xl backdrop-blur flex flex-wrap items-center gap-2 text-xs"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {detectedSelection.parsed.kind === 'ode' ? (
              <Activity className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            ) : (
              <FunctionSquare className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            )}
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                detectedSelection.parsed.kind === 'ode'
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'bg-sky-500/20 text-sky-300'
              }`}
            >
              {detectedSelection.parsed.kind === 'ode'
                ? `ОДУ ${detectedSelection.parsed.order}-го пор.`
                : 'Функция'}
            </span>
            <span className="font-mono text-[11px] text-slate-200 truncate max-w-[180px]">
              {detectedSelection.parsed.kind === 'ode'
                ? `${formatDerivativeName(detectedSelection.parsed.order)} = ${detectedSelection.parsed.rhsExpr}`
                : detectedSelection.parsed.expr}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                onQuickPlotSelection?.(detectedSelection);
                setDetectedSelection(null);
              }}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold shadow-sm transition-colors"
            >
              <Sparkles className="w-3 h-3" />
              <span>График ниже</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenStudioWithSelection?.(detectedSelection);
                setDetectedSelection(null);
              }}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-white/8 hover:bg-white/15 text-slate-200 text-[11px] border border-white/10 transition-colors"
            >
              <SlidersHorizontal className="w-3 h-3" />
              <span>Настроить</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
});
