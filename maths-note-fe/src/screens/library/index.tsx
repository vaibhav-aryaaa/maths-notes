import { useState, useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { 
    Folder as FolderIcon, 
    Trash2, 
    Edit2, 
    ArrowLeft, 
    MoreVertical, 
    AlertCircle, 
    Check, 
    X
} from 'lucide-react';
import { 
    Modal, 
    TextInput, 
    Menu, 
    useMantineColorScheme 
} from '@mantine/core';
import { SolveIQLoader } from '@/components/ui/SolveIQLoader';
import { notifications } from '@mantine/notifications';
import { 
    type Folder, 
    type CanvasMetadata,
} from '@/lib/canvasesApi';
import { useLibraryData } from '@/lib/LibraryDataContext';
import { runViewTransition } from '@/lib/viewTransition';
import { useSolveHistory } from '@/hooks/useSolveHistory';
import { useAuth } from '@/lib/AuthProvider';
import { formatRelativeTime, formatFullDate } from '@/lib/dateUtils';
import { FolderFloat } from '@/components/FolderFloat';
import { FloatingNavbar, type LibraryView } from '@/components/FloatingNavbar';
import {
    NotebookCard,
    NotebookRow,
    TrashItemRow,
    EmptyState,
    LibButton,
} from '@/components/ui/LibraryComponents';

export default function LibraryScreen() {
    const navigate = useNavigate();
    const location = useLocation();
    const { folderId: routeFolderId } = useParams<{ folderId?: string }>();
    const { colorScheme, toggleColorScheme } = useMantineColorScheme();
    const { clearHistory } = useSolveHistory();
    const { user, status } = useAuth();
    const {
        folders,
        canvases,
        status: dataStatus,
        isSlow,
        refreshError,
        refresh,
        createFolder: storeCreateFolder,
        renameFolder: storeRenameFolder,
        trashFolder: storeTrashFolder,
        createCanvas: storeCreateCanvas,
        renameCanvas: storeRenameCanvas,
        moveCanvas: storeMoveCanvas,
        toggleFavorite: storeToggleFavorite,
        trashCanvas: storeTrashCanvas,
        trashData,
        trashStatus,
        refreshTrash,
        restoreFolder: storeRestoreFolder,
        restoreCanvas: storeRestoreCanvas,
        permanentlyDeleteFolder: storePermanentlyDeleteFolder,
        permanentlyDeleteCanvas: storePermanentlyDeleteCanvas,
    } = useLibraryData();

    // Active route view
    const currentFolderId = routeFolderId || null;
    const currentView: LibraryView = currentFolderId
        ? 'folder'
        : location.pathname.endsWith('/recent')
          ? 'recent'
          : location.pathname.endsWith('/favorites')
            ? 'favorites'
            : location.pathname.endsWith('/trash')
              ? 'trash'
              : 'library';

    // View layout
    const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
    const [searchQuery, setSearchQuery] = useState('');
    const [prevPathname, setPrevPathname] = useState(location.pathname);
    if (prevPathname !== location.pathname) {
        setPrevPathname(location.pathname);
        if (searchQuery) {
            setSearchQuery('');
        }
    }
    const [mountTime] = useState(() => Date.now());
    const RECENT_DAYS = 30;

    const toggleFavorite = (canvasId: string, e?: React.MouseEvent) => {
        if (e) e.stopPropagation();
        void storeToggleFavorite(canvasId);
    };

    const isTouchDevice = useMemo(() => {
        return typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0);
    }, []);

    // Modal / Action states
    const [createFolderModalOpen, setCreateFolderModalOpen] = useState(false);
    const [newFolderName, setNewFolderName] = useState('');
    const [createFolderError, setCreateFolderError] = useState<string | null>(null);
    const [createCanvasModalOpen, setCreateCanvasModalOpen] = useState(false);
    const [newCanvasName, setNewCanvasName] = useState('');
    const [createCanvasError, setCreateCanvasError] = useState<string | null>(null);
    const [movingCanvas, setMovingCanvas] = useState<CanvasMetadata | null>(null);

    // Inline folder renaming
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editingName, setEditingName] = useState('');

    const didMountRefreshRef = useRef(false);

    // 1. Auth Gate: Redirect to landing page only when truly signed out
    useEffect(() => {
        if (status === 'signedOut') {
            navigate('/', { replace: true });
        }
    }, [status, navigate]);

    // Silent background refresh once on mount when signed in (deduplicated by store)
    useEffect(() => {
        if (didMountRefreshRef.current) return;
        if (status === 'signedIn' && user) {
            didMountRefreshRef.current = true;
            void refresh();
        }
    }, [status, user, refresh]);

    // Refresh trash every time /library/trash opens
    useEffect(() => {
        if (currentView === 'trash' && user && status === 'signedIn') {
            void refreshTrash();
        }
    }, [currentView, user, status, refreshTrash]);

    // Find current folder metadata for breadcrumb
    const currentFolder = useMemo(() => {
        if (!currentFolderId) return null;
        return folders.find(f => f.id === currentFolderId) || null;
    }, [folders, currentFolderId]);

    const isSearching = Boolean(searchQuery.trim());

    // Derived counts for the header view switcher
    const unfiledCanvasesCount = useMemo(
        () => canvases.filter(c => !c.folder_id).length,
        [canvases]
    );
    const recentCanvasesCount = useMemo(() => {
        const cutoff = mountTime - RECENT_DAYS * 24 * 60 * 60 * 1000;
        return canvases.filter(c => {
            const ts = c.content_updated_at || c.updated_at;
            return Boolean(ts && new Date(ts).getTime() >= cutoff);
        }).length;
    }, [canvases, mountTime]);
    const favoritesCanvasesCount = useMemo(
        () => canvases.filter(c => Boolean(c.is_favorite)).length,
        [canvases]
    );

    // Filter items by view or global search
    const filteredFolders = useMemo(() => {
        if (isSearching) {
            const q = searchQuery.trim().toLowerCase();
            return folders.filter(f => f.name.toLowerCase().includes(q));
        }
        if (currentView !== 'library') return [];
        return folders;
    }, [folders, currentView, isSearching, searchQuery]);

    const filteredCanvases = useMemo(() => {
        if (isSearching) {
            const q = searchQuery.trim().toLowerCase();
            return canvases.filter(c => c.name.toLowerCase().includes(q));
        }
        if (currentView === 'folder' && currentFolderId) {
            return canvases.filter(c => c.folder_id === currentFolderId);
        }
        if (currentView === 'recent') {
            const cutoff = mountTime - RECENT_DAYS * 24 * 60 * 60 * 1000;
            return canvases.filter(c => {
                const ts = c.content_updated_at || c.updated_at;
                return Boolean(ts && new Date(ts).getTime() >= cutoff);
            });
        }
        if (currentView === 'favorites') {
            return canvases.filter(c => Boolean(c.is_favorite));
        }
        // 'library' root view: only unfiled notebooks (folder_id == null)
        return canvases.filter(c => !c.folder_id);
    }, [canvases, currentView, currentFolderId, isSearching, searchQuery, mountTime]);

    const displayedCanvases = useMemo(() => {
        return [...filteredCanvases].sort((a, b) => {
            const tsA = a.content_updated_at || a.updated_at;
            const tsB = b.content_updated_at || b.updated_at;
            const tA = tsA ? new Date(tsA).getTime() : 0;
            const tB = tsB ? new Date(tsB).getTime() : 0;
            return tB - tA;
        });
    }, [filteredCanvases]);

    // Handlers
    const handleCreateFolder = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newFolderName.trim()) return;
        setCreateFolderError(null);
        try {
            const folder = await storeCreateFolder(newFolderName.trim());
            setNewFolderName('');
            setCreateFolderModalOpen(false);
            notifications.show({
                title: 'Folder created',
                message: `Created "${folder.name}"`,
                color: 'amber',
            });
        } catch (err: any) {
            const isLimit = err?.response?.status === 409;
            const detail =
                err?.response?.data?.detail ||
                (isLimit ? "You've reached the limit of 20 folders. Delete some to continue." : err?.message || 'Error occurred');
            setCreateFolderError(detail);
            notifications.show({
                title: isLimit ? 'Folder limit reached' : 'Failed to create folder',
                message: detail,
                color: 'red',
            });
        }
    };

    const handleCreateCanvas = async (e: React.FormEvent) => {
        e.preventDefault();
        const name = newCanvasName.trim() || 'Untitled Notebook';
        setCreateCanvasError(null);
        try {
            const newCanvas = await storeCreateCanvas({
                name,
                folder_id: currentFolderId,
            });
            setCreateCanvasModalOpen(false);
            setNewCanvasName('');
            runViewTransition(() => navigate(`/canvas/${newCanvas.id}`));
        } catch (err: any) {
            const isLimit = err?.response?.status === 409;
            const detail =
                err?.response?.data?.detail ||
                (isLimit ? "You've reached the limit of 200 notebooks. Delete some to continue." : err?.message || 'Error occurred');
            setCreateCanvasError(detail);
            notifications.show({
                title: isLimit ? 'Notebook limit reached' : 'Failed to create notebook',
                message: detail,
                color: 'red',
            });
        }
    };

    const handleStartFolderRename = (id: string, currentName: string, e?: React.MouseEvent) => {
        if (e) e.stopPropagation();
        setEditingId(id);
        setEditingName(currentName);
    };

    const handleSaveFolderRename = async (id: string) => {
        if (!editingName.trim()) {
            setEditingId(null);
            return;
        }
        try {
            await storeRenameFolder(id, editingName.trim());
            notifications.show({
                title: 'Renamed',
                message: `Saved as "${editingName.trim()}"`,
                color: 'amber',
            });
        } catch (err: any) {
            notifications.show({
                title: 'Rename failed',
                message: err.message || 'Could not update name',
                color: 'red',
            });
        } finally {
            setEditingId(null);
        }
    };

    const handleRenameCanvas = async (id: string, newName: string) => {
        try {
            await storeRenameCanvas(id, newName);
            notifications.show({
                title: 'Renamed',
                message: `Saved as "${newName}"`,
                color: 'amber',
            });
        } catch (err: any) {
            notifications.show({
                title: 'Rename failed',
                message: err.message || 'Could not update name',
                color: 'red',
            });
        }
    };

    const handleMoveCanvas = async (targetFolderId: string | null) => {
        if (!movingCanvas) return;
        try {
            await storeMoveCanvas(movingCanvas.id, targetFolderId);
            const targetName = targetFolderId
                ? folders.find(f => f.id === targetFolderId)?.name || 'folder'
                : 'Root Library';
            notifications.show({
                title: 'Notebook moved',
                message: `Moved "${movingCanvas.name}" to ${targetName}.`,
                color: 'amber',
            });
            setMovingCanvas(null);
        } catch (err: any) {
            notifications.show({
                title: 'Move failed',
                message: err.message || 'Could not move notebook',
                color: 'red',
            });
        }
    };

    const handleDeleteFolder = async (folder: Folder, e?: React.MouseEvent) => {
        if (e) e.stopPropagation();
        try {
            await storeTrashFolder(folder.id);
            notifications.show({
                title: 'Folder moved to trash',
                message: `"${folder.name}" moved to trash. Any notebooks inside are moved to root.`,
                color: 'amber',
            });
        } catch (err: any) {
            notifications.show({
                title: 'Delete failed',
                message: err.message || 'Could not delete folder',
                color: 'red',
            });
        }
    };

    const handleDeleteCanvas = async (canvas: CanvasMetadata, e?: React.MouseEvent) => {
        if (e) e.stopPropagation();
        try {
            await storeTrashCanvas(canvas.id);
            notifications.show({
                title: 'Notebook moved to trash',
                message: `"${canvas.name}" was moved to trash.`,
                color: 'amber',
            });
        } catch (err: any) {
            notifications.show({
                title: 'Delete failed',
                message: err.message || 'Could not delete notebook',
                color: 'red',
            });
        }
    };

    // Trash actions
    const handleRestoreFolder = async (folderId: string) => {
        try {
            await storeRestoreFolder(folderId);
            notifications.show({
                title: 'Folder restored',
                message: 'Folder has been restored to your library.',
                color: 'amber',
            });
        } catch (err: any) {
            notifications.show({
                title: 'Restore failed',
                message: err.message || 'Could not restore folder',
                color: 'red',
            });
        }
    };

    const handleRestoreCanvas = async (canvasId: string) => {
        try {
            await storeRestoreCanvas(canvasId);
            notifications.show({
                title: 'Notebook restored',
                message: 'Notebook has been restored to your library.',
                color: 'amber',
            });
        } catch (err: any) {
            notifications.show({
                title: 'Restore failed',
                message: err.message || 'Could not restore notebook',
                color: 'red',
            });
        }
    };

    const handlePermanentDeleteFolder = async (folderId: string) => {
        try {
            await storePermanentlyDeleteFolder(folderId);
            notifications.show({
                title: 'Folder deleted forever',
                message: 'Folder was permanently removed.',
                color: 'red',
            });
        } catch (err: any) {
            notifications.show({
                title: 'Delete failed',
                message: err.message || 'Could not permanently delete folder',
                color: 'red',
            });
        }
    };

    const handlePermanentDeleteCanvas = async (canvasId: string) => {
        try {
            await storePermanentlyDeleteCanvas(canvasId);
            notifications.show({
                title: 'Notebook deleted forever',
                message: 'Notebook was permanently deleted.',
                color: 'red',
            });
        } catch (err: any) {
            notifications.show({
                title: 'Delete failed',
                message: err.message || 'Could not permanently delete notebook',
                color: 'red',
            });
        }
    };

    if (status === 'loading' || status === 'unverified') {
        return (
            <div className="min-h-screen bg-slate-50 dark:bg-[#0c0c0e] text-slate-900 dark:text-stone-100 flex flex-col font-sans animate-pulse">
                <div className="h-14 border-b border-stone-200 dark:border-stone-800 bg-white/50 dark:bg-[#121214]/50 px-6 flex items-center justify-between">
                    <div className="h-5 w-24 bg-stone-300 dark:bg-stone-800 rounded" />
                    <div className="h-8 w-64 bg-stone-200 dark:bg-stone-800 rounded" />
                </div>
                <div className="flex-1 flex max-w-7xl mx-auto w-full p-6 gap-8">
                    <div className="w-56 hidden md:flex flex-col gap-3">
                        <div className="h-9 w-full bg-stone-300 dark:bg-stone-800 rounded-lg" />
                        <div className="h-4 w-28 bg-stone-200 dark:bg-stone-800/80 rounded mt-4" />
                        <div className="h-6 w-full bg-stone-200 dark:bg-stone-800/60 rounded" />
                        <div className="h-6 w-full bg-stone-200 dark:bg-stone-800/60 rounded" />
                    </div>
                    <div className="flex-1 flex flex-col gap-6">
                        <div className="h-8 w-40 bg-stone-300 dark:bg-stone-800 rounded" />
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6">
                            {[...Array(6)].map((_, i) => (
                                <div key={i} className="flex flex-col gap-2">
                                    <div className="aspect-[4/3] w-full rounded-xl bg-stone-200 dark:bg-stone-800/80 border border-stone-300/40 dark:border-stone-700/40" />
                                    <div className="h-4 w-3/4 bg-stone-200 dark:bg-stone-800 rounded" />
                                    <div className="h-3 w-1/2 bg-stone-200/70 dark:bg-stone-800/50 rounded" />
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-slate-50 dark:bg-[#0c0c0e] text-slate-900 dark:text-stone-100 flex flex-col font-sans transition-colors duration-200">
            {/* Minimal Floating Glassmorphic Stadium Navbar */}
            <FloatingNavbar
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                currentView={currentView}
                onNavigateView={(view) => {
                    if (view === 'library') navigate('/library');
                    else navigate(`/library/${view}`);
                }}
                currentFolder={currentFolder}
                folders={folders}
                libraryCount={unfiledCanvasesCount}
                recentCount={recentCanvasesCount}
                favoritesCount={favoritesCanvasesCount}
                trashCount={trashStatus === 'idle' ? undefined : trashData.folders.length + trashData.canvases.length}
                onSelectFolder={(fId) => navigate(fId ? `/library/folder/${fId}` : '/library')}
                viewMode={viewMode}
                onToggleViewMode={() => setViewMode(prev => prev === 'grid' ? 'list' : 'grid')}
                onCreateCanvas={() => setCreateCanvasModalOpen(true)}
                onCreateFolder={() => setCreateFolderModalOpen(true)}
                user={user}
                clearHistory={clearHistory}
                colorScheme={colorScheme === 'dark' ? 'dark' : 'light'}
                onToggleColorScheme={() => toggleColorScheme()}
            />

            {/* Main Library Container */}
            <main key={location.pathname} className="lib-view-enter flex-1 max-w-[1440px] w-full mx-auto p-4 sm:p-8 flex flex-col gap-6 pt-5">
                {/* Trash Header */}
                {currentView === 'trash' && (
                    <div className="flex items-center justify-between pb-3 border-b border-stone-200 dark:border-stone-800">
                        <div className="flex items-center gap-2">
                            <Trash2 size={18} className="text-red-500" />
                            <h1 className="text-base font-bold text-stone-900 dark:text-white m-0">Trash</h1>
                            <span className="text-xs text-[var(--lib-text-secondary)]">({trashData.folders.length + trashData.canvases.length} items)</span>
                        </div>
                        <button
                            onClick={() => navigate('/library')}
                            className="text-xs font-semibold text-[var(--lib-text-primary)] hover:underline cursor-pointer bg-transparent border-none outline-none focus-visible:ring-2 focus-visible:ring-[var(--lib-accent-ring)] rounded"
                        >
                            Back to Library
                        </button>
                    </div>
                )}

                {/* Folder Breadcrumb */}
                {currentFolder && currentView === 'folder' && (
                    <nav aria-label="Breadcrumb" className="flex items-center justify-between pb-2 border-b border-stone-200/60 dark:border-stone-800/60">
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() => navigate('/library')}
                                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--lib-text-secondary)] hover:text-[var(--lib-text-primary)] hover:underline transition-colors cursor-pointer bg-transparent border-none p-0 outline-none focus-visible:ring-2 focus-visible:ring-[var(--lib-accent-ring)] rounded"
                            >
                                <ArrowLeft size={14} />
                                <span>Library</span>
                            </button>
                            <span className="text-[var(--lib-text-secondary)]">/</span>
                            <div className="flex items-center gap-1.5 font-semibold text-sm text-[var(--lib-text-primary)]">
                                <FolderIcon size={16} />
                                <span>{currentFolder.name}</span>
                            </div>
                        </div>
                    </nav>
                )}

                {/* Cached refresh failure banner */}
                {refreshError && dataStatus === 'ready' && (
                    <div className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-300 text-xs">
                        <span>Couldn&apos;t refresh. Showing saved list.</span>
                        <button
                            type="button"
                            onClick={() => void refresh()}
                            className="font-semibold underline hover:opacity-80 cursor-pointer bg-transparent border-none p-0 text-inherit"
                        >
                            Try again
                        </button>
                    </div>
                )}

                {/* Content View */}
                {currentView !== 'trash' ? (
                    dataStatus === 'loading' || dataStatus === 'idle' ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 animate-pulse" data-testid="library-skeleton">
                            {[...Array(6)].map((_, i) => (
                                <div key={i} className="flex flex-col gap-2">
                                    <div className="aspect-[4/3] w-full rounded-xl bg-stone-200 dark:bg-stone-800/80 border border-stone-300/40 dark:border-stone-700/40" />
                                    <div className="h-4 w-3/4 bg-stone-200 dark:bg-stone-800 rounded" />
                                    <div className="h-3 w-1/2 bg-stone-200/70 dark:bg-stone-800/50 rounded" />
                                </div>
                            ))}
                        </div>
                    ) : dataStatus === 'error' ? (
                        <div className="flex flex-col items-center justify-center p-12 border border-dashed border-red-300 dark:border-red-900/50 rounded-3xl bg-white/50 dark:bg-[#121214]/50 text-center" role="alert">
                            <div className="p-4 rounded-full bg-red-500/10 text-red-500 mb-3">
                                <AlertCircle size={28} />
                            </div>
                            <h3 className="text-base font-bold text-stone-900 dark:text-white mb-1">
                                Couldn&apos;t load your library
                            </h3>
                            <p className="text-xs text-[var(--lib-text-secondary)] max-w-sm mb-4">
                                The server may be waking up or unreachable. Please try again.
                            </p>
                            <LibButton
                                variant="primary"
                                size="sm"
                                onClick={() => void refresh()}
                            >
                                Try again
                            </LibButton>
                        </div>
                    ) : currentFolderId && !currentFolder && !isSearching ? (
                        <div className="flex flex-col items-center justify-center p-12 border border-dashed border-stone-300 dark:border-stone-800 rounded-3xl bg-white/50 dark:bg-[#121214]/50 text-center">
                            <div className="p-4 rounded-full bg-stone-500/10 text-stone-500 mb-3">
                                <FolderIcon size={28} />
                            </div>
                            <h3 className="text-base font-bold text-stone-900 dark:text-white mb-1">
                                Folder not found
                            </h3>
                            <p className="text-xs text-[var(--lib-text-secondary)] max-w-sm mb-4">
                                This folder may have been deleted or the link is incorrect.
                            </p>
                            <LibButton
                                variant="primary"
                                size="sm"
                                leftIcon={<ArrowLeft size={15} />}
                                onClick={() => navigate('/library')}
                            >
                                Back to Library
                            </LibButton>
                        </div>
                    ) : (
                        <div className="flex flex-col gap-6">
                            {/* Folders Section (Shown at root Library or during global search) */}
                            {(currentView === 'library' || isSearching) && filteredFolders.length > 0 && (
                                <section>
                                    <h2 className="text-sm font-semibold text-[var(--lib-text-secondary)] mb-3 flex items-baseline gap-1.5">
                                        <span>Folders</span>
                                        <span className="text-xs font-normal opacity-75">{filteredFolders.length}</span>
                                    </h2>
                                    {viewMode === 'grid' ? (
                                        <div className="flex flex-wrap gap-x-8 sm:gap-x-10 gap-y-12 pt-6 pb-4 items-start">
                                            {filteredFolders.map(folder => {
                                                const folderCanvases = canvases.filter(c => c.folder_id === folder.id);
                                                const floatItems = folderCanvases.length > 0
                                                    ? [
                                                        ...folderCanvases.slice(0, 4).map(c => ({ label: c.name, value: c.id })),
                                                        ...(folderCanvases.length > 4 ? [{ label: `+${folderCanvases.length - 4} more →`, value: '__open_folder__' }] : [])
                                                      ]
                                                    : [{ label: '+ New Note', value: '__new_note__' }];

                                                return (
                                                    <div key={folder.id} className="relative flex justify-center py-1">
                                                        {editingId === folder.id ? (
                                                            <div className="w-full max-w-[175px] p-3 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#141416] flex items-center gap-1.5 shadow-sm">
                                                                <TextInput
                                                                    value={editingName}
                                                                    onChange={(e) => setEditingName(e.target.value)}
                                                                    onKeyDown={(e) => {
                                                                        if (e.key === 'Enter') handleSaveFolderRename(folder.id);
                                                                        if (e.key === 'Escape') setEditingId(null);
                                                                    }}
                                                                    size="xs"
                                                                    autoFocus
                                                                    classNames={{ input: 'h-7 text-xs rounded-lg' }}
                                                                    className="flex-1"
                                                                />
                                                                <button 
                                                                    onClick={() => handleSaveFolderRename(folder.id)}
                                                                    className="p-1 text-[var(--lib-accent)] hover:text-[var(--lib-accent-hover)] cursor-pointer bg-transparent border-none"
                                                                    aria-label="Confirm rename"
                                                                >
                                                                    <Check size={14} />
                                                                </button>
                                                                <button 
                                                                    onClick={() => setEditingId(null)}
                                                                    className="p-1 text-[var(--lib-text-secondary)] hover:text-[var(--lib-text-primary)] cursor-pointer bg-transparent border-none"
                                                                    aria-label="Cancel rename"
                                                                >
                                                                    <X size={14} />
                                                                </button>
                                                            </div>
                                                        ) : (
                                                            <FolderFloat
                                                                label={folder.name}
                                                                sublabel={`${folderCanvases.length} ${folderCanvases.length === 1 ? 'notebook' : 'notebooks'}`}
                                                                items={floatItems}
                                                                trigger={isTouchDevice ? 'click' : 'hover'}
                                                                width={175}
                                                                height={165}
                                                                radius={16}
                                                                spread={135}
                                                                lift={22}
                                                                onFolderClick={() => navigate(`/library/folder/${folder.id}`)}
                                                                onSelect={(value) => {
                                                                    if (value === '__open_folder__' || value === '__new_note__') {
                                                                        navigate(`/library/folder/${folder.id}`);
                                                                    } else {
                                                                        void runViewTransition(() => navigate(`/canvas/${value}`));
                                                                    }
                                                                }}
                                                                folderColor={colorScheme === 'dark' ? '#1c1c1f' : '#e7e5e4'}
                                                                frontColor={colorScheme === 'dark' ? '#26262b' : '#f5f3ef'}
                                                                paperColor={colorScheme === 'dark' ? '#2f2f36' : '#ffffff'}
                                                                itemColor={colorScheme === 'dark' ? '#202024' : '#ffffff'}
                                                                itemTextColor={colorScheme === 'dark' ? '#EDEDED' : '#1C1917'}
                                                                labelColor={colorScheme === 'dark' ? '#FFFFFF' : '#1C1917'}
                                                                actionsMenu={
                                                                    <Menu position="right-start" offset={8} shadow="lg" radius="md" withinPortal>
                                                                        <Menu.Target>
                                                                            <button
                                                                                type="button"
                                                                                onClick={(e) => e.stopPropagation()}
                                                                                className="w-6 h-6 flex items-center justify-center rounded-full text-[var(--lib-text-secondary)] hover:text-[var(--lib-text-primary)] hover:bg-stone-200/60 dark:hover:bg-white/10 transition-colors border-none bg-transparent cursor-pointer outline-none focus-visible:ring-1 focus-visible:ring-[var(--lib-accent-ring)]"
                                                                                aria-label="Folder options"
                                                                            >
                                                                                <MoreVertical size={13} />
                                                                            </button>
                                                                        </Menu.Target>
                                                                        <Menu.Dropdown className="bg-white dark:bg-[#18181c] border-stone-200 dark:border-stone-800 text-xs shadow-xl z-50">
                                                                            <Menu.Item
                                                                                leftSection={<Edit2 size={13} />}
                                                                                onClick={(e) => handleStartFolderRename(folder.id, folder.name, e)}
                                                                            >
                                                                                Rename
                                                                            </Menu.Item>
                                                                            <Menu.Item
                                                                                color="red"
                                                                                leftSection={<Trash2 size={13} />}
                                                                                onClick={(e) => handleDeleteFolder(folder, e)}
                                                                            >
                                                                                Move to Trash
                                                                            </Menu.Item>
                                                                        </Menu.Dropdown>
                                                                    </Menu>
                                                                }
                                                            />
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    ) : (
                                        <div className="flex flex-col gap-2">
                                            {filteredFolders.map(folder => (
                                                <div
                                                    key={folder.id}
                                                    onClick={() => navigate(`/library/folder/${folder.id}`)}
                                                    className="group relative flex items-center justify-between p-4 rounded-2xl border border-stone-200 dark:border-stone-800/80 bg-white dark:bg-[#141416] hover:border-[var(--lib-accent)]/50 hover:shadow-md transition-all cursor-pointer select-none"
                                                >
                                                    <div className="flex items-center gap-3 overflow-hidden">
                                                        <div className="p-2.5 rounded-xl bg-[var(--lib-accent-subtle)] text-[var(--lib-accent)] shrink-0">
                                                            <FolderIcon size={20} />
                                                        </div>
                                                        {editingId === folder.id ? (
                                                            <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                                                                <TextInput
                                                                    value={editingName}
                                                                    onChange={(e) => setEditingName(e.target.value)}
                                                                    onKeyDown={(e) => {
                                                                        if (e.key === 'Enter') handleSaveFolderRename(folder.id);
                                                                        if (e.key === 'Escape') setEditingId(null);
                                                                    }}
                                                                    size="xs"
                                                                    autoFocus
                                                                    classNames={{ input: 'h-7 text-xs rounded-lg' }}
                                                                />
                                                                <button 
                                                                    onClick={() => handleSaveFolderRename(folder.id)}
                                                                    className="p-1 text-[var(--lib-accent)] hover:text-[var(--lib-accent-hover)] cursor-pointer bg-transparent border-none"
                                                                    aria-label="Confirm rename"
                                                                >
                                                                    <Check size={14} />
                                                                </button>
                                                                <button 
                                                                    onClick={() => setEditingId(null)}
                                                                    className="p-1 text-[var(--lib-text-secondary)] hover:text-[var(--lib-text-primary)] cursor-pointer bg-transparent border-none"
                                                                    aria-label="Cancel rename"
                                                                >
                                                                    <X size={14} />
                                                                </button>
                                                            </div>
                                                        ) : (
                                                            <div className="overflow-hidden">
                                                                <h3 className="text-sm font-bold text-stone-900 dark:text-white truncate">
                                                                    {folder.name}
                                                                </h3>
                                                                <span
                                                                    className="text-[11px] text-[var(--lib-text-secondary)]"
                                                                    title={formatFullDate(folder.updated_at)}
                                                                >
                                                                    {formatRelativeTime(folder.updated_at)}
                                                                </span>
                                                            </div>
                                                        )}
                                                    </div>

                                                    <Menu position="bottom-end" shadow="md">
                                                        <Menu.Target>
                                                            <button
                                                                type="button"
                                                                onClick={(e) => e.stopPropagation()}
                                                                aria-label="Folder options"
                                                                className="p-1.5 rounded-lg text-[var(--lib-text-secondary)] hover:text-[var(--lib-text-primary)] hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors border-none bg-transparent cursor-pointer opacity-0 group-hover:opacity-100 focus-within:opacity-100 focus-visible:opacity-100 outline-none focus-visible:ring-1 focus-visible:ring-[var(--lib-accent-ring)]"
                                                            >
                                                                <MoreVertical size={16} />
                                                            </button>
                                                        </Menu.Target>
                                                        <Menu.Dropdown className="bg-white dark:bg-[#18181c] border-stone-200 dark:border-stone-800 text-xs">
                                                            <Menu.Item
                                                                leftSection={<Edit2 size={13} />}
                                                                onClick={(e) => handleStartFolderRename(folder.id, folder.name, e)}
                                                            >
                                                                Rename
                                                            </Menu.Item>
                                                            <Menu.Item
                                                                color="red"
                                                                leftSection={<Trash2 size={13} />}
                                                                onClick={(e) => handleDeleteFolder(folder, e)}
                                                            >
                                                                Move to Trash
                                                            </Menu.Item>
                                                        </Menu.Dropdown>
                                                    </Menu>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </section>
                            )}

                            {/* Notebooks Section */}
                            <section>
                                <div className="flex items-center justify-between mb-3">
                                    <h2 className="text-sm font-semibold text-[var(--lib-text-secondary)] m-0 flex items-baseline gap-1.5">
                                        <span>
                                            {isSearching
                                                ? 'Search results'
                                                : currentView === 'recent'
                                                  ? 'Recent notebooks'
                                                  : currentView === 'favorites'
                                                    ? 'Favourites'
                                                    : 'Notebooks'}
                                        </span>
                                        <span className="text-xs font-normal opacity-75">{displayedCanvases.length}</span>
                                    </h2>
                                    {isSearching && (
                                        <button
                                            type="button"
                                            onClick={() => setSearchQuery('')}
                                            className="text-xs font-semibold text-[var(--lib-text-primary)] hover:underline transition-colors cursor-pointer bg-transparent border-none p-0 select-none outline-none focus-visible:ring-2 focus-visible:ring-[var(--lib-accent-ring)] rounded"
                                        >
                                            Clear search
                                        </button>
                                    )}
                                </div>

                                {displayedCanvases.length === 0 && filteredFolders.length === 0 ? (
                                    isSearching ? (
                                        <EmptyState
                                            title="No matching items found"
                                            description="Try clearing your search query to see all notebooks and folders."
                                            actionLabel="Clear search"
                                            onAction={() => setSearchQuery('')}
                                        />
                                    ) : currentView === 'recent' ? (
                                        <EmptyState
                                            title="Nothing edited in the last 30 days"
                                            description="Notebooks you create or edit will appear here."
                                        />
                                    ) : currentView === 'favorites' ? (
                                        <EmptyState
                                            title="No favourite notebooks yet"
                                            description="Click the heart icon on any notebook to star it for quick access."
                                        />
                                    ) : (
                                        <EmptyState
                                            title="No notebooks yet"
                                            description="Create your first notebook to begin solving equations and taking math notes."
                                            actionLabel="Create Notebook"
                                            onAction={() => setCreateCanvasModalOpen(true)}
                                        />
                                    )
                                ) : displayedCanvases.length === 0 && currentView === 'library' && filteredFolders.length > 0 ? (
                                    <EmptyState
                                        title="No notebooks outside folders"
                                        description="Your notebooks are inside folders, or you can create an unfiled notebook here."
                                        actionLabel="Create Notebook"
                                        onAction={() => setCreateCanvasModalOpen(true)}
                                    />
                                ) : viewMode === 'grid' ? (
                                    <div className="grid gap-5 [grid-template-columns:repeat(auto-fill,minmax(220px,1fr))]">
                                        {displayedCanvases.map(canvas => {
                                            const showFolderBadge =
                                                (currentView === 'recent' || currentView === 'favorites' || isSearching) &&
                                                Boolean(canvas.folder_id);
                                            const folderName = showFolderBadge
                                                ? folders.find(f => f.id === canvas.folder_id)?.name
                                                : undefined;
                                            return (
                                                <NotebookCard
                                                    key={canvas.id}
                                                    canvas={canvas}
                                                    folderName={folderName}
                                                    onFolderClick={
                                                        canvas.folder_id
                                                            ? () => navigate(`/library/folder/${canvas.folder_id}`)
                                                            : undefined
                                                    }
                                                    isFavorite={Boolean(canvas.is_favorite)}
                                                    onToggleFavorite={() => toggleFavorite(canvas.id)}
                                                    onClick={() => runViewTransition(() => navigate(`/canvas/${canvas.id}`))}
                                                    onRename={(newName) => handleRenameCanvas(canvas.id, newName)}
                                                    onMove={() => setMovingCanvas(canvas)}
                                                    onDelete={() => handleDeleteCanvas(canvas)}
                                                />
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <div className="flex flex-col gap-1.5">
                                        {displayedCanvases.map(canvas => {
                                            const showFolderBadge =
                                                (currentView === 'recent' || currentView === 'favorites' || isSearching) &&
                                                Boolean(canvas.folder_id);
                                            const folderName = showFolderBadge
                                                ? folders.find(f => f.id === canvas.folder_id)?.name
                                                : undefined;
                                            return (
                                                <NotebookRow
                                                    key={canvas.id}
                                                    canvasId={canvas.id}
                                                    name={canvas.name}
                                                    folderName={folderName}
                                                    onFolderClick={
                                                        canvas.folder_id
                                                            ? () => navigate(`/library/folder/${canvas.folder_id}`)
                                                            : undefined
                                                    }
                                                    updatedAt={canvas.content_updated_at || canvas.updated_at}
                                                    thumbnail={canvas.thumbnail}
                                                    hasThumbnail={canvas.has_thumbnail}
                                                    thumbnailVersion={canvas.thumbnail_version || canvas.content_updated_at || canvas.updated_at}
                                                    isFavorite={Boolean(canvas.is_favorite)}
                                                    onToggleFavorite={() => toggleFavorite(canvas.id)}
                                                    onClick={() => runViewTransition(() => navigate(`/canvas/${canvas.id}`))}
                                                    onRename={(newName) => handleRenameCanvas(canvas.id, newName)}
                                                    onMove={() => setMovingCanvas(canvas)}
                                                    onDelete={() => handleDeleteCanvas(canvas)}
                                                />
                                            );
                                        })}
                                    </div>
                                )}
                            </section>
                        </div>
                    )
                ) : (
                    /* Trash View */
                    trashStatus === 'loading' || trashStatus === 'idle' ? (
                        <div className="flex h-64 w-full items-center justify-center">
                            <SolveIQLoader />
                        </div>
                    ) : trashStatus === 'error' ? (
                        <div className="flex flex-col items-center justify-center p-12 border border-dashed border-red-300 dark:border-red-900/50 rounded-3xl text-center" role="alert">
                            <AlertCircle size={32} className="text-red-500 mb-2" />
                            <h3 className="text-sm font-bold text-stone-900 dark:text-white mb-1">Couldn&apos;t load trash</h3>
                            <p className="text-xs text-[var(--lib-text-secondary)] mb-4">Please check your connection and try again.</p>
                            <LibButton
                                variant="primary"
                                size="sm"
                                onClick={() => void refreshTrash()}
                            >
                                Try again
                            </LibButton>
                        </div>
                    ) : (
                        <div className="flex flex-col gap-6">
                            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-400 text-xs font-medium flex items-center gap-2">
                                <AlertCircle size={16} className="shrink-0" />
                                <span>Items in trash can be restored at any time or permanently deleted.</span>
                            </div>

                            {(() => {
                                const q = searchQuery.trim().toLowerCase();
                                const visibleTrashFolders = isSearching
                                    ? trashData.folders.filter(f => f.name.toLowerCase().includes(q))
                                    : trashData.folders;
                                const visibleTrashCanvases = isSearching
                                    ? trashData.canvases.filter(c => c.name.toLowerCase().includes(q))
                                    : trashData.canvases;

                                if (trashData.folders.length === 0 && trashData.canvases.length === 0) {
                                    return (
                                        <EmptyState
                                            title="Trash is empty"
                                            description="No deleted folders or notebooks found."
                                        />
                                    );
                                }
                                if (visibleTrashFolders.length === 0 && visibleTrashCanvases.length === 0) {
                                    return (
                                        <EmptyState
                                            title="No matching items found"
                                            description="Try clearing your search query to see all trashed items."
                                            actionLabel="Clear search"
                                            onAction={() => setSearchQuery('')}
                                        />
                                    );
                                }
                                return (
                                    <div className="flex flex-col gap-2.5">
                                        {visibleTrashFolders.map(folder => (
                                            <TrashItemRow
                                                key={folder.id}
                                                type="folder"
                                                name={folder.name}
                                                deletedAt={folder.deleted_at}
                                                onRestore={() => handleRestoreFolder(folder.id)}
                                                onPermanentDelete={() => void handlePermanentDeleteFolder(folder.id)}
                                            />
                                        ))}

                                        {visibleTrashCanvases.map(canvas => (
                                            <TrashItemRow
                                                key={canvas.id}
                                                type="notebook"
                                                name={canvas.name}
                                                deletedAt={canvas.deleted_at}
                                                thumbnail={canvas.thumbnail}
                                                onRestore={() => handleRestoreCanvas(canvas.id)}
                                                onPermanentDelete={() => void handlePermanentDeleteCanvas(canvas.id)}
                                            />
                                        ))}
                                    </div>
                                );
                            })()}
                        </div>
                    )
                )}
            </main>

            {/* Create Folder Modal */}
            <Modal
                opened={createFolderModalOpen}
                onClose={() => {
                    setCreateFolderModalOpen(false);
                    setCreateFolderError(null);
                }}
                title="Create New Folder"
                centered
                size="sm"
                classNames={{
                    content: "bg-white dark:bg-[#18181c] text-stone-900 dark:text-white rounded-2xl p-2",
                    header: "border-b border-stone-100 dark:border-stone-800/60 pb-3",
                    title: "font-bold text-sm"
                }}
            >
                <form onSubmit={handleCreateFolder} className="flex flex-col gap-4 mt-2">
                    <TextInput
                        placeholder="Folder name (e.g. Calculus, Physics)"
                        value={newFolderName}
                        onChange={(e) => {
                            setNewFolderName(e.target.value);
                            if (createFolderError) setCreateFolderError(null);
                        }}
                        error={createFolderError}
                        autoFocus
                        required
                        classNames={{
                            input: 'bg-stone-50 dark:bg-stone-900 text-stone-900 dark:text-white border border-stone-200 dark:border-stone-800 rounded-xl h-10',
                        }}
                    />
                    <div className="flex justify-end gap-2">
                        <LibButton
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                                setCreateFolderModalOpen(false);
                                setCreateFolderError(null);
                            }}
                        >
                            Cancel
                        </LibButton>
                        <LibButton
                            type="submit"
                            variant="primary"
                            size="sm"
                        >
                            Create Folder
                        </LibButton>
                    </div>
                </form>
            </Modal>

            {/* Create Canvas Modal */}
            <Modal
                opened={createCanvasModalOpen}
                onClose={() => {
                    setCreateCanvasModalOpen(false);
                    setCreateCanvasError(null);
                }}
                title="Create New Notebook"
                centered
                size="sm"
                classNames={{
                    content: "bg-white dark:bg-[#18181c] text-stone-900 dark:text-white rounded-2xl p-2",
                    header: "border-b border-stone-100 dark:border-stone-800/60 pb-3",
                    title: "font-bold text-sm"
                }}
            >
                <form onSubmit={handleCreateCanvas} className="flex flex-col gap-4 mt-2">
                    <TextInput
                        placeholder="Notebook name (e.g. Homework #3, Integral Calculus)"
                        value={newCanvasName}
                        onChange={(e) => {
                            setNewCanvasName(e.target.value);
                            if (createCanvasError) setCreateCanvasError(null);
                        }}
                        error={createCanvasError}
                        autoFocus
                        classNames={{
                            input: 'bg-stone-50 dark:bg-stone-900 text-stone-900 dark:text-white border border-stone-200 dark:border-stone-800 rounded-xl h-10',
                        }}
                    />
                    <div className="flex justify-end gap-2">
                        <LibButton
                            variant="ghost"
                            size="sm"
                            onClick={() => setCreateCanvasModalOpen(false)}
                        >
                            Cancel
                        </LibButton>
                        <LibButton
                            type="submit"
                            variant="primary"
                            size="sm"
                        >
                            Create & Open
                        </LibButton>
                    </div>
                </form>
            </Modal>

            {/* Move to Folder Modal */}
            <Modal
                opened={Boolean(movingCanvas)}
                onClose={() => setMovingCanvas(null)}
                title={movingCanvas ? `Move "${movingCanvas.name}"` : 'Move notebook'}
                centered
                size="sm"
                classNames={{
                    content: "bg-white dark:bg-[#18181c] text-stone-900 dark:text-white rounded-2xl p-2",
                    header: "border-b border-stone-100 dark:border-stone-800/60 pb-3",
                    title: "font-bold text-sm"
                }}
            >
                <div className="flex flex-col gap-1.5 mt-2">
                    <button
                        type="button"
                        onClick={() => void handleMoveCanvas(null)}
                        className={`w-full text-left px-3 py-2 rounded-xl text-xs font-medium flex items-center justify-between cursor-pointer border border-transparent hover:bg-[var(--lib-bg-raised)] transition-colors ${
                            movingCanvas?.folder_id == null ? 'bg-[var(--lib-accent-subtle)] text-[var(--lib-accent)] font-semibold' : 'text-[var(--lib-text-primary)] bg-transparent'
                        }`}
                    >
                        <span>No folder (Library)</span>
                        {movingCanvas?.folder_id == null && <Check size={14} />}
                    </button>
                    {folders.map(f => (
                        <button
                            key={f.id}
                            type="button"
                            onClick={() => void handleMoveCanvas(f.id)}
                            className={`w-full text-left px-3 py-2 rounded-xl text-xs font-medium flex items-center justify-between cursor-pointer border border-transparent hover:bg-[var(--lib-bg-raised)] transition-colors ${
                                movingCanvas?.folder_id === f.id ? 'bg-[var(--lib-accent-subtle)] text-[var(--lib-accent)] font-semibold' : 'text-[var(--lib-text-primary)] bg-transparent'
                            }`}
                        >
                            <span className="flex items-center gap-2 truncate">
                                <FolderIcon size={14} className="text-[var(--lib-accent)] shrink-0" />
                                <span className="truncate">{f.name}</span>
                            </span>
                            {movingCanvas?.folder_id === f.id && <Check size={14} />}
                        </button>
                    ))}
                </div>
            </Modal>
            {/* Non-blocking slow server notice (same styling as Task 70A) */}
            {isSlow && (
                <div
                    role="alert"
                    className="fixed bottom-4 right-4 z-50 rounded-[var(--lib-radius-sm)] bg-[var(--lib-bg-surface)] text-[var(--lib-text-secondary)] border border-[var(--lib-border)] px-3 py-2 text-xs shadow-md animate-fade-in"
                >
                    Waking up the server, this can take a few seconds.
                </div>
            )}
        </div>
    );
}
