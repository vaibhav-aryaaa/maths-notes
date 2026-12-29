import React, { useState } from 'react';
import { MoreHorizontal, Edit2, FolderInput, Trash2, Check, X, Heart, Folder } from 'lucide-react';
import { DropdownMenu } from './DropdownMenu';
import { formatRelativeTime, formatFullDate } from '@/lib/dateUtils';
import { useCanvasThumbnail } from '@/lib/thumbnailCache';
import type { CanvasMetadata } from '@/lib/canvasesApi';

export interface NotebookCardProps {
    canvas: CanvasMetadata;
    folderName?: string;
    onFolderClick?: () => void;
    isFavorite?: boolean;
    onToggleFavorite?: () => void;
    onClick: () => void | Promise<void>;
    onRename: (newName: string) => Promise<void>;
    onMove?: () => void;
    onDelete: () => Promise<void>;
}

export const NotebookCard: React.FC<NotebookCardProps> = ({
    canvas,
    folderName,
    onFolderClick,
    isFavorite = false,
    onToggleFavorite,
    onClick,
    onRename,
    onMove,
    onDelete,
}) => {
    const [isRenaming, setIsRenaming] = useState(false);
    const [renameValue, setRenameValue] = useState(canvas.name);
    const { containerRef, src: thumbnailSrc } = useCanvasThumbnail(canvas.id, {
        inlineThumbnail: canvas.thumbnail,
        hasThumbnail: canvas.has_thumbnail,
        thumbnailVersion: canvas.thumbnail_version || canvas.content_updated_at || canvas.updated_at,
    });

    const handleSaveRename = async () => {
        if (!renameValue.trim() || renameValue.trim() === canvas.name) {
            setIsRenaming(false);
            setRenameValue(canvas.name);
            return;
        }
        await onRename(renameValue.trim());
        setIsRenaming(false);
    };

    const menuItems = [
        ...(onToggleFavorite
            ? [
                  {
                      label: isFavorite ? 'Unstar Notebook' : 'Star Notebook',
                      icon: <Heart size={13} strokeWidth={1.5} className={isFavorite ? 'fill-rose-500 text-rose-500' : ''} />,
                      onClick: () => onToggleFavorite(),
                  },
              ]
            : []),
        {
            label: 'Rename',
            icon: <Edit2 size={13} strokeWidth={1.5} />,
            onClick: () => {
                setIsRenaming(true);
                setRenameValue(canvas.name);
            },
        },
        ...(onMove
            ? [
                  {
                      label: 'Move to folder',
                      icon: <FolderInput size={13} strokeWidth={1.5} />,
                      onClick: () => onMove(),
                  },
              ]
            : []),
        {
            label: 'Delete',
            icon: <Trash2 size={13} strokeWidth={1.5} />,
            onClick: () => onDelete(),
            danger: true,
        },
    ];

    const handleOpen = () => {
        const coverEl = containerRef.current;
        if (coverEl) {
            coverEl.style.viewTransitionName = 'notebook-paper';
        }
        Promise.resolve(onClick()).finally(() => {
            if (coverEl) {
                coverEl.style.viewTransitionName = '';
            }
        });
    };

    return (
        <div
            onClick={handleOpen}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
                if (e.target === e.currentTarget && e.key === 'Enter') handleOpen();
            }}
            className="group relative flex flex-col text-left cursor-pointer select-none outline-none focus-visible:ring-2 focus-visible:ring-[var(--lib-accent-ring)] rounded-[var(--lib-radius-md)] transition-transform duration-150 active:scale-[0.985]"
        >
            {/* Cover Surface (Frameless GoodNotes style on paper background) */}
            <div
                ref={containerRef}
                className="relative aspect-[4/3] w-full rounded-[var(--lib-radius-md)] overflow-hidden border border-[var(--lib-border)] bg-[var(--lib-paper)] lib-motion group-hover:-translate-y-0.5 group-hover:shadow-[var(--lib-shadow-hover)]"
            >
                {thumbnailSrc ? (
                    <img
                        src={thumbnailSrc}
                        alt={canvas.name}
                        className="w-full h-full object-cover object-top light:invert-[0.93] light:hue-rotate-180 opacity-95 group-hover:opacity-100 lib-motion"
                    />
                ) : (
                    /* Blank notebook shows pure paper dot grid */
                    <div className="w-full h-full lib-cover-grid" />
                )}

                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent opacity-0 group-hover:opacity-100 lib-motion flex items-end p-3">
                    <span className="text-white text-xs font-semibold tracking-wide">Open notebook →</span>
                </div>

                {/* Top-right favorite & 3-dots action menu buttons */}
                <div
                    className="absolute top-2 right-2 flex items-center gap-1 z-10"
                    onClick={(e) => e.stopPropagation()}
                >
                    {onToggleFavorite && (
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onToggleFavorite();
                            }}
                            aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                            title={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                            className={`w-7 h-7 flex items-center justify-center rounded-[var(--lib-radius-sm)] bg-[var(--lib-bg-surface)]/90 backdrop-blur-xs border border-[var(--lib-border)] shadow-xs cursor-pointer lib-motion outline-none focus-visible:ring-1 focus-visible:ring-[var(--lib-accent-ring)] focus-visible:opacity-100 ${
                                isFavorite
                                    ? 'text-rose-500 opacity-100'
                                    : 'text-[var(--lib-text-secondary)] hover:text-rose-500 opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                            }`}
                        >
                            <Heart size={13} className={isFavorite ? 'fill-rose-500' : ''} />
                        </button>
                    )}
                    <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 lib-motion">
                        <DropdownMenu
                            trigger={
                                <button
                                    type="button"
                                    aria-label="Notebook options"
                                    className="w-7 h-7 flex items-center justify-center rounded-[var(--lib-radius-sm)] bg-[var(--lib-bg-surface)]/90 backdrop-blur-xs text-[var(--lib-text-secondary)] hover:text-[var(--lib-text-primary)] border border-[var(--lib-border)] shadow-xs cursor-pointer lib-motion outline-none focus-visible:ring-1 focus-visible:ring-[var(--lib-accent-ring)]"
                                >
                                    <MoreHorizontal size={14} strokeWidth={1.5} />
                                </button>
                            }
                            items={menuItems}
                        />
                    </div>
                </div>
            </div>

            {/* Title & Metadata placed cleanly beneath cover without outer box */}
            <div className="pt-2 px-0.5">
                {isRenaming ? (
                    <div
                        className="flex items-center gap-1 mt-0.5"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <input
                            type="text"
                            value={renameValue}
                            onChange={(e) => setRenameValue(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSaveRename();
                                if (e.key === 'Escape') setIsRenaming(false);
                            }}
                            autoFocus
                            className="w-full h-7 text-xs font-medium px-2 rounded-[var(--lib-radius-sm)] border border-[var(--lib-accent)] bg-[var(--lib-bg-surface)] text-[var(--lib-text-primary)] outline-none"
                        />
                        <button
                            type="button"
                            onClick={handleSaveRename}
                            className="p-1 text-[var(--lib-accent)] hover:opacity-80 cursor-pointer border-none bg-transparent"
                            aria-label="Save name"
                        >
                            <Check size={13} strokeWidth={1.5} />
                        </button>
                        <button
                            type="button"
                            onClick={() => setIsRenaming(false)}
                            className="p-1 text-[var(--lib-text-secondary)] hover:text-[var(--lib-text-primary)] cursor-pointer border-none bg-transparent outline-none focus-visible:ring-1 focus-visible:ring-[var(--lib-accent-ring)] rounded-[var(--lib-radius-sm)]"
                            aria-label="Cancel rename"
                        >
                            <X size={13} strokeWidth={1.5} />
                        </button>
                    </div>
                ) : (
                    <>
                        <h4 className="text-sm font-medium text-[var(--lib-text-primary)] truncate">
                            {canvas.name}
                        </h4>
                        {folderName && (
                            <button
                                type="button"
                                aria-label={`In folder ${folderName}`}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onFolderClick?.();
                                }}
                                className="mt-0.5 inline-flex items-center gap-1 max-w-full text-[11px] text-[var(--lib-text-secondary)] hover:text-[var(--lib-text-primary)] hover:underline cursor-pointer bg-transparent border-none p-0 outline-none focus-visible:ring-1 focus-visible:ring-[var(--lib-accent-ring)] rounded-[var(--lib-radius-sm)]"
                            >
                                <Folder size={11} strokeWidth={1.5} className="shrink-0" />
                                <span className="truncate">{folderName}</span>
                            </button>
                        )}
                        <p
                            className="text-xs text-[var(--lib-text-secondary)] mt-0.5 truncate"
                            title={formatFullDate(canvas.content_updated_at || canvas.updated_at)}
                        >
                            {formatRelativeTime(canvas.content_updated_at || canvas.updated_at)}
                        </p>
                    </>
                )}
            </div>
        </div>
    );
};
