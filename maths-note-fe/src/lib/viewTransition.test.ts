import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { MantineProvider } from '@mantine/core';
import { runViewTransition } from './viewTransition';
import { NotebookCard } from '@/components/ui/NotebookCard';

describe('Task 78B: runViewTransition & NotebookCard cleanup', () => {
    const origMatchMedia = window.matchMedia;
    const origStartViewTransition = (document as unknown as { startViewTransition?: unknown }).startViewTransition;
    const origHiddenDesc = Object.getOwnPropertyDescriptor(document, 'hidden');

    const setHidden = (val: boolean) => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => val });
    };

    const setReducedMotion = (reduced: boolean) => {
        window.matchMedia = vi.fn().mockImplementation((query: string) => ({
            matches: reduced && query.includes('prefers-reduced-motion'),
            media: query,
            onchange: null,
            addListener: vi.fn(),
            removeListener: vi.fn(),
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            dispatchEvent: vi.fn(),
        }));
    };

    beforeEach(() => {
        setHidden(false);
        setReducedMotion(false);
    });

    afterEach(() => {
        window.matchMedia = origMatchMedia;
        if (origStartViewTransition === undefined) {
            delete (document as unknown as { startViewTransition?: unknown }).startViewTransition;
        } else {
            (document as unknown as { startViewTransition?: unknown }).startViewTransition = origStartViewTransition;
        }
        if (origHiddenDesc) {
            Object.defineProperty(document, 'hidden', origHiddenDesc);
        }
    });

    it('runs update directly without startViewTransition when reduced motion is enabled', async () => {
        setReducedMotion(true);
        const startSpy = vi.fn();
        (document as unknown as { startViewTransition?: unknown }).startViewTransition = startSpy;
        const update = vi.fn();

        await runViewTransition(update);

        expect(update).toHaveBeenCalledTimes(1);
        expect(startSpy).not.toHaveBeenCalled();
    });

    it('runs update once when startViewTransition API is missing', async () => {
        delete (document as unknown as { startViewTransition?: unknown }).startViewTransition;
        const update = vi.fn();

        await runViewTransition(update);

        expect(update).toHaveBeenCalledTimes(1);
    });

    it('runs update directly without startViewTransition when document.hidden is true', async () => {
        setHidden(true);
        const startSpy = vi.fn();
        (document as unknown as { startViewTransition?: unknown }).startViewTransition = startSpy;
        const update = vi.fn();

        await runViewTransition(update);

        expect(update).toHaveBeenCalledTimes(1);
        expect(startSpy).not.toHaveBeenCalled();
    });

    it('calls startViewTransition and runs update exactly once when API is present', async () => {
        const startSpy = vi.fn((cb: () => void) => {
            cb();
            return {
                ready: Promise.resolve(),
                finished: Promise.resolve(),
            };
        });
        (document as unknown as { startViewTransition?: unknown }).startViewTransition = startSpy;
        const update = vi.fn();

        await runViewTransition(update);

        expect(startSpy).toHaveBeenCalledTimes(1);
        expect(update).toHaveBeenCalledTimes(1);
    });

    it('runs update exactly once when startViewTransition throws synchronously (even after invoking cb)', async () => {
        const startSpy = vi.fn((cb: () => void) => {
            cb();
            throw new Error('Transition aborted');
        });
        (document as unknown as { startViewTransition?: unknown }).startViewTransition = startSpy;
        const update = vi.fn();

        await runViewTransition(update);

        expect(startSpy).toHaveBeenCalledTimes(1);
        expect(update).toHaveBeenCalledTimes(1);

        // Also when startViewTransition throws before invoking cb
        const startThrowBefore = vi.fn(() => {
            throw new Error('Not allowed');
        });
        (document as unknown as { startViewTransition?: unknown }).startViewTransition = startThrowBefore;
        const update2 = vi.fn();

        await runViewTransition(update2);

        expect(update2).toHaveBeenCalledTimes(1);
    });

    it('NotebookCard clears inline viewTransitionName after opening finishes', async () => {
        let resolveFinished!: () => void;
        const finished = new Promise<void>(res => {
            resolveFinished = res;
        });
        const startSpy = vi.fn((cb: () => void) => {
            cb();
            return { ready: Promise.resolve(), finished };
        });
        (document as unknown as { startViewTransition?: unknown }).startViewTransition = startSpy;

        const now = new Date().toISOString();
        const { container } = render(
            React.createElement(
                MantineProvider,
                null,
                React.createElement(NotebookCard, {
                    canvas: { id: 'c1', name: 'Morph Note', updated_at: now },
                    onClick: () => runViewTransition(() => {}),
                    onRename: async () => {},
                    onDelete: async () => {},
                })
            )
        );

        const cardTitle = screen.getByText('Morph Note');
        fireEvent.click(cardTitle);

        const coverEl = container.querySelector('[style*="view-transition-name"]') as HTMLElement | null;
        expect(coverEl).toBeTruthy();
        expect(coverEl!.style.viewTransitionName).toBe('notebook-paper');

        resolveFinished();
        await waitFor(() => {
            expect(coverEl!.style.viewTransitionName).toBe('');
        });
    });
});
