import React from 'react';
import {
    BookOpen,
    Folder as FolderIcon,
    Trash2,
    Search,
    LayoutGrid,
    List as ListIcon,
    Sun,
    Moon,
    Plus,
    FilePlus,
    FolderPlus,
    ChevronDown,
    Heart,
    X,
    Clock
} from 'lucide-react';
import { Menu, Tooltip } from '@mantine/core';
import { Wordmark } from '@/components/ui/Wordmark';
import { AuthManager } from '@/components/AuthManager';
import type { User } from '@supabase/supabase-js';
import type { Folder } from '@/lib/canvasesApi';

export type LibraryView = 'library' | 'recent' | 'favorites' | 'trash' | 'folder';

export interface FloatingNavbarProps {
    searchQuery: string;
    onSearchChange: (query: string) => void;
    currentView: LibraryView;
    onNavigateView: (view: 'library' | 'recent' | 'favorites' | 'trash') => void;
    currentFolder?: Folder | null;
    folders?: Folder[];
    libraryCount?: number;
    recentCount?: number;
    favoritesCount?: number;
    trashCount?: number;
    onSelectFolder?: (folderId: string | null) => void;
    viewMode: 'grid' | 'list';
    onToggleViewMode: () => void;
    onCreateCanvas: () => void;
    onCreateFolder: () => void;
    user?: User | null;
    clearHistory?: () => Promise<void>;
    colorScheme: 'light' | 'dark';
    onToggleColorScheme: () => void;
}

