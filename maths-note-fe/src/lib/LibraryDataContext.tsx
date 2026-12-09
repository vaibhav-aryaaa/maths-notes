import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import {
    fetchFolders,
    fetchCanvasesMetadata,
    createFolder as apiCreateFolder,
    updateFolder as apiUpdateFolder,
    deleteFolder as apiDeleteFolder,
    createCanvas as apiCreateCanvas,
    updateCanvas as apiUpdateCanvas,
    deleteCanvas as apiDeleteCanvas,
    fetchTrash as apiFetchTrash,
    restoreFolder as apiRestoreFolder,
    restoreCanvas as apiRestoreCanvas,
    permanentlyDeleteFolder as apiPermanentlyDeleteFolder,
    permanentlyDeleteCanvas as apiPermanentlyDeleteCanvas,
    type Folder,
    type CanvasMetadata,
    type CanvasDetail,
    type TrashData,
} from '@/lib/canvasesApi';
import { useAuth } from '@/lib/AuthProvider';
import { clearThumbnailCache } from '@/lib/thumbnailCache';
import { notifications } from '@mantine/notifications';

export type LibraryStatus = 'idle' | 'loading' | 'ready' | 'error';

const CACHE_KEY_PREFIX = 'solveiq_library_cache_v2_';
const V1_CACHE_KEY_PREFIX = 'solveiq_library_cache_v1_';
const FOCUS_STALE_MS = 60_000;
const SLOW_SERVER_MS = 3_000;

let hasWarnedCacheWriteError = false;

const invalidateListeners = new Set<() => void>();

export function invalidateLibrary(): void {
    invalidateListeners.forEach(listener => {
        try {
            listener();
        } catch {
            // Ignore listener errors
        }
    });
}

interface LibraryCacheSnapshot {
    folders: Folder[];
    canvases: CanvasMetadata[];
    updatedAt: number;
}

function getCacheKey(userId: string): string {
    return `${CACHE_KEY_PREFIX}${userId}`;
}

function removeV1LibraryCaches(): void {
    try {
        const v1Keys: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && key.startsWith(V1_CACHE_KEY_PREFIX)) {
                v1Keys.push(key);
            }
        }
        for (const key of v1Keys) {
            localStorage.removeItem(key);
        }
    } catch {
        // Ignore storage errors
    }
}

export function readLibraryCache(userId: string): LibraryCacheSnapshot | null {
    removeV1LibraryCaches();
    try {
        const raw = localStorage.getItem(getCacheKey(userId));
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (
            parsed &&
            Array.isArray(parsed.folders) &&
            Array.isArray(parsed.canvases)
        ) {
            return {
                folders: parsed.folders,
                canvases: parsed.canvases,
                updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
            };
        }
        return null;
    } catch {
        return null;
    }
}

export function writeLibraryCache(userId: string, folders: Folder[], canvases: CanvasMetadata[]): void {
    try {
        const sanitizedCanvases: CanvasMetadata[] = canvases.map(c => {
            const { thumbnail: inlineThumb, ...rest } = c;
            return {
                ...rest,
                has_thumbnail: c.has_thumbnail ?? Boolean(inlineThumb),
            };
        });
        const snapshot: LibraryCacheSnapshot = {
            folders,
            canvases: sanitizedCanvases,
            updatedAt: Date.now(),
        };
        localStorage.setItem(getCacheKey(userId), JSON.stringify(snapshot));
    } catch (err) {
        if (!hasWarnedCacheWriteError) {
            hasWarnedCacheWriteError = true;
            console.warn('[library] Failed to persist metadata snapshot:', err);
        }
    }
}

export function clearLibraryCache(userId?: string): void {
    hasWarnedCacheWriteError = false;
    try {
        if (userId) {
            localStorage.removeItem(getCacheKey(userId));
            localStorage.removeItem(`${V1_CACHE_KEY_PREFIX}${userId}`);
            return;
        }
        const keysToRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && (key.startsWith(CACHE_KEY_PREFIX) || key.startsWith(V1_CACHE_KEY_PREFIX))) {
                keysToRemove.push(key);
            }
        }
        for (const key of keysToRemove) {
            localStorage.removeItem(key);
        }
    } catch {
        // Ignore storage errors
    }
}

