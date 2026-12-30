import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { DictOfVars } from '@/types';
import type { HistoryEntry } from '@/hooks/useSolveHistory';
import { ErrorBoundary } from './ErrorBoundary';

interface HistorySidebarProps {
    isOpen: boolean;
    onClose: () => void;
    dictOfVars: DictOfVars;
    history: HistoryEntry[];
    showAllNotebooks?: boolean;
    onToggleShowAllNotebooks?: (show: boolean) => void;
    onSelectEntry: (entry: HistoryEntry) => void;
    onClearHistory: () => void;
    onDeleteEntry: (id: string) => void;
    getHistoryEntryImage: (id: string) => Promise<string>;
}

export function HistorySidebar(props: HistorySidebarProps) {
    return (
        <div
            className={`absolute top-[calc(4.5rem+env(safe-area-inset-top))] left-[calc(1.25rem+env(safe-area-inset-left))] w-80 max-h-[calc(100vh-10.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] bg-white/95 dark:bg-[#16161a]/95 border border-stone-200/80 dark:border-white/[0.08] p-4 z-sidebar text-[var(--lib-text-primary)] shadow-2xl backdrop-blur-md rounded-2xl flex flex-col transition-all duration-300 origin-top-left ${props.isOpen ? 'opacity-100 scale-100 pointer-events-auto' : 'opacity-0 scale-95 pointer-events-none'}`}
            onWheel={(e) => e.stopPropagation()}
        >
            <ErrorBoundary name="History Sidebar" onReset={props.onClose}>
                <HistorySidebarInner {...props} />
            </ErrorBoundary>
        </div>
    );
}

