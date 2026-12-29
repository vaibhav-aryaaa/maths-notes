import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { MantineProvider } from '@mantine/core';
import { InitialLibrarySplash, resetInitialLibrarySplashForTests } from './App';
import Landing from '@/screens/landing';

let mockAuthStatus: 'loading' | 'unverified' | 'signedIn' | 'signedOut' = 'loading';
let mockLibraryState = {
    status: 'loading' as 'idle' | 'loading' | 'ready' | 'error',
    hasCachedData: false,
};

vi.mock('@/lib/AuthProvider', () => ({
    AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    useAuth: () => ({
        user: mockAuthStatus === 'signedIn' ? { id: 'u1' } : null,
        session: null,
        status: mockAuthStatus,
        isDegraded: false,
    }),
}));

vi.mock('@/lib/LibraryDataContext', () => ({
    LibraryDataProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    useLibraryData: () => mockLibraryState,
}));

vi.mock('@/components/CursorGrid', () => ({
    default: () => null,
}));

vi.mock('@/components/TextLoop', () => ({
    default: () => null,
}));

const renderSplash = (initialPath = '/library') =>
    render(
        <MantineProvider>
            <MemoryRouter initialEntries={[initialPath]}>
                <InitialLibrarySplash />
            </MemoryRouter>
        </MantineProvider>
    );

describe('Task 78A: InitialLibrarySplash & Landing guest loader', () => {
    const origMatchMedia = window.matchMedia;

    beforeEach(() => {
        vi.useFakeTimers();
        resetInitialLibrarySplashForTests();
        mockAuthStatus = 'loading';
        mockLibraryState = { status: 'loading', hasCachedData: false };
        window.matchMedia = vi.fn().mockImplementation((query: string) => ({
            matches: false,
            media: query,
            onchange: null,
            addListener: vi.fn(),
            removeListener: vi.fn(),
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            dispatchEvent: vi.fn(),
        }));
    });

    afterEach(() => {
        vi.useRealTimers();
        window.matchMedia = origMatchMedia;
    });

    it('is not rendered when prefers-reduced-motion is enabled', () => {
        window.matchMedia = vi.fn().mockImplementation((query: string) => ({
            matches: query.includes('prefers-reduced-motion'),
            media: query,
            onchange: null,
            addListener: vi.fn(),
            removeListener: vi.fn(),
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            dispatchEvent: vi.fn(),
        }));

        mockAuthStatus = 'signedIn';
        renderSplash('/library');
        expect(screen.queryByTestId('solveiq-loader')).toBeNull();
    });

    it('is dismissed after the 1200ms cap + 250ms fade when library never becomes ready', () => {
        renderSplash('/library');
        expect(screen.getByTestId('solveiq-loader')).toBeTruthy();

        // Still visible before 1200ms + 250ms
        act(() => {
            vi.advanceTimersByTime(1199);
        });
        expect(screen.getByTestId('solveiq-loader')).toBeTruthy();

        // At 1200ms starts fading; +250ms fade unmounts it
        act(() => {
            vi.advanceTimersByTime(2);
        });
        act(() => {
            vi.advanceTimersByTime(250);
        });
        expect(screen.queryByTestId('solveiq-loader')).toBeNull();
    });

    it('dismisses no earlier than 400ms and as soon as data is ready after that', () => {
        mockAuthStatus = 'signedIn';
        mockLibraryState = { status: 'loading', hasCachedData: false };
        const { rerender } = renderSplash('/library');
        expect(screen.getByTestId('solveiq-loader')).toBeTruthy();

        // Data becomes ready at 100ms
        act(() => {
            vi.advanceTimersByTime(100);
        });
        mockLibraryState = { status: 'ready', hasCachedData: false };
        rerender(
            <MantineProvider>
                <MemoryRouter initialEntries={['/library']}>
                    <InitialLibrarySplash />
                </MemoryRouter>
            </MantineProvider>
        );

        // At 350ms (before 400ms min), still active
        act(() => {
            vi.advanceTimersByTime(250);
        });
        expect(screen.getByTestId('solveiq-loader')).toBeTruthy();

        // Passes 400ms min -> starts fading; +250ms fade -> dismissed
        act(() => {
            vi.advanceTimersByTime(51);
        });
        act(() => {
            vi.advanceTimersByTime(250);
        });
        expect(screen.queryByTestId('solveiq-loader')).toBeNull();
    });

    it('dismisses immediately for unverified and signedOut statuses', () => {
        mockAuthStatus = 'unverified';
        const r1 = renderSplash('/library');
        act(() => {
            vi.advanceTimersByTime(1);
        });
        expect(screen.queryByTestId('solveiq-loader')).toBeNull();
        r1.unmount();

        resetInitialLibrarySplashForTests();
        mockAuthStatus = 'signedOut';
        renderSplash('/');
        act(() => {
            vi.advanceTimersByTime(1);
        });
        expect(screen.queryByTestId('solveiq-loader')).toBeNull();
    });

    it('Landing: clicking Try as guest shows loader outside fading wrapper, calls onStartGuest, and restores on throw', () => {
        const onStartGuest = vi.fn(() => {
            throw new Error('Navigation failed');
        });

        render(
            <MantineProvider>
                <Landing onStartGuest={onStartGuest} />
            </MantineProvider>
        );

        const guestBtn = screen.getByRole('button', { name: /Try solveIQ whiteboard math canvas as guest/i });
        fireEvent.click(guestBtn);

        // Loader is visible and NOT inside an opacity-0 parent
        const loader = screen.getByTestId('solveiq-loader');
        expect(loader).toBeTruthy();
        expect(loader.closest('.opacity-0')).toBeNull();

        // After 200ms delay, onStartGuest is called; throwing restores the page
        act(() => {
            vi.advanceTimersByTime(200);
        });
        expect(onStartGuest).toHaveBeenCalledTimes(1);
        expect(screen.queryByTestId('solveiq-loader')).toBeNull();
    });
});