function isTimeoutError(err: unknown): boolean {
    if (!err || typeof err !== 'object') return false;
    const e = err as { code?: string; message?: string };
    return (
        e.code === 'ECONNABORTED' ||
        (typeof e.message === 'string' && e.message.toLowerCase().includes('timeout'))
    );
}

export interface LibraryDataContextValue {
    folders: Folder[];
    canvases: CanvasMetadata[];
    status: LibraryStatus;
    isRefreshing: boolean;
    isSlow: boolean;
    error: string | null;
    refreshError: boolean;
    hasCachedData: boolean;
    refresh: () => Promise<void>;
    createFolder: (name: string) => Promise<Folder>;
    renameFolder: (id: string, name: string) => Promise<void>;
    trashFolder: (id: string) => Promise<void>;
    createCanvas: (payload: {
        name: string;
        folder_id?: string | null;
        thumbnail?: string | null;
        elements?: unknown;
    }) => Promise<CanvasDetail>;
    renameCanvas: (id: string, name: string) => Promise<void>;
    moveCanvas: (id: string, folderId: string | null) => Promise<void>;
    toggleFavorite: (id: string) => Promise<void>;
    trashCanvas: (id: string) => Promise<void>;
    trashData: TrashData;
    trashStatus: LibraryStatus;
    trashError: string | null;
    refreshTrash: () => Promise<void>;
    restoreFolder: (folderId: string) => Promise<void>;
    restoreCanvas: (canvasId: string) => Promise<void>;
    permanentlyDeleteFolder: (folderId: string) => Promise<void>;
    permanentlyDeleteCanvas: (canvasId: string) => Promise<void>;
}

const LibraryDataContext = createContext<LibraryDataContextValue | null>(null);

