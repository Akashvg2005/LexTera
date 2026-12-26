"use client";

import type { ProjectNode } from "@lextera/shared";
import { FileText, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

interface QuickSwitcherProps {
  open: boolean;
  nodes: ProjectNode[];
  onClose: () => void;
  onSelect: (nodeId: string) => void;
}

export function QuickSwitcher({
  open,
  nodes,
  onClose,
  onSelect,
}: QuickSwitcherProps) {
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);

  const files = useMemo(() => {
    const textFiles = nodes.filter(
      (n) => n.kind === "file" && n.contentType === "text",
    );
    const q = query.trim().toLowerCase();
    if (!q) return textFiles;
    return textFiles.filter((f) => f.path.toLowerCase().includes(q));
  }, [nodes, query]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIdx(0);
    }
  }, [open]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quick file switcher"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 pt-24 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2.5 dark:border-slate-800">
          <Search className="h-4 w-4 text-slate-400" aria-hidden="true" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                onClose();
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIdx((i) => Math.min(files.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter") {
                const picked = files[activeIdx];
                if (picked) {
                  onSelect(picked.id);
                  onClose();
                }
              }
            }}
            placeholder="Jump to file..."
            className="w-full bg-transparent text-sm text-slate-900 focus:outline-none dark:text-white"
          />
          <kbd className="rounded border border-slate-300 px-1.5 py-0.5 text-[10px] text-slate-500 dark:border-slate-700">
            Esc
          </kbd>
        </div>

        <ul className="max-h-72 overflow-y-auto p-1.5">
          {files.length === 0 ? (
            <li className="px-3 py-6 text-center text-xs text-slate-500">
              No matching text files.
            </li>
          ) : (
            files.map((file, idx) => (
              <li key={file.id}>
                <button
                  type="button"
                  onClick={() => {
                    onSelect(file.id);
                    onClose();
                  }}
                  className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-mono ${
                    idx === activeIdx
                      ? "bg-indigo-600 text-white"
                      : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                  }`}
                >
                  <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{file.path}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
}
