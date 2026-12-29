import { flushSync } from 'react-dom';

/**
 * View Transitions are used ONLY for cross-surface navigation:
 * - library -> canvas (notebook card/row click and "New notebook")
 * - canvas -> library (logo click and "Library" button in home/index.tsx)
 * - landing -> guest canvas ("Try as Guest" in landing/index.tsx)
 *
 * They are intentionally NOT used between library views (Library / Recent /
 * Favourites / Trash / folders).
 */

type ViewTransitionLike = {
    ready?: Promise<void>;
    finished?: Promise<void>;
};

type ViewTransitionDocument = Document & {
    startViewTransition?: (updateCallback: () => void) => ViewTransitionLike;
};

/**
 * Runs a DOM/route update inside the browser View Transitions API when supported,
 * visible, and reduced-motion is not requested; falls back cleanly otherwise.
 */
export function runViewTransition(update: () => void): Promise<void> {
    if (typeof document === 'undefined' || typeof window === 'undefined' || document.hidden) {
        update();
        return Promise.resolve();
    }

    const prefersReducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const doc = document as ViewTransitionDocument;
    if (prefersReducedMotion || typeof doc.startViewTransition !== 'function') {
        update();
        return Promise.resolve();
    }

    let ran = false;
    const runOnce = () => {
        if (ran) return;
        ran = true;
        flushSync(update);
    };

    try {
        const transition = doc.startViewTransition(runOnce);
        transition?.ready?.catch(() => {});
        return (transition?.finished ?? Promise.resolve()).catch(() => {});
    } catch {
        if (!ran) {
            update();
        }
        return Promise.resolve();
    }
}
