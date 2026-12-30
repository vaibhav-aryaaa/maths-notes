import { memo, useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { ErrorBoundary } from './ErrorBoundary';

declare global {
    interface Window {
        MathJax?: {
            Hub: {
                Queue: (args: unknown[]) => void;
                Config: (config: Record<string, unknown>) => void;
            };
        };
    }
}

export function renderMessageText(text: string) {
    if (!text) return null;

    // Isolate LaTeX math blocks: $$...$$, \[...\], \(...\), and $...$
    // Content inside math delimiters must NOT undergo bold splitting or character stripping.
    const mathRegex = /(\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$(?:(?!\$)[^$]+?)\$)/g;
    const segments = text.split(mathRegex);

    return segments.map((segment, segIdx) => {
        // If segment is a math delimiter block, preserve exactly as is
        if (
            (segment.startsWith('$$') && segment.endsWith('$$')) ||
            (segment.startsWith('\\[') && segment.endsWith('\\]')) ||
            (segment.startsWith('\\(') && segment.endsWith('\\)')) ||
            (segment.startsWith('$') && segment.endsWith('$') && segment.length >= 2)
        ) {
            return segment;
        }

        // Non-math text: split by **bold** markdown tokens
        const parts = segment.split(/(\*\*.*?\*\*)/g);
        return parts.map((part, partIdx) => {
            if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
                return (
                    <strong key={`bold-${segIdx}-${partIdx}`} className="font-bold">
                        {part.slice(2, -2)}
                    </strong>
                );
            }
            return part;
        });
    });
}

interface CopilotMessage {
    role: 'user' | 'ai';
    text: string;
    confidence?: number;
    latency?: number;
}

interface CopilotPanelProps {
    isOpen?: boolean;
    copilotMessages: CopilotMessage[];
    copilotInput: string;
    setCopilotInput: (val: string) => void;
    isCopilotStreaming: boolean;
    isCopilotLoading: boolean;
    sendCopilotMessage: () => void;
    onClose?: () => void;
}