export const FloatingNavbar: React.FC<FloatingNavbarProps> = ({
    searchQuery,
    onSearchChange,
    currentView,
    onNavigateView,
    currentFolder = null,
    folders = [],
    libraryCount,
    recentCount,
    favoritesCount,
    trashCount,
    onSelectFolder,
    viewMode,
    onToggleViewMode,
    onCreateCanvas,
    onCreateFolder,
    user = null,
    clearHistory = async () => {},
    colorScheme,
    onToggleColorScheme
}) => {
    const viewLabel =
        currentView === 'recent'
            ? 'Recent'
            : currentView === 'favorites'
              ? 'Favourites'
              : currentView === 'trash'
                ? 'Trash'
                : currentView === 'folder'
                  ? currentFolder?.name || 'Folder'
                  : 'Library';
    return (
        <header className="sticky top-4 sm:top-5 z-40 w-full max-w-[1440px] mx-auto px-4 sm:px-8 pointer-events-none transition-all">
            <div className="pointer-events-auto w-full rounded-full bg-white/80 dark:bg-[#121215]/80 backdrop-blur-2xl border border-black/[0.05] dark:border-white/[0.08] shadow-[0_12px_40px_-8px_rgba(0,0,0,0.06),0_1px_3px_rgba(0,0,0,0.03)] dark:shadow-[0_16px_50px_-8px_rgba(0,0,0,0.6),0_1px_3px_rgba(255,255,255,0.04)] px-4 py-2 sm:px-5 sm:py-2.5 flex items-center justify-between gap-4 sm:gap-6 md:gap-8 transition-all">
                {/* Left Section: Logo & Library Dropdown */}
                <div className="flex items-center gap-3 sm:gap-4 shrink-0">
                    {currentView === 'library' ? (
                        <div className="flex items-center select-none pl-1 sm:pl-2">
                            <Wordmark size="md" />
                        </div>
                    ) : (
                        <button
                            type="button"
                            onClick={() => onNavigateView('library')}
                            className="group flex items-center select-none pl-1 sm:pl-2 bg-transparent border-none cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--lib-accent-ring)] rounded-lg"
                            aria-label="Back to Library"
                        >
                            <Wordmark size="md" className="group-hover:opacity-90 transition-opacity" />
                        </button>
                    )}

                    {/* Library Dropdown / Breadcrumbs */}
                    <Menu position="bottom-start" shadow="lg" radius="md">
                        <Menu.Target>
                            <button
                                type="button"
                                className="h-9 px-3.5 rounded-full bg-white dark:bg-stone-900 border border-stone-200/70 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700 flex items-center gap-2 text-xs font-semibold text-stone-750 dark:text-stone-200 hover:text-stone-950 dark:hover:text-white transition-all cursor-pointer shadow-[0_1px_2px_rgba(0,0,0,0.02)] select-none outline-none focus-visible:ring-2 focus-visible:ring-[var(--lib-accent-ring)]"
                                aria-label="Library Navigation Menu"
                            >
                                <BookOpen size={14} className="text-[var(--lib-text-secondary)] shrink-0" />
                                <span className="max-w-[120px] sm:max-w-[160px] truncate">
                                    {viewLabel}
                                </span>
                                <ChevronDown size={12} className="text-[var(--lib-text-secondary)] shrink-0 ml-0.5" />
                            </button>
                        </Menu.Target>
                        <Menu.Dropdown className="bg-white/95 dark:bg-[#16161a]/95 border border-stone-200/80 dark:border-white/[0.08] backdrop-blur-md p-2 rounded-2xl shadow-2xl z-50 min-w-[220px]">
                            <Menu.Item
                                leftSection={<BookOpen size={14} />}
                                onClick={() => onNavigateView('library')}
                                className={`text-xs font-semibold rounded-xl p-2 ${currentView === 'library' ? 'bg-stone-100 dark:bg-stone-800 font-bold text-stone-950 dark:text-white' : ''}`}
                            >
                                <div className="flex items-center justify-between w-full">
                                    <span>Library</span>
                                    {libraryCount !== undefined && (
                                        <span className="text-[11px] text-[var(--lib-text-secondary)] ml-2">({libraryCount})</span>
                                    )}
                                </div>
                            </Menu.Item>

                            <Menu.Item
                                leftSection={<Clock size={14} />}
                                onClick={() => onNavigateView('recent')}
                                className={`text-xs font-semibold rounded-xl p-2 ${currentView === 'recent' ? 'bg-stone-100 dark:bg-stone-800 font-bold text-stone-950 dark:text-white' : ''}`}
                            >
                                <div className="flex items-center justify-between w-full">
                                    <span>Recent</span>
                                    {recentCount !== undefined && (
                                        <span className="text-[11px] text-[var(--lib-text-secondary)] ml-2">({recentCount})</span>
                                    )}
                                </div>
                            </Menu.Item>

                            <Menu.Item
                                leftSection={<Heart size={14} />}
                                onClick={() => onNavigateView('favorites')}
                                className={`text-xs font-semibold rounded-xl p-2 ${currentView === 'favorites' ? 'bg-stone-100 dark:bg-stone-800 font-bold text-stone-950 dark:text-white' : ''}`}
                            >
                                <div className="flex items-center justify-between w-full">
                                    <span>Favourites</span>
                                    {favoritesCount !== undefined && (
                                        <span className="text-[11px] text-[var(--lib-text-secondary)] ml-2">({favoritesCount})</span>
                                    )}
                                </div>
                            </Menu.Item>

                            <Menu.Item
                                leftSection={<Trash2 size={14} />}
                                onClick={() => onNavigateView('trash')}
                                className={`text-xs font-semibold rounded-xl text-red-500 hover:text-red-600 p-2 ${currentView === 'trash' ? 'bg-red-50 dark:bg-red-950/20' : ''}`}
                            >
                                <div className="flex items-center justify-between w-full">
                                    <span>Trash</span>
                                    {trashCount !== undefined && (
                                        <span className="text-[11px] text-[var(--lib-text-secondary)] ml-2">({trashCount})</span>
                                    )}
                                </div>
                            </Menu.Item>

                            {folders.length > 0 && (
                                <>
                                    <Menu.Divider className="my-1.5 border-stone-100 dark:border-stone-800" />
                                    <Menu.Label className="text-[11px] uppercase font-bold tracking-wider text-[var(--lib-text-secondary)] px-2 py-1">Folders</Menu.Label>
                                    {folders.map(f => (
                                        <Menu.Item
                                            key={f.id}
                                            leftSection={<FolderIcon size={14} className="text-[var(--lib-accent)] shrink-0" />}
                                            onClick={() => onSelectFolder?.(f.id)}
                                            className={`text-xs rounded-xl p-2 ${currentFolder?.id === f.id ? 'font-bold bg-stone-100 dark:bg-stone-800 text-[var(--lib-accent)]' : 'text-stone-700 dark:text-stone-300'}`}
                                        >
                                            <span className="truncate max-w-[170px] block">{f.name}</span>
                                        </Menu.Item>
                                    ))}
                                </>
                            )}
                        </Menu.Dropdown>
                    </Menu>
                </div>

                {/* Center Section: Inset Search Bar (Ultra-Low Opacity Frosted Glass) */}
                <div className="flex-1 max-w-2xl mx-1 sm:mx-4 md:mx-6 relative flex items-center h-9 rounded-full bg-black/[0.015] hover:bg-black/[0.025] dark:bg-white/[0.02] dark:hover:bg-white/[0.035] backdrop-blur-md border border-black/[0.04] dark:border-white/[0.05] focus-within:bg-white/50 dark:focus-within:bg-white/[0.05] focus-within:border-amber-500/30 focus-within:ring-2 focus-within:ring-amber-500/10 transition-all pl-4 pr-1">
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => onSearchChange(e.target.value)}
                        placeholder="Search notebooks"
                        aria-label="Search notebooks"
                        className="w-full bg-transparent border-none outline-none text-[11px] sm:text-[11.5px] text-[var(--lib-text-primary)] placeholder:text-[var(--lib-text-secondary)] font-normal tracking-[0.01em] mr-2"
                    />
                    {searchQuery ? (
                        <button
                            type="button"
                            onClick={() => onSearchChange('')}
                            className="w-7 h-7 rounded-full text-[var(--lib-text-secondary)] hover:text-[var(--lib-text-primary)] flex items-center justify-center cursor-pointer transition-colors shrink-0 outline-none focus-visible:ring-2 focus-visible:ring-[var(--lib-accent-ring)]"
                            title="Clear search"
                            aria-label="Clear search"
                        >
                            <X size={13} />
                        </button>
                    ) : (
                        <div
                            className="w-7 h-7 rounded-full bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 flex items-center justify-center shrink-0 shadow-xs select-none"
                            title="Search"
                        >
                            <Search size={13} strokeWidth={2.5} />
                        </div>
                    )}
                </div>

                {/* Right Section: View Mode, Favorites, Theme, + New, Profile */}
                <div className="flex items-center gap-2 sm:gap-2.5 md:gap-3 shrink-0">
                    {/* View Mode Toggle */}
                    <Tooltip label={viewMode === 'grid' ? 'Switch to list view' : 'Switch to grid view'}>
                        <button
                            type="button"
                            onClick={onToggleViewMode}
                            className="w-9 h-9 rounded-full bg-white dark:bg-stone-900 border border-stone-200/70 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700 flex items-center justify-center text-[var(--lib-text-secondary)] hover:text-[var(--lib-text-primary)] transition-all shadow-[0_1px_2px_rgba(0,0,0,0.02)] active:scale-95 cursor-pointer select-none outline-none focus-visible:ring-2 focus-visible:ring-[var(--lib-accent-ring)]"
                            aria-label={viewMode === 'grid' ? 'Switch to list view' : 'Switch to grid view'}
                        >
                            {viewMode === 'grid' ? <ListIcon size={15} /> : <LayoutGrid size={15} />}
                        </button>
                    </Tooltip>

                    {/* Favourites View Link */}
                    <Tooltip label="Favourites">
                        <button
                            type="button"
                            onClick={() => onNavigateView('favorites')}
                            className={`w-9 h-9 rounded-full border transition-all shadow-[0_1px_2px_rgba(0,0,0,0.02)] active:scale-95 cursor-pointer select-none flex items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-[var(--lib-accent-ring)] ${
                                currentView === 'favorites'
                                    ? 'bg-[var(--lib-accent-subtle)] border-[var(--lib-accent)]/40 text-[var(--lib-accent)]'
                                    : 'bg-white dark:bg-stone-900 border-stone-200/70 dark:border-stone-800 text-[var(--lib-text-secondary)] hover:text-[var(--lib-text-primary)] hover:border-stone-300 dark:hover:border-stone-700'
                            }`}
                            aria-label="Open Favourites"
                            aria-current={currentView === 'favorites' ? 'page' : undefined}
                        >
                            <Heart size={15} className={currentView === 'favorites' ? 'fill-[var(--lib-accent)] text-[var(--lib-accent)]' : ''} />
                        </button>
                    </Tooltip>

                    {/* Theme Toggle */}
                    <Tooltip label={colorScheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}>
                        <button
                            type="button"
                            onClick={onToggleColorScheme}
                            className="w-9 h-9 rounded-full bg-white dark:bg-stone-900 border border-stone-200/70 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700 flex items-center justify-center text-[var(--lib-text-secondary)] hover:text-[var(--lib-text-primary)] transition-all shadow-[0_1px_2px_rgba(0,0,0,0.02)] active:scale-95 cursor-pointer select-none outline-none focus-visible:ring-2 focus-visible:ring-[var(--lib-accent-ring)]"
                            aria-label={colorScheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                        >
                            {colorScheme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
                        </button>
                    </Tooltip>

                    {/* + New Button with Menu */}
                    <Menu position="bottom-end" shadow="lg" radius="md">
                        <Menu.Target>
                            <button
                                type="button"
                                className="h-9 px-4 rounded-full bg-[var(--lib-accent)] hover:bg-[var(--lib-accent-hover)] text-[var(--lib-on-accent)] font-bold text-xs flex items-center gap-1.5 shadow-xs active:scale-95 transition-all cursor-pointer border-none outline-none focus-visible:ring-2 focus-visible:ring-[var(--lib-accent-ring)] select-none shrink-0"
                                aria-label="Create new notebook or folder"
                            >
                                <Plus size={14} strokeWidth={2.5} />
                                <span>New</span>
                                <ChevronDown size={11} className="opacity-80 -ml-0.5" />
                            </button>
                        </Menu.Target>
                        <Menu.Dropdown className="bg-white/95 dark:bg-[#16161a]/95 border border-stone-200/80 dark:border-white/[0.08] backdrop-blur-md p-2 rounded-2xl shadow-2xl z-50 min-w-[180px]">
                            <Menu.Item
                                leftSection={<FilePlus size={15} className="text-[var(--lib-accent)]" />}
                                onClick={onCreateCanvas}
                                className="text-xs font-semibold rounded-xl p-2.5"
                            >
                                New Notebook
                            </Menu.Item>
                            <Menu.Item
                                leftSection={<FolderPlus size={15} className="text-[var(--lib-accent)]" />}
                                onClick={onCreateFolder}
                                className="text-xs font-semibold rounded-xl p-2.5"
                            >
                                New Folder
                            </Menu.Item>
                        </Menu.Dropdown>
                    </Menu>

                    {/* Profile Capsule (AuthManager with pillTrigger) */}
                    <AuthManager
                        user={user}
                        clearHistory={clearHistory}
                        pillTrigger={true}
                    />
                </div>
            </div>
        </header>
    );
};
