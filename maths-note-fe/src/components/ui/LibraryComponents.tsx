import React, { useState } from 'react';
import { NotebookCard } from './NotebookCard';
import { SidebarItem } from './SidebarItem';
import { EmptyState } from './EmptyState';
import { LibButton } from './LibButton';
import { Modal } from './Modal';
import { DropdownMenu } from './DropdownMenu';
import { formatRelativeTime, formatFullDate } from '@/lib/dateUtils';
import { useCanvasThumbnail } from '@/lib/thumbnailCache';
import { Folder, MoreHorizontal, Edit2, Trash2, Heart, Check, X } from 'lucide-react';

export interface TrashItemRowProps {
    type: 'notebook' | 'folder';
    name: string;
    deletedAt?: string | null;
    thumbnail?: string | null;
    onRestore: () => Promise<void>;
    onPermanentDelete: () => void;
}

export const TrashItemRow: React.FC<TrashItemRowProps> = ({
    type,
    name,
    deletedAt,
    thumbnail,
    onRestore,
    onPermanentDelete,
}) => {
    return (
        <div className="flex items-center justify-between p-3 rounded-[var(--lib-radius-md)] border border-[var(--lib-border)] bg-[var(--lib-bg-surface)] lib-motion">
            <div className="flex items-center gap-3 overflow-hidden min-w-0">
                {type === 'folder' ? (
                    <div className="w-10 h-8 rounded-[var(--lib-radius-sm)] bg-[var(--lib-bg-raised)] flex items-center justify-center text-[var(--lib-text-secondary)] shrink-0">
                        <Folder size={16} strokeWidth={1.5} />
                    </div>
                ) : (
                    <div className="w-10 h-8 rounded-[var(--lib-radius-sm)] border border-[var(--lib-border)] overflow-hidden shrink-0 bg-[var(--lib-paper)]">
                        {thumbnail ? (
                            <img
                                src={thumbnail}
                                alt={name}
                                className="w-full h-full object-cover light:invert-[0.93] light:hue-rotate-180"
                            />
                        ) : (
                            <div className="w-full h-full lib-cover-grid" />
                        )}
                    </div>
                )}

                <div className="overflow-hidden min-w-0">
                    <h4 className="text-sm font-medium text-[var(--lib-text-primary)] truncate">{name}</h4>
                    <p
                        className="text-xs text-[var(--lib-text-secondary)] truncate"
                        title={formatFullDate(deletedAt)}
                    >
                        {formatRelativeTime(deletedAt)}
                    </p>
                </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 ml-3">
                <LibButton variant="secondary" size="sm" onClick={onRestore}>
                    Restore
                </LibButton>
                <LibButton variant="danger" size="sm" onClick={onPermanentDelete}>
                    Delete permanently
                </LibButton>
            </div>
        </div>
    );
};

export interface NotebookRowProps {
    canvasId?: string;
    name: string;
    folderName?: string;
    onFolderClick?: () => void;
    updatedAt?: string | null;
    thumbnail?: string | null;
    hasThumbnail?: boolean;
    thumbnailVersion?: string | null;
    isFavorite?: boolean;
    onToggleFavorite?: () => void;
    onClick: () => void;
    onRename: (newName: string) => Promise<void>;
    onMove?: () => void;
    onDelete: () => Promise<void>;
}

