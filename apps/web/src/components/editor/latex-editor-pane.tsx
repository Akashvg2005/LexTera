"use client";

import Editor, { type Monaco, type OnMount } from "@monaco-editor/react";
import type { Theme } from "@lextera/shared";
import type * as MonacoTypes from "monaco-editor";
import { useEffect, useRef } from "react";
import { registerLatexLanguage } from "./latex-monaco";

export interface JumpRequest {
  nodeId: string;
  line: number;
  column?: number;
  nonce: number;
}

interface LatexEditorPaneProps {
  nodeId: string;
  filePath: string;
  value: string;
  theme: Theme;
  labelsRef: React.MutableRefObject<string[]>;
  bibKeysRef: React.MutableRefObject<string[]>;
  jumpRequest: JumpRequest | null;
  onChange: (next: string) => void;
  onSaveShortcut: () => void;
  onCompileShortcut: () => void;
  onQuickOpenShortcut: () => void;
  onProjectSearchShortcut: () => void;
}

/**
 * Stateful Monaco wrapper that keeps separate models and view states (cursor,
 * scroll offset, undo/redo history) per open file tab (PRD §7.3).
 */
export function LatexEditorPane({
  nodeId,
  filePath,
  value,
  theme,
  labelsRef,
  bibKeysRef,
  jumpRequest,
  onChange,
  onSaveShortcut,
  onCompileShortcut,
  onQuickOpenShortcut,
  onProjectSearchShortcut,
}: LatexEditorPaneProps) {
  const editorRef = useRef<MonacoTypes.editor.IStandaloneCodeEditor | null>(
    null,
  );
  const monacoRef = useRef<Monaco | null>(null);
  const viewStatesRef = useRef<
    Map<string, MonacoTypes.editor.ICodeEditorViewState | null>
  >(new Map());
  const prevNodeIdRef = useRef<string | null>(null);
  const callbacksRef = useRef({
    onSaveShortcut,
    onCompileShortcut,
    onQuickOpenShortcut,
    onProjectSearchShortcut,
  });

  useEffect(() => {
    callbacksRef.current = {
      onSaveShortcut,
      onCompileShortcut,
      onQuickOpenShortcut,
      onProjectSearchShortcut,
    };
  }, [
    onCompileShortcut,
    onProjectSearchShortcut,
    onQuickOpenShortcut,
    onSaveShortcut,
  ]);

  // Save/restore view state when switching active tab.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    if (prevNodeIdRef.current && prevNodeIdRef.current !== nodeId) {
      viewStatesRef.current.set(prevNodeIdRef.current, editor.saveViewState());
      const saved = viewStatesRef.current.get(nodeId);
      if (saved) {
        requestAnimationFrame(() => editor.restoreViewState(saved));
      }
    }
    prevNodeIdRef.current = nodeId;
  }, [nodeId]);

  // Jump to line/column from outline, search results, or compile diagnostics.
  useEffect(() => {
    if (!jumpRequest || jumpRequest.nodeId !== nodeId) return;
    const editor = editorRef.current;
    if (!editor) return;
    const line = Math.max(1, jumpRequest.line);
    const column = Math.max(1, jumpRequest.column ?? 1);
    requestAnimationFrame(() => {
      editor.revealLineInCenter(line);
      editor.setPosition({ lineNumber: line, column });
      editor.focus();
    });
  }, [jumpRequest, nodeId]);

  const handleMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    prevNodeIdRef.current = nodeId;

    registerLatexLanguage(monaco, {
      labels: () => labelsRef.current,
      bibKeys: () => bibKeysRef.current,
    });

    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      callbacksRef.current.onSaveShortcut();
    });
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      callbacksRef.current.onCompileShortcut();
    });
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyP, () => {
      callbacksRef.current.onQuickOpenShortcut();
    });
    editor.addCommand(
      monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyF,
      () => {
        callbacksRef.current.onProjectSearchShortcut();
      },
    );
  };

  return (
    <Editor
      path={`lextera://${nodeId}/${filePath}`}
      language={filePath.toLowerCase().endsWith(".json") ? "json" : "latex"}
      theme={theme === "dark" ? "lextera-dark" : "lextera-light"}
      value={value}
      keepCurrentModel
      onChange={(next) => onChange(next ?? "")}
      onMount={handleMount}
      options={{
        fontSize: 13.5,
        lineHeight: 22,
        fontFamily:
          'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
        minimap: { enabled: false },
        wordWrap: "on",
        scrollBeyondLastLine: false,
        automaticLayout: true,
        tabSize: 2,
        quickSuggestions: true,
        bracketPairColorization: { enabled: true },
        accessibilitySupport: "auto",
      }}
      loading={
        <div className="flex h-full items-center justify-center text-xs text-slate-500">
          Loading Monaco editor...
        </div>
      }
    />
  );
}