function HistorySidebarInner({
    dictOfVars,
    history,
    showAllNotebooks = false,
    onToggleShowAllNotebooks,
    onSelectEntry,
    onClearHistory,
    onDeleteEntry,
    getHistoryEntryImage
}: Omit<HistorySidebarProps, 'isOpen' | 'onClose'>) {
    const [confirmClear, setConfirmClear] = useState(false);
    const varEntries = Object.entries(dictOfVars);

    return (
        <div className="flex-1 flex flex-col gap-3.5 overflow-hidden min-h-0">
            {/* Variable Memory — compact when empty, chips when populated */}
            <div className="shrink-0 flex flex-col max-h-[26%] overflow-hidden">
                <div className="flex items-center justify-between mb-1.5">
                    <h3 className="text-xs font-semibold text-[var(--lib-text-secondary)]">
                        Variables
                    </h3>
                    {varEntries.length > 0 && (
                        <span className="text-[11px] text-[var(--lib-text-secondary)] tabular-nums">
                            {varEntries.length}
                        </span>
                    )}
                </div>
                {varEntries.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 overflow-y-auto pr-1 py-0.5 scrollbar-thin">
                        {varEntries.map(([name, value]) => (
                            <div
                                key={name}
                                className="flex items-center gap-1.5 bg-stone-100 dark:bg-white/[0.05] border border-stone-200/70 dark:border-white/[0.07] px-2.5 py-1 rounded-lg text-xs"
                            >
                                <span className="font-mono font-semibold text-[var(--lib-text-primary)]">{name}</span>
                                <span className="text-[var(--lib-text-secondary)]">=</span>
                                <span className="font-mono text-[var(--lib-text-primary)]">{value}</span>
                            </div>
                        ))}
                    </div>
                ) : (
                    <p className="text-xs text-[var(--lib-text-secondary)]">
                        Draw <span className="font-mono">x = 5</span> to assign a variable.
                    </p>
                )}
            </div>

            {/* Solve History */}
            <div className="flex-1 flex flex-col min-h-0 overflow-hidden border-t border-stone-200/70 dark:border-white/[0.07] pt-3">
                <div className="flex items-center justify-between gap-2 mb-2.5 shrink-0">
                    <h3 className="text-xs font-semibold text-[var(--lib-text-secondary)] whitespace-nowrap">
                        History
                    </h3>

                    <div className="flex items-center gap-2 shrink-0">
                        {onToggleShowAllNotebooks && (
                            <div className="flex items-center bg-stone-100 dark:bg-white/[0.05] p-0.5 rounded-lg border border-stone-200/60 dark:border-white/[0.07]">
                                <button
                                    onClick={() => onToggleShowAllNotebooks(false)}
                                    className={`px-2 py-0.5 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer border-none ${
                                        !showAllNotebooks
                                            ? 'bg-white dark:bg-white/[0.12] text-[var(--lib-text-primary)] shadow-xs'
                                            : 'bg-transparent text-[var(--lib-text-secondary)] hover:text-[var(--lib-text-primary)]'
                                    }`}
                                    title="Show solves in this notebook"
                                >
                                    This note
                                </button>
                                <button
                                    onClick={() => onToggleShowAllNotebooks(true)}
                                    className={`px-2 py-0.5 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer border-none ${
                                        showAllNotebooks
                                            ? 'bg-white dark:bg-white/[0.12] text-[var(--lib-text-primary)] shadow-xs'
                                            : 'bg-transparent text-[var(--lib-text-secondary)] hover:text-[var(--lib-text-primary)]'
                                    }`}
                                    title="Show solves across all notebooks"
                                >
                                    All
                                </button>
                            </div>
                        )}

                        {history.length > 0 && !confirmClear && (
                            <button
                                onClick={() => setConfirmClear(true)}
                                className="text-[11px] font-medium text-[var(--lib-text-secondary)] hover:text-red-500 dark:hover:text-red-400 transition-colors cursor-pointer whitespace-nowrap"
                                aria-label="Clear solve history entries"
                            >
                                Clear
                            </button>
                        )}
                    </div>
                </div>

                {confirmClear && (
                    <div className="flex items-center justify-between bg-red-50 dark:bg-red-950/30 border border-red-200/60 dark:border-red-900/40 px-2.5 py-1.5 rounded-xl mb-2 shrink-0">
                        <span className="text-[11px] font-medium text-red-700 dark:text-red-300">
                            Clear all history?
                        </span>
                        <div className="flex gap-1.5">
                            <button
                                onClick={() => {
                                    onClearHistory();
                                    setConfirmClear(false);
                                }}
                                className="cursor-pointer text-[11px] font-semibold bg-red-600 hover:bg-red-500 text-white px-2 py-0.5 rounded-md"
                                aria-label="Confirm clear all solve history"
                            >
                                Clear
                            </button>
                            <button
                                onClick={() => setConfirmClear(false)}
                                className="cursor-pointer text-[11px] font-medium bg-stone-200/70 hover:bg-stone-200 dark:bg-white/10 dark:hover:bg-white/15 text-[var(--lib-text-primary)] px-2 py-0.5 rounded-md"
                                aria-label="Cancel clear solve history"
                            >
                                Cancel
                            </button>
                        </div>
                    </div>
                )}

                <div className="flex-1 overflow-y-auto overscroll-contain pr-1 flex flex-col gap-1.5 scrollbar-thin">
                    {history.length > 0 ? (
                        history.map((entry) => (
                            <div
                                key={entry.id}
                                role="button"
                                tabIndex={0}
                                onClick={async () => {
                                    const fullEntry = { ...entry };
                                    const hasElements = Array.isArray(entry.elements) && entry.elements.length > 0;
                                    const hasStrokes = Array.isArray(entry.strokes) && entry.strokes.length > 0;
                                    if (!hasElements && !hasStrokes && !entry.canvasImage) {
                                        fullEntry.canvasImage = await getHistoryEntryImage(entry.id);
                                    }
                                    onSelectEntry(fullEntry);
                                }}
                                onKeyDown={async (e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        const fullEntry = { ...entry };
                                        const hasElements = Array.isArray(entry.elements) && entry.elements.length > 0;
                                        const hasStrokes = Array.isArray(entry.strokes) && entry.strokes.length > 0;
                                        if (!hasElements && !hasStrokes && !entry.canvasImage) {
                                            fullEntry.canvasImage = await getHistoryEntryImage(entry.id);
                                        }
                                        onSelectEntry(fullEntry);
                                    }
                                }}
                                aria-label={`Load history entry: ${entry.results[0]?.solutions[0]?.expression || 'Equation'} = ${entry.results[0]?.solutions[0]?.answer || '?'}`}
                                className="group relative flex items-center gap-3 bg-stone-50/80 dark:bg-white/[0.03] hover:bg-stone-100 dark:hover:bg-white/[0.06] border border-stone-200/60 dark:border-white/[0.06] hover:border-stone-300 dark:hover:border-white/[0.12] p-2 rounded-xl cursor-pointer transition-colors shrink-0"
                            >
                                <div className="w-11 h-11 bg-white dark:bg-black/60 rounded-lg overflow-hidden border border-stone-200/70 dark:border-white/[0.06] flex items-center justify-center shrink-0">
                                    {entry.canvasThumbnail ? (
                                        <img src={entry.canvasThumbnail} alt="Thumbnail" className="w-full h-full object-contain" />
                                    ) : (
                                        <div className="w-full h-full bg-stone-100 dark:bg-white/[0.04]" />
                                    )}
                                </div>
                                <div className="flex-1 min-w-0 pr-6">
                                    <p className="text-xs font-semibold text-[var(--lib-text-primary)] truncate">
                                        {entry.results[0]?.solutions[0]?.expression || 'Equation'}
                                    </p>
                                    <p className="text-[11px] text-[var(--lib-text-secondary)] font-mono mt-0.5 truncate">
                                        = {entry.results[0]?.solutions[0]?.answer || '?'}
                                    </p>
                                </div>

                                <button
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        onDeleteEntry(entry.id);
                                    }}
                                    className="absolute right-2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity p-1 text-[var(--lib-text-secondary)] hover:text-red-500 dark:hover:text-red-400 cursor-pointer"
                                    title="Delete entry"
                                    aria-label="Delete history entry"
                                >
                                    <Trash2 size={13} />
                                </button>
                            </div>
                        ))
                    ) : (
                        <p className="text-xs text-[var(--lib-text-secondary)] py-1">
                            {showAllNotebooks
                                ? 'No solve history across your notebooks yet.'
                                : 'Solve an equation on this canvas to see it here.'}
                        </p>
                    )}
                </div>
            </div>
        </div>
    );
}
