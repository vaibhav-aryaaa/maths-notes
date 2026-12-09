import { useEffect, useRef, useState } from 'react';
import { fetchCanvasThumbnailBlob } from './canvasesApi';

const DB_NAME = 'solveiq_thumbnail_cache';
const STORE_NAME = 'thumbnails';
const DB_VERSION = 1;
const MAX_CONCURRENT = 4;

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openThumbnailDb(): Promise<IDBDatabase | null> {
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(resolve => {
        try {
            const req = indexedDB.open(DB_NAME, DB_VERSION);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    db.createObjectStore(STORE_NAME);
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => resolve(null);
        } catch {
            resolve(null);
        }
    });
    return dbPromise;
}

async function getCachedBlob(key: string): Promise<Blob | null> {
    const db = await openThumbnailDb();
    if (!db) return null;
    return new Promise(resolve => {
        try {
            const tx = db.transaction(STORE_NAME, 'readonly');
            const req = tx.objectStore(STORE_NAME).get(key);
            req.onsuccess = () => resolve(req.result instanceof Blob ? req.result : null);
            req.onerror = () => resolve(null);
        } catch {
            resolve(null);
        }
    });
}

async function setCachedBlob(canvasId: string, key: string, blob: Blob): Promise<void> {
    const db = await openThumbnailDb();
    if (!db) return;
    await new Promise<void>(resolve => {
        try {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            const keysReq = store.getAllKeys();
            keysReq.onsuccess = () => {
                const prefix = `${canvasId}:`;
                for (const existingKey of keysReq.result || []) {
                    if (
                        typeof existingKey === 'string' &&
                        existingKey.startsWith(prefix) &&
                        existingKey !== key
                    ) {
                        store.delete(existingKey);
                    }
                }
                store.put(blob, key);
            };
            keysReq.onerror = () => {
                store.put(blob, key);
            };
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
        } catch {
            resolve();
        }
    });
}

export async function clearThumbnailCache(): Promise<void> {
    inFlight.clear();
    const db = await openThumbnailDb();
    if (!db) return;
    await new Promise<void>(resolve => {
        try {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            tx.objectStore(STORE_NAME).clear();
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
        } catch {
            resolve();
        }
    });
}

// Concurrency-limited (max 4) fetch queue + in-flight dedupe
let activeFetches = 0;
const fetchQueue: Array<() => void> = [];
const inFlight = new Map<string, Promise<Blob | null>>();

function acquireSlot(): Promise<void> {
    if (activeFetches < MAX_CONCURRENT) {
        activeFetches += 1;
        return Promise.resolve();
    }
    return new Promise(resolve => {
        fetchQueue.push(() => {
            activeFetches += 1;
            resolve();
        });
    });
}

function releaseSlot(): void {
    activeFetches = Math.max(0, activeFetches - 1);
    const next = fetchQueue.shift();
    if (next) next();
}

export function loadCanvasThumbnailBlob(canvasId: string, version?: string | null): Promise<Blob | null> {
    const cacheKey = `${canvasId}:${version || 'v0'}`;
    const existing = inFlight.get(cacheKey);
    if (existing) return existing;

    const promise = (async () => {
        const cached = await getCachedBlob(cacheKey);
        if (cached) return cached;

        await acquireSlot();
        try {
            const blob = await fetchCanvasThumbnailBlob(canvasId, version);
            if (blob) {
                await setCachedBlob(canvasId, cacheKey, blob);
            }
            return blob;
        } catch {
            return null;
        } finally {
            releaseSlot();
            inFlight.delete(cacheKey);
        }
    })();

    inFlight.set(cacheKey, promise);
    return promise;
}

export function useCanvasThumbnail(
    canvasId: string | undefined,
    options: {
        inlineThumbnail?: string | null;
        hasThumbnail?: boolean;
        thumbnailVersion?: string | null;
    }
): {
    containerRef: React.RefObject<HTMLDivElement | null>;
    src: string | null;
} {
    const { inlineThumbnail, hasThumbnail, thumbnailVersion } = options;
    const containerRef = useRef<HTMLDivElement | null>(null);
    const [isVisible, setIsVisible] = useState(() => typeof IntersectionObserver === 'undefined');
    const [objectUrl, setObjectUrl] = useState<string | null>(null);

    useEffect(() => {
        if (inlineThumbnail || !hasThumbnail || !canvasId) return;
        if (isVisible) return;
        const el = containerRef.current;
        if (!el || typeof IntersectionObserver === 'undefined') {
            return;
        }
        const observer = new IntersectionObserver(
            entries => {
                if (entries.some(e => e.isIntersecting)) {
                    setIsVisible(true);
                    observer.disconnect();
                }
            },
            { rootMargin: '120px' }
        );
        observer.observe(el);
        return () => observer.disconnect();
    }, [inlineThumbnail, hasThumbnail, canvasId, isVisible]);

    useEffect(() => {
        if (inlineThumbnail || !hasThumbnail || !canvasId || !isVisible) return;

        let cancelled = false;
        let createdUrl: string | null = null;

        void loadCanvasThumbnailBlob(canvasId, thumbnailVersion).then(blob => {
            if (cancelled || !blob) return;
            createdUrl = URL.createObjectURL(blob);
            setObjectUrl(createdUrl);
        });

        return () => {
            cancelled = true;
            if (createdUrl) {
                URL.revokeObjectURL(createdUrl);
            }
        };
    }, [inlineThumbnail, hasThumbnail, canvasId, thumbnailVersion, isVisible]);

    return {
        containerRef,
        src: inlineThumbnail || objectUrl || null,
    };
}
