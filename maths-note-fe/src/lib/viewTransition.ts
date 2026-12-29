import { flushSync } from 'react-dom';

type ViewTransitionDocument = Document & {
    startViewTransition?: (updateCallback: () => void) => { finished: Promise<void> };
};

/**
 * Runs a DOM/route update inside the browser View Transitions API when supported
 * and reduced-motion is not requested, falling back cleanly otherwise.
 */
export function runViewTransition(update: () => void): void {
    if (typeof document === 'undefined' || typeof window === 'undefined') {
        update();
        return;
    }

    const prefersReducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const doc = document as ViewTransitionDocument;
    if (prefersReducedMotion || typeof doc.startViewTransition !== 'function') {
        update();
        return;
    }

    doc.startViewTransition(() => {
        flushSync(update);
    });
}