const MessageItem = memo(function MessageItem({
    msg,
    isStreamingLast
}: {
    msg: CopilotMessage;
    isStreamingLast: boolean;
}) {
    const textRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (isStreamingLast || !textRef.current) return;
        const el = textRef.current;
        if (window.MathJax?.Hub) {
            try {
                window.MathJax.Hub.Queue(['Typeset', window.MathJax.Hub, el]);
            } catch (e) {
                console.error('MathJax typesetting in MessageItem failed:', e);
            }
        }
    }, [msg.text, isStreamingLast]);

    return (
        <div className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'} animate-in fade-in slide-in-from-bottom-2 duration-200`}>
            <div className={`max-w-[85%] px-4 py-2.5 rounded-3xl text-sm leading-relaxed shadow-sm ${
                msg.role === 'user'
                    ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 rounded-tr-none'
                    : 'bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-800 text-stone-850 dark:text-stone-100 rounded-tl-none'
            }`}>
                <div ref={textRef} className="whitespace-pre-wrap">
                    {renderMessageText(msg.text)}
                    {msg.role === 'ai' && isStreamingLast && (
                        <span className="inline-block w-1.5 h-4 bg-stone-900 dark:bg-white ml-0.5 animate-pulse align-middle" />
                    )}
                </div>
                
                {msg.role === 'ai' && (msg.confidence !== undefined || msg.latency !== undefined) && (
                    <div className="flex items-center gap-2 mt-1.5 pt-1.5 border-t border-stone-200/50 dark:border-stone-800 text-[10px] text-stone-500 dark:text-stone-400 font-sans font-semibold select-none">
                        {msg.confidence !== undefined && (
                            <span>{msg.confidence}% Confident</span>
                        )}
                        {msg.latency !== undefined && (
                            <span>{msg.confidence !== undefined ? '• ' : ''}{msg.latency}ms</span>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
});

export function CopilotPanel(props: CopilotPanelProps) {
    const isOpen = props.isOpen ?? true;
    return (
        <div
            aria-hidden={!isOpen}
            className={`absolute bottom-24 right-4 left-4 sm:left-auto sm:right-6 z-controls w-auto sm:w-[360px] h-[480px] sm:h-[520px] flex flex-col rounded-2xl overflow-hidden shadow-2xl border border-stone-200/80 dark:border-white/[0.08] bg-white/95 dark:bg-[#16161a]/95 backdrop-blur-md transition-all duration-250 ease-out origin-bottom-right ${
                isOpen
                    ? 'opacity-100 scale-100 translate-y-0 pointer-events-auto'
                    : 'opacity-0 scale-95 translate-y-2 pointer-events-none'
            }`}
            onWheel={(e) => e.stopPropagation()}
        >
            <ErrorBoundary name="AI Copilot" onReset={props.onClose}>
                <CopilotPanelInner {...props} />
            </ErrorBoundary>
        </div>
    );
}

function CopilotPanelInner({
    copilotMessages,
    copilotInput,
    setCopilotInput,
    isCopilotStreaming,
    isCopilotLoading,
    sendCopilotMessage,
    onClose
}: CopilotPanelProps) {
    const chatEndRef = useRef<HTMLDivElement>(null);
    const chatContainerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [copilotMessages, isCopilotLoading]);

    useEffect(() => {
        if (!chatContainerRef.current) return;
        const containerEl = chatContainerRef.current;

        const typeset = () => {
            if (window.MathJax?.Hub) {
                try {
                    window.MathJax.Hub.Queue(['Typeset', window.MathJax.Hub, containerEl]);
                } catch (e) {
                    console.error('MathJax typesetting in CopilotPanel failed:', e);
                }
            }
        };

        const timer = setTimeout(typeset, 60);

        let retryTimer: ReturnType<typeof setTimeout> | null = null;
        if (!window.MathJax?.Hub) {
            retryTimer = setTimeout(typeset, 600);
        }

        return () => {
            clearTimeout(timer);
            if (retryTimer) clearTimeout(retryTimer);
        };
    }, [copilotMessages, isCopilotStreaming]);

    return (
        <div className="flex-1 flex flex-col overflow-hidden h-full relative">
            {/* Slim Header Bar - Hidden in welcome state */}
            {copilotMessages.length > 1 && (
                <div className="flex items-center justify-between px-4 py-3 border-b border-stone-200/70 dark:border-white/[0.07] shrink-0">
                    <div className="flex items-center gap-2.5 select-none">
                        <div className="w-6 h-6 rounded-full bg-amber-500/15 border border-amber-500/35 flex items-center justify-center">
                            <div className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                        </div>
                        <span className="text-[var(--lib-text-primary)] font-semibold text-sm tracking-tight">Vector</span>
                    </div>
                    {onClose && (
                        <button
                            onClick={onClose}
                            className="p-1.5 rounded-lg text-[var(--lib-text-secondary)] hover:text-[var(--lib-text-primary)] hover:bg-stone-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                            aria-label="Close Copilot Panel"
                        >
                            <X size={15} />
                        </button>
                    )}
                </div>
            )}

            {/* Absolute close button when header bar is hidden (welcome state) */}
            {copilotMessages.length <= 1 && onClose && (
                <button
                    onClick={onClose}
                    className="absolute top-3.5 right-3.5 p-1.5 rounded-lg text-[var(--lib-text-secondary)] hover:text-[var(--lib-text-primary)] hover:bg-stone-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer z-50"
                    aria-label="Close Copilot Panel"
                >
                    <X size={15} />
                </button>
            )}

            {/* Chat Messages / Empty State */}
            <div ref={chatContainerRef} className="flex-1 overflow-y-auto overscroll-contain px-4 pb-4 pt-4 flex flex-col gap-3.5 scrollbar-thin">
                {copilotMessages.length <= 1 ? (
                    <div className="flex-1 flex flex-col items-center justify-center py-8 select-none my-auto">
                        <div className="relative w-14 h-14 mb-4 flex items-center justify-center">
                            <div className="absolute inset-0 rounded-full bg-amber-500/20 blur-lg" />
                            <div className="relative w-12 h-12 rounded-full bg-amber-500/15 border border-amber-500/35 flex items-center justify-center">
                                <div className="w-5 h-5 rounded-full bg-amber-500 shadow-sm shadow-amber-500/40" />
                            </div>
                        </div>
                        <p className="text-[var(--lib-text-primary)] font-bold text-base tracking-tight mb-1.5">Vector</p>
                        <p className="text-center text-[var(--lib-text-secondary)] text-xs leading-relaxed px-6 max-w-[260px]">
                            {copilotMessages[0]?.text || 'Ask about any equation, step, or concept on your canvas.'}
                        </p>
                    </div>
                ) : (
                    copilotMessages.slice(1).map((msg, i) => {
                        const actualIdx = i + 1;
                        const isStreamingLast = msg.role === 'ai' && actualIdx === copilotMessages.length - 1 && isCopilotStreaming;
                        return (
                            <MessageItem
                                key={actualIdx}
                                msg={msg}
                                isStreamingLast={isStreamingLast}
                            />
                        );
                    })
                )}
                {isCopilotLoading && (
                    <div className="flex justify-start animate-fade-in">
                        <div className="bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-800 px-4 py-2.5 rounded-3xl rounded-tl-none flex gap-1.5 items-center shadow-sm">
                            <div className="w-1.5 h-1.5 rounded-full bg-stone-400 dark:bg-gray-500 animate-bounce" style={{ animationDelay: '0ms' }} />
                            <div className="w-1.5 h-1.5 rounded-full bg-stone-400 dark:bg-gray-500 animate-bounce" style={{ animationDelay: '150ms' }} />
                            <div className="w-1.5 h-1.5 rounded-full bg-stone-400 dark:bg-gray-500 animate-bounce" style={{ animationDelay: '300ms' }} />
                        </div>
                    </div>
                )}
                <div ref={chatEndRef} />
            </div>

            {/* Input Bar */}
            <div className="px-3.5 pb-3.5 pt-2">
                <div className="flex items-center gap-2 bg-stone-50 dark:bg-white/[0.04] border border-stone-200/70 dark:border-white/[0.08] rounded-xl px-3.5 py-2 focus-within:border-amber-500/60 focus-within:ring-2 focus-within:ring-amber-500/15 transition-all">
                    <input
                        type="text"
                        value={copilotInput}
                        onChange={(e) => setCopilotInput(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                e.preventDefault();
                                sendCopilotMessage();
                            }
                        }}
                        placeholder="Ask about your canvas..."
                        className="flex-1 bg-transparent text-sm text-stone-800 dark:text-stone-200 placeholder-stone-400 dark:placeholder-stone-500 outline-none font-sans no-focus-outline"
                        aria-label="Ask a question about the canvas workspace"
                    />
                    <button
                        onClick={sendCopilotMessage}
                        disabled={isCopilotLoading || !copilotInput.trim()}
                        className="w-8 h-8 rounded-full bg-stone-950 dark:bg-stone-200 hover:bg-stone-800 dark:hover:bg-stone-300 text-white dark:text-stone-950 flex items-center justify-center disabled:opacity-30 hover:scale-105 active:scale-95 transition-all flex-shrink-0 cursor-pointer"
                        aria-label="Send message to AI Copilot"
                    >
                        <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" className="text-white dark:text-stone-950">
                            <line x1="12" y1="19" x2="12" y2="5"></line>
                            <polyline points="5 12 12 5 19 12"></polyline>
                        </svg>
                    </button>
                </div>
            </div>
        </div>
    );
}