export const NotebookRow: React.FC<NotebookRowProps> = ({
    canvasId,
    name,
    folderName,
    onFolderClick,
    updatedAt,
    thumbnail,
    hasThumbnail,
    thumbnailVersion,
    isFavorite = false,
    onToggleFavorite,
    onClick,
    onRename,
    onMove,
    onDelete,
}) => {
    const [isRenaming, setIsRenaming] = useState(false);
    const [renameValue, setRenameValue] = useState(name);
    const { containerRef, src: thumbnailSrc } = useCanvasThumbnail(canvasId, {
        inlineThumbnail: thumbnail,
        hasThumbnail,
        thumbnailVersion,
    });

    const handleSaveRename = async () => {
        if (!renameValue.trim() || renameValue.trim() === name) {
            setIsRenaming(false);
            setRenameValue(name);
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
                setRenameValue(name);
            },
        },
        ...(onMove
            ? [
                  {
                      label: 'Move to folder',
                      icon: <Folder size={13} strokeWidth={1.5} />,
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

    return (
        <div
            onClick={onClick}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
                if (e.target === e.currentTarget && e.key === 'Enter') onClick();
            }}
            className="group flex items-center justify-between p-2.5 rounded-[var(--lib-radius-md)] border border-transparent hover:border-[var(--lib-border)] hover:bg-[var(--lib-bg-surface)] cursor-pointer select-none lib-motion outline-none focus-visible:ring-2 focus-visible:ring-[var(--lib-accent-ring)]"
        >
            <div className="flex items-center gap-3 overflow-hidden min-w-0 flex-1">
                <div
                    ref={containerRef}
                    className="w-10 h-8 rounded-[var(--lib-radius-sm)] border border-[var(--lib-border)] overflow-hidden shrink-0 bg-[var(--lib-paper)]"
                >
                    {thumbnailSrc ? (
                        <img
                            src={thumbnailSrc}
                            alt={name}
                            className="w-full h-full object-cover light:invert-[0.93] light:hue-rotate-180"
                        />
                    ) : (
                        <div className="w-full h-full lib-cover-grid" />
                    )}
                </div>

                <div className="overflow-hidden min-w-0 flex-1">
                    {isRenaming ? (
                        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                            <input
                                type="text"
                                value={renameValue}
                                onChange={(e) => setRenameValue(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') void handleSaveRename();
                                    if (e.key === 'Escape') setIsRenaming(false);
                                }}
                                autoFocus
                                className="h-7 text-xs font-medium px-2 rounded-[var(--lib-radius-sm)] border border-[var(--lib-accent)] bg-[var(--lib-bg-surface)] text-[var(--lib-text-primary)] outline-none max-w-[240px] w-full"
                            />
                            <button
                                type="button"
                                onClick={() => void handleSaveRename()}
                                className="p-1 text-[var(--lib-accent)] hover:opacity-80 cursor-pointer border-none bg-transparent"
                                aria-label="Save name"
                            >
                                <Check size={13} strokeWidth={1.5} />
                            </button>
                            <button
                                type="button"
                                onClick={() => setIsRenaming(false)}
                                className="p-1 text-[var(--lib-text-secondary)] hover:text-[var(--lib-text-primary)] cursor-pointer border-none bg-transparent"
                                aria-label="Cancel rename"
                            >
                                <X size={13} strokeWidth={1.5} />
                            </button>
                        </div>
                    ) : (
                        <>
                            <h4 className="text-sm font-medium text-[var(--lib-text-primary)] truncate">{name}</h4>
                            {folderName && (
                                <button
                                    type="button"
                                    aria-label={`In folder ${folderName}`}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        onFolderClick?.();
                                    }}
                                    className="text-[11px] text-[var(--lib-text-secondary)] hover:text-[var(--lib-text-primary)] hover:underline inline-flex items-center gap-1 max-w-full cursor-pointer bg-transparent border-none p-0 outline-none focus-visible:ring-1 focus-visible:ring-[var(--lib-accent-ring)] rounded-[var(--lib-radius-sm)]"
                                >
                                    <Folder size={11} strokeWidth={1.5} className="shrink-0" />
                                    <span className="truncate">{folderName}</span>
                                </button>
                            )}
                        </>
                    )}
                </div>
            </div>

            <div className="flex items-center gap-2 sm:gap-3 shrink-0 ml-3" onClick={(e) => e.stopPropagation()}>
                <span
                    className="text-xs text-[var(--lib-text-secondary)] hidden sm:inline mr-1"
                    title={formatFullDate(updatedAt)}
                >
                    {formatRelativeTime(updatedAt)}
                </span>

                {onToggleFavorite && (
                    <button
                        type="button"
                        onClick={() => onToggleFavorite()}
                        aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                        title={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                        className={`p-1 rounded-[var(--lib-radius-sm)] cursor-pointer border-none bg-transparent outline-none focus-visible:ring-1 focus-visible:ring-[var(--lib-accent-ring)] ${
                            isFavorite
                                ? 'text-rose-500'
                                : 'text-[var(--lib-text-secondary)] hover:text-rose-500'
                        }`}
                    >
                        <Heart size={14} className={isFavorite ? 'fill-rose-500' : ''} />
                    </button>
                )}

                <DropdownMenu
                    trigger={
                        <button
                            type="button"
                            aria-label="Notebook options"
                            className="p-1 rounded-[var(--lib-radius-sm)] text-[var(--lib-text-secondary)] hover:text-[var(--lib-text-primary)] hover:bg-[var(--lib-bg-raised)] cursor-pointer border-none bg-transparent outline-none focus-visible:ring-1 focus-visible:ring-[var(--lib-accent-ring)]"
                        >
                            <MoreHorizontal size={15} strokeWidth={1.5} />
                        </button>
                    }
                    items={menuItems}
                />
            </div>
        </div>
    );
};

export { NotebookCard, SidebarItem, EmptyState, LibButton, Modal, DropdownMenu };