export const LibraryDataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { user, status: authStatus } = useAuth();
    const userId = authStatus === 'signedIn' && user?.id ? user.id : null;

    const [folders, setFolders] = useState<Folder[]>(() => {
        if (!userId) return [];
        return readLibraryCache(userId)?.folders ?? [];
    });
    const [canvases, setCanvases] = useState<CanvasMetadata[]>(() => {
        if (!userId) return [];
        return readLibraryCache(userId)?.canvases ?? [];
    });
    const [status, setStatus] = useState<LibraryStatus>(() => {
        if (!userId) return 'idle';
        return readLibraryCache(userId) ? 'ready' : 'loading';
    });
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [isSlow, setIsSlow] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [refreshError, setRefreshError] = useState(false);
    const [hasCachedData, setHasCachedData] = useState<boolean>(() => {
        if (!userId) return false;
        return Boolean(readLibraryCache(userId));
    });

    const [trashData, setTrashData] = useState<TrashData>({ folders: [], canvases: [] });
    const [trashStatus, setTrashStatus] = useState<LibraryStatus>('idle');
    const [trashError, setTrashError] = useState<string | null>(null);

    const activeUserIdRef = useRef<string | null>(userId);
    const hasDataRef = useRef<boolean>(Boolean(userId && readLibraryCache(userId)));
    const lastFetchedAtRef = useRef<number>(0);
    const inFlightRef = useRef<Promise<void> | null>(null);
    const pendingInvalidateRef = useRef<boolean>(false);
    const refreshRef = useRef<() => Promise<void>>(async () => {});
    const foldersRef = useRef<Folder[]>(folders);
    const canvasesRef = useRef<CanvasMetadata[]>(canvases);
    const trashStatusRef = useRef<LibraryStatus>(trashStatus);

    useEffect(() => {
        foldersRef.current = folders;
        canvasesRef.current = canvases;
        trashStatusRef.current = trashStatus;
    }, [folders, canvases, trashStatus]);

    const persistIfSignedIn = useCallback(
        (nextFolders: Folder[], nextCanvases: CanvasMetadata[]) => {
            if (activeUserIdRef.current) {
                writeLibraryCache(activeUserIdRef.current, nextFolders, nextCanvases);
            }
        },
        []
    );

    const refresh = useCallback(async () => {
        const targetUserId = activeUserIdRef.current;
        if (!targetUserId) return;
        if (inFlightRef.current) return inFlightRef.current;

        const run = async () => {
            const isBackground = hasDataRef.current;
            if (!isBackground) {
                setStatus('loading');
                setError(null);
            }
            setIsRefreshing(true);
            setRefreshError(false);

            const slowTimer = !isBackground
                ? setTimeout(() => {
                    if (activeUserIdRef.current === targetUserId) {
                        setIsSlow(true);
                    }
                }, SLOW_SERVER_MS)
                : null;

            try {
                let result: [Folder[], CanvasMetadata[]];
                try {
                    result = await Promise.all([fetchFolders(), fetchCanvasesMetadata()]);
                } catch (firstErr) {
                    if (isTimeoutError(firstErr) && activeUserIdRef.current === targetUserId) {
                        result = await Promise.all([fetchFolders(), fetchCanvasesMetadata()]);
                    } else {
                        throw firstErr;
                    }
                }

                if (activeUserIdRef.current !== targetUserId) return;

                const [fetchedFolders, fetchedCanvases] = result;

                foldersRef.current = fetchedFolders;
                canvasesRef.current = fetchedCanvases;
                setFolders(fetchedFolders);
                setCanvases(fetchedCanvases);
                setStatus('ready');
                setError(null);
                setRefreshError(false);
                setHasCachedData(true);
                hasDataRef.current = true;
                lastFetchedAtRef.current = Date.now();
                writeLibraryCache(targetUserId, fetchedFolders, fetchedCanvases);

                // One-time background migration from localStorage 'math_note_favorites' -> server is_favorite
                void (async () => {
                    try {
                        const rawFavs = localStorage.getItem('math_note_favorites');
                        if (rawFavs === null) return;
                        const parsed = JSON.parse(rawFavs);
                        if (!Array.isArray(parsed)) return;

                        const existingIds = new Set(fetchedCanvases.map(c => c.id));
                        const toMigrate = parsed.filter(
                            (id): id is string =>
                                typeof id === 'string' &&
                                existingIds.has(id) &&
                                !fetchedCanvases.find(c => c.id === id)?.is_favorite
                        );
                        if (toMigrate.length > 0) {
                            await Promise.all(
                                toMigrate.map(id => apiUpdateCanvas(id, { is_favorite: true }))
                            );
                            if (activeUserIdRef.current !== targetUserId) return;
                            const migratedSet = new Set(toMigrate);
                            const nextCanvases = canvasesRef.current.map(c =>
                                migratedSet.has(c.id) ? { ...c, is_favorite: true } : c
                            );
                            canvasesRef.current = nextCanvases;
                            setCanvases(nextCanvases);
                            writeLibraryCache(targetUserId, foldersRef.current, nextCanvases);
                        }
                        localStorage.removeItem('math_note_favorites');
                    } catch {
                        // Keep math_note_favorites for retry on next load if migration failed
                    }
                })();
            } catch (err) {
                if (activeUserIdRef.current !== targetUserId) return;

                const message = err instanceof Error ? err.message : 'Failed to load library';
                if (hasDataRef.current) {
                    setStatus('ready');
                    setRefreshError(true);
                } else {
                    setStatus('error');
                    setError(message);
                }
            } finally {
                if (slowTimer) clearTimeout(slowTimer);
                if (activeUserIdRef.current === targetUserId) {
                    setIsSlow(false);
                    setIsRefreshing(false);
                }
                inFlightRef.current = null;
                if (pendingInvalidateRef.current && activeUserIdRef.current === targetUserId) {
                    pendingInvalidateRef.current = false;
                    void refreshRef.current();
                }
            }
        };

        const promise = run();
        inFlightRef.current = promise;
        return promise;
    }, []);

    useEffect(() => {
        refreshRef.current = refresh;
    }, [refresh]);

    // Handle auth state transitions (signedOut clears cache; signedIn loads cache + refreshes)
    useEffect(() => {
        if (authStatus === 'signedOut') {
            activeUserIdRef.current = null;
            hasDataRef.current = false;
            lastFetchedAtRef.current = 0;
            inFlightRef.current = null;
            clearLibraryCache();
            void clearThumbnailCache();
            Promise.resolve().then(() => {
                setFolders([]);
                setCanvases([]);
                setStatus('idle');
                setIsRefreshing(false);
                setIsSlow(false);
                setError(null);
                setRefreshError(false);
                setHasCachedData(false);
                setTrashData({ folders: [], canvases: [] });
                setTrashStatus('idle');
                setTrashError(null);
            });
            return;
        }

        if (!userId) return;

        const isNewUser = activeUserIdRef.current !== userId;
        activeUserIdRef.current = userId;

        if (isNewUser || lastFetchedAtRef.current === 0) {
            const cached = readLibraryCache(userId);
            if (cached) {
                hasDataRef.current = true;
                Promise.resolve().then(() => {
                    if (activeUserIdRef.current !== userId) return;
                    setFolders(cached.folders);
                    setCanvases(cached.canvases);
                    setStatus('ready');
                    setHasCachedData(true);
                    setError(null);
                });
            } else {
                hasDataRef.current = false;
                Promise.resolve().then(() => {
                    if (activeUserIdRef.current !== userId) return;
                    setFolders([]);
                    setCanvases([]);
                    setStatus('loading');
                    setHasCachedData(false);
                    setError(null);
                });
            }

            if (isNewUser) {
                lastFetchedAtRef.current = 0;
                inFlightRef.current = null;
            }

            Promise.resolve().then(() => {
                if (activeUserIdRef.current === userId) {
                    void refresh();
                }
            });
        }
    }, [authStatus, userId, refresh]);

    // Background refresh on window focus / tab visibility if >60s since last fetch
    useEffect(() => {
        if (!userId) return;

        const maybeRefreshOnFocus = () => {
            if (document.visibilityState && document.visibilityState !== 'visible') return;
            if (!activeUserIdRef.current) return;
            if (Date.now() - lastFetchedAtRef.current > FOCUS_STALE_MS) {
                void refresh();
            }
        };

        window.addEventListener('focus', maybeRefreshOnFocus);
        document.addEventListener('visibilitychange', maybeRefreshOnFocus);
        return () => {
            window.removeEventListener('focus', maybeRefreshOnFocus);
            document.removeEventListener('visibilitychange', maybeRefreshOnFocus);
        };
    }, [userId, refresh]);

    // Subscribe to external invalidation events (e.g. guest migration completion)
    useEffect(() => {
        const handleInvalidate = () => {
            if (!activeUserIdRef.current) return;
            if (inFlightRef.current) {
                pendingInvalidateRef.current = true;
                return;
            }
            void refresh();
        };

        invalidateListeners.add(handleInvalidate);
        return () => {
            invalidateListeners.delete(handleInvalidate);
        };
    }, [refresh]);

    // Optimistic / store-backed mutations
    const createFolder = useCallback(
        async (name: string) => {
            const created = await apiCreateFolder(name);
            const nextFolders = [...foldersRef.current, created];
            setFolders(nextFolders);
            persistIfSignedIn(nextFolders, canvasesRef.current);
            return created;
        },
        [persistIfSignedIn]
    );

    const renameFolder = useCallback(
        async (id: string, name: string) => {
            await apiUpdateFolder(id, name);
            const nextFolders = foldersRef.current.map(f => (f.id === id ? { ...f, name } : f));
            setFolders(nextFolders);
            persistIfSignedIn(nextFolders, canvasesRef.current);
        },
        [persistIfSignedIn]
    );

    const trashFolder = useCallback(
        async (id: string) => {
            await apiDeleteFolder(id);
            const removed = foldersRef.current.find(f => f.id === id);
            const nextFolders = foldersRef.current.filter(f => f.id !== id);
            const nextCanvases = canvasesRef.current.map(c =>
                c.folder_id === id ? { ...c, folder_id: null } : c
            );
            setFolders(nextFolders);
            setCanvases(nextCanvases);
            persistIfSignedIn(nextFolders, nextCanvases);
            if (trashStatusRef.current === 'ready' && removed) {
                setTrashData(prev => ({
                    ...prev,
                    folders: [{ ...removed, deleted_at: new Date().toISOString() }, ...prev.folders],
                }));
            }
        },
        [persistIfSignedIn]
    );

    const createCanvas = useCallback(
        async (payload: {
            name: string;
            folder_id?: string | null;
            thumbnail?: string | null;
            elements?: unknown;
        }) => {
            const created = await apiCreateCanvas(payload);
            const nowIso = new Date().toISOString();
            const thumb = created.thumbnail ?? payload.thumbnail ?? null;
            const contentTs = created.content_updated_at ?? created.updated_at ?? nowIso;
            const metadata: CanvasMetadata = {
                id: created.id,
                user_id: created.user_id,
                folder_id: created.folder_id ?? payload.folder_id ?? null,
                name: created.name,
                thumbnail: thumb,
                has_thumbnail: Boolean(thumb),
                thumbnail_version: contentTs,
                created_at: created.created_at,
                updated_at: created.updated_at ?? nowIso,
                content_updated_at: contentTs,
            };
            const nextCanvases = [metadata, ...canvasesRef.current];
            setCanvases(nextCanvases);
            persistIfSignedIn(foldersRef.current, nextCanvases);
            return created;
        },
        [persistIfSignedIn]
    );

    const renameCanvas = useCallback(
        async (id: string, name: string) => {
            const updated = await apiUpdateCanvas(id, { name });
            const nextContentTs = updated?.content_updated_at ?? new Date().toISOString();
            const nextCanvases = canvasesRef.current.map(c =>
                c.id === id ? { ...c, name, content_updated_at: nextContentTs } : c
            );
            setCanvases(nextCanvases);
            persistIfSignedIn(foldersRef.current, nextCanvases);
        },
        [persistIfSignedIn]
    );

    const moveCanvas = useCallback(
        async (id: string, folderId: string | null) => {
            await apiUpdateCanvas(id, { folder_id: folderId });
            const nextCanvases = canvasesRef.current.map(c =>
                c.id === id ? { ...c, folder_id: folderId } : c
            );
            setCanvases(nextCanvases);
            persistIfSignedIn(foldersRef.current, nextCanvases);
        },
        [persistIfSignedIn]
    );

    const toggleFavorite = useCallback(
        async (id: string) => {
            const target = canvasesRef.current.find(c => c.id === id);
            if (!target) return;
            const prevFav = Boolean(target.is_favorite);
            const nextFav = !prevFav;
            const optimisticCanvases = canvasesRef.current.map(c =>
                c.id === id ? { ...c, is_favorite: nextFav } : c
            );
            setCanvases(optimisticCanvases);
            persistIfSignedIn(foldersRef.current, optimisticCanvases);

            try {
                await apiUpdateCanvas(id, { is_favorite: nextFav });
            } catch (err) {
                const rolledBack = canvasesRef.current.map(c =>
                    c.id === id ? { ...c, is_favorite: prevFav } : c
                );
                setCanvases(rolledBack);
                persistIfSignedIn(foldersRef.current, rolledBack);
                notifications.show({
                    color: 'red',
                    title: 'Failed to update favourite',
                    message: err instanceof Error ? err.message : 'Please try again.',
                });
            }
        },
        [persistIfSignedIn]
    );

    const trashCanvas = useCallback(
        async (id: string) => {
            await apiDeleteCanvas(id);
            const removed = canvasesRef.current.find(c => c.id === id);
            const nextCanvases = canvasesRef.current.filter(c => c.id !== id);
            setCanvases(nextCanvases);
            persistIfSignedIn(foldersRef.current, nextCanvases);
            if (trashStatusRef.current === 'ready' && removed) {
                setTrashData(prev => ({
                    ...prev,
                    canvases: [{ ...removed, deleted_at: new Date().toISOString() }, ...prev.canvases],
                }));
            }
        },
        [persistIfSignedIn]
    );

    // Trash operations
    const refreshTrash = useCallback(async () => {
        if (!activeUserIdRef.current) return;
        setTrashStatus(prev => (prev === 'ready' ? 'ready' : 'loading'));
        setTrashError(null);
        try {
            const data = await apiFetchTrash();
            setTrashData(data);
            setTrashStatus('ready');
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Failed to load trash';
            setTrashStatus(prev => (prev === 'ready' ? 'ready' : 'error'));
            setTrashError(message);
        }
    }, []);

    const restoreFolder = useCallback(
        async (folderId: string) => {
            await apiRestoreFolder(folderId);
            const restored = trashData.folders.find(f => f.id === folderId);
            setTrashData(prev => ({
                ...prev,
                folders: prev.folders.filter(f => f.id !== folderId),
            }));
            if (restored) {
                const nextFolders = [...foldersRef.current, { ...restored, deleted_at: null }];
                setFolders(nextFolders);
                persistIfSignedIn(nextFolders, canvasesRef.current);
            }
        },
        [trashData.folders, persistIfSignedIn]
    );

    const restoreCanvas = useCallback(
        async (canvasId: string) => {
            await apiRestoreCanvas(canvasId);
            const restored = trashData.canvases.find(c => c.id === canvasId);
            setTrashData(prev => ({
                ...prev,
                canvases: prev.canvases.filter(c => c.id !== canvasId),
            }));
            if (restored) {
                const parentExists = restored.folder_id
                    ? foldersRef.current.some(f => f.id === restored.folder_id)
                    : false;
                const nextFolderId = parentExists ? restored.folder_id : null;
                const nextCanvases = [
                    { ...restored, folder_id: nextFolderId, deleted_at: null },
                    ...canvasesRef.current,
                ];
                setCanvases(nextCanvases);
                persistIfSignedIn(foldersRef.current, nextCanvases);
            }
        },
        [trashData.canvases, persistIfSignedIn]
    );

    const permanentlyDeleteFolder = useCallback(async (folderId: string) => {
        await apiPermanentlyDeleteFolder(folderId);
        setTrashData(prev => ({
            ...prev,
            folders: prev.folders.filter(f => f.id !== folderId),
        }));
    }, []);

    const permanentlyDeleteCanvas = useCallback(async (canvasId: string) => {
        await apiPermanentlyDeleteCanvas(canvasId);
        setTrashData(prev => ({
            ...prev,
            canvases: prev.canvases.filter(c => c.id !== canvasId),
        }));
    }, []);

    return (
        <LibraryDataContext.Provider
            value={{
                folders,
                canvases,
                status,
                isRefreshing,
                isSlow,
                error,
                refreshError,
                hasCachedData,
                refresh,
                createFolder,
                renameFolder,
                trashFolder,
                createCanvas,
                renameCanvas,
                moveCanvas,
                toggleFavorite,
                trashCanvas,
                trashData,
                trashStatus,
                trashError,
                refreshTrash,
                restoreFolder,
                restoreCanvas,
                permanentlyDeleteFolder,
                permanentlyDeleteCanvas,
            }}
        >
            {children}
        </LibraryDataContext.Provider>
    );
};

export function useLibraryData(): LibraryDataContextValue {
    const ctx = useContext(LibraryDataContext);
    if (!ctx) {
        throw new Error('useLibraryData must be used within a LibraryDataProvider');
    }
    return ctx;
}
