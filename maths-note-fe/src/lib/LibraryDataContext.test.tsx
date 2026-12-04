import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { MantineProvider } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import {
    LibraryDataProvider,
    useLibraryData,
    readLibraryCache,
    writeLibraryCache,
} from './LibraryDataContext';
import LibraryScreen from '@/screens/library';
import * as canvasesApi from '@/lib/canvasesApi';

// Mock AuthProvider so tests can control user & auth status transitions cleanly
let mockAuthState = {
    user: { id: 'user-1', email: 'test@example.com' } as any,
    session: { access_token: 'tok-1' } as any,
    status: 'signedIn' as 'loading' | 'unverified' | 'signedIn' | 'signedOut',
    isDegraded: false,
};

vi.mock('@/lib/AuthProvider', () => ({
    useAuth: () => mockAuthState,
}));

vi.mock('@/hooks/useSolveHistory', () => ({
    useSolveHistory: () => ({ clearHistory: vi.fn().mockResolvedValue(undefined) }),
}));

vi.mock('@/components/AuthManager', () => ({
    AuthManager: () => <div data-testid="auth-manager" />,
}));

vi.mock('@/components/FolderFloat', () => ({
    FolderFloat: ({ label, sublabel, onFolderClick }: any) => (
        <button type="button" onClick={onFolderClick}>
            <span>{label}</span>
            <span>{sublabel}</span>
        </button>
    ),
}));

vi.mock('@/lib/canvasesApi', () => ({
    fetchFolders: vi.fn(),
    fetchCanvasesMetadata: vi.fn(),
    createFolder: vi.fn(),
    updateFolder: vi.fn(),
    deleteFolder: vi.fn(),
    createCanvas: vi.fn(),
    updateCanvas: vi.fn(),
    deleteCanvas: vi.fn(),
    fetchTrash: vi.fn(),
    restoreFolder: vi.fn(),
    restoreCanvas: vi.fn(),
    permanentlyDeleteFolder: vi.fn(),
    permanentlyDeleteCanvas: vi.fn(),
}));

const renderWithApp = (initialPath = '/library', extra?: React.ReactNode) => {
    return render(
        <MantineProvider>
            <Notifications />
            <LibraryDataProvider>
                <MemoryRouter initialEntries={[initialPath]}>
                    <Routes>
                        <Route path="/library" element={<LibraryScreen />} />
                        <Route path="/library/folder/:folderId" element={<LibraryScreen />} />
                        <Route path="/canvas/:id" element={<div>Canvas View</div>} />
                        <Route path="/" element={<div>Landing View</div>} />
                    </Routes>
                    {extra}
                </MemoryRouter>
            </LibraryDataProvider>
        </MantineProvider>
    );
};

describe('LibraryDataProvider & LibraryScreen (Task 73A)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        localStorage.clear();
        Object.defineProperty(window, 'matchMedia', {
            writable: true,
            value: vi.fn().mockImplementation((query: string) => ({
                matches: false,
                media: query,
                onchange: null,
                addListener: vi.fn(),
                removeListener: vi.fn(),
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
                dispatchEvent: vi.fn(),
            })),
        });
        mockAuthState = {
            user: { id: 'user-1', email: 'test@example.com' },
            session: { access_token: 'tok-1' },
            status: 'signedIn',
            isDegraded: false,
        };
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('navigating from root to a folder shows folder notebooks immediately without calling fetchCanvasesMetadata again or flashing root list', async () => {
        const folders = [
            { id: 'f1', user_id: 'user-1', name: 'Calculus' },
            { id: 'f2', user_id: 'user-1', name: 'Empty Folder' },
        ];
        const canvases = [
            { id: 'c1', user_id: 'user-1', folder_id: 'f1', name: 'Derivatives', updated_at: new Date().toISOString() },
            { id: 'c2', user_id: 'user-1', folder_id: null, name: 'Root Note', updated_at: new Date().toISOString() },
        ];

        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue(folders);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockResolvedValue(canvases);

        renderWithApp('/library');

        await waitFor(() => {
            expect(screen.getAllByText('Derivatives').length).toBeGreaterThan(0);
            expect(screen.getByText('Root Note')).toBeTruthy();
        });

        expect(canvasesApi.fetchCanvasesMetadata).toHaveBeenCalledTimes(1);
        expect(canvasesApi.fetchCanvasesMetadata).toHaveBeenCalledWith();

        // Click into Empty Folder ("Empty Folder")
        const emptyFolderButton = screen.getByRole('button', { name: /Empty Folder/i });
        fireEvent.click(emptyFolderButton);

        // Immediately shows empty folder state, NOT Root Note or Derivatives, and NO extra fetch
        await waitFor(() => {
            expect(screen.getByText('No notebooks yet')).toBeTruthy();
        });
        expect(screen.queryByText('Root Note')).toBeNull();
        expect(screen.queryByText('Derivatives')).toBeNull();
        expect(canvasesApi.fetchCanvasesMetadata).toHaveBeenCalledTimes(1);
    });

    it('folder with 0 notebooks shows empty state only after status === ready; before that shows skeleton', async () => {
        let resolveFolders!: (v: canvasesApi.Folder[]) => void;
        let resolveCanvases!: (v: canvasesApi.CanvasMetadata[]) => void;

        vi.mocked(canvasesApi.fetchFolders).mockImplementation(
            () => new Promise(res => { resolveFolders = res; })
        );
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockImplementation(
            () => new Promise(res => { resolveCanvases = res; })
        );

        renderWithApp('/library/folder/f-empty');

        // While loading, skeleton is visible and "No notebooks yet" is NOT shown
        expect(screen.getByTestId('library-skeleton')).toBeTruthy();
        expect(screen.queryByText('No notebooks yet')).toBeNull();

        await waitFor(() => {
            expect(typeof resolveFolders).toBe('function');
            expect(typeof resolveCanvases).toBe('function');
        });

        await act(async () => {
            resolveFolders([{ id: 'f-empty', user_id: 'user-1', name: 'Empty Folder' }]);
            resolveCanvases([]);
        });

        await waitFor(() => {
            expect(screen.getByText('No notebooks yet')).toBeTruthy();
        });
    });

    it('rejected fetch with no cache shows error block, not "No notebooks yet"; with cache keeps list and shows saved list line', async () => {
        vi.mocked(canvasesApi.fetchFolders).mockRejectedValue(new Error('Network down'));
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockRejectedValue(new Error('Network down'));

        const { unmount } = renderWithApp('/library');

        await waitFor(() => {
            expect(screen.getByText("Couldn't load your library")).toBeTruthy();
            expect(screen.getByRole('button', { name: /Try again/i })).toBeTruthy();
        });
        expect(screen.queryByText('No notebooks yet')).toBeNull();

        unmount();

        // Now seed cache and fail background refresh
        writeLibraryCache(
            'user-1',
            [{ id: 'f1', user_id: 'user-1', name: 'Algebra' }],
            [{ id: 'c1', user_id: 'user-1', folder_id: 'f1', name: 'Cached Note', updated_at: new Date().toISOString() }]
        );

        renderWithApp('/library');

        await waitFor(() => {
            expect(screen.getAllByText('Cached Note').length).toBeGreaterThan(0);
            expect(screen.getByText("Couldn't refresh. Showing saved list.")).toBeTruthy();
        });
        expect(screen.queryByText('No notebooks yet')).toBeNull();
    });

    it('folder tile counts and navbar dropdown "All Notebooks (n)" reflect total canvases in both root and folder view', async () => {
        const folders = [{ id: 'f1', user_id: 'user-1', name: 'Calculus' }];
        const canvases = [
            { id: 'c1', user_id: 'user-1', folder_id: 'f1', name: 'Note 1', updated_at: new Date().toISOString() },
            { id: 'c2', user_id: 'user-1', folder_id: 'f1', name: 'Note 2', updated_at: new Date().toISOString() },
            { id: 'c3', user_id: 'user-1', folder_id: null, name: 'Note 3', updated_at: new Date().toISOString() },
        ];

        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue(folders);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockResolvedValue(canvases);

        renderWithApp('/library');

        await waitFor(() => {
            expect(screen.getByText('2 notebooks')).toBeTruthy();
        });

        // Open Library dropdown in navbar at root -> All Notebooks (3)
        fireEvent.click(screen.getByRole('button', { name: /Library Navigation Menu/i }));
        await waitFor(() => {
            expect(screen.getByText('(3)')).toBeTruthy();
        });

        // Navigate into folder f1 -> dropdown still shows All Notebooks (3) while folder view shows 2 notebooks
        fireEvent.click(screen.getByRole('button', { name: /Calculus/i }));
        await waitFor(() => {
            expect(screen.getByText('Notebooks (2)')).toBeTruthy();
        });

        fireEvent.click(screen.getByRole('button', { name: /Library Navigation Menu/i }));
        await waitFor(() => {
            expect(screen.getByText('(3)')).toBeTruthy();
        });
    });

    it('creating, trashing, and moving a notebook updates counts without a refetch', async () => {
        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue([
            { id: 'f1', user_id: 'user-1', name: 'Calculus' },
        ]);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockResolvedValue([
            { id: 'c1', user_id: 'user-1', folder_id: null, name: 'Existing', updated_at: new Date().toISOString() },
        ]);
        vi.mocked(canvasesApi.createCanvas).mockResolvedValue({
            id: 'c2',
            user_id: 'user-1',
            folder_id: 'f1',
            name: 'Created Note',
            updated_at: new Date().toISOString(),
        });
        vi.mocked(canvasesApi.updateCanvas).mockResolvedValue({
            id: 'c1',
            user_id: 'user-1',
            folder_id: 'f1',
            name: 'Existing',
        });
        vi.mocked(canvasesApi.deleteCanvas).mockResolvedValue({ status: 'success' });

        const Harness = () => {
            const lib = useLibraryData();
            return (
                <div>
                    <span data-testid="total-count">{lib.canvases.length}</span>
                    <span data-testid="f1-count">
                        {lib.canvases.filter(c => c.folder_id === 'f1').length}
                    </span>
                    <button onClick={() => void lib.createCanvas({ name: 'Created Note', folder_id: 'f1' })}>
                        Create
                    </button>
                    <button onClick={() => void lib.moveCanvas('c1', 'f1')}>Move</button>
                    <button onClick={() => void lib.trashCanvas('c2')}>Trash</button>
                </div>
            );
        };

        render(
            <MantineProvider>
                <LibraryDataProvider>
                    <Harness />
                </LibraryDataProvider>
            </MantineProvider>
        );

        await waitFor(() => {
            expect(screen.getByTestId('total-count').textContent).toBe('1');
            expect(screen.getByTestId('f1-count').textContent).toBe('0');
        });

        await act(async () => {
            fireEvent.click(screen.getByText('Create'));
        });
        expect(screen.getByTestId('total-count').textContent).toBe('2');
        expect(screen.getByTestId('f1-count').textContent).toBe('1');

        await act(async () => {
            fireEvent.click(screen.getByText('Move'));
        });
        expect(screen.getByTestId('total-count').textContent).toBe('2');
        expect(screen.getByTestId('f1-count').textContent).toBe('2');

        await act(async () => {
            fireEvent.click(screen.getByText('Trash'));
        });
        expect(screen.getByTestId('total-count').textContent).toBe('1');
        expect(screen.getByTestId('f1-count').textContent).toBe('1');

        // Still only the initial fetch!
        expect(canvasesApi.fetchCanvasesMetadata).toHaveBeenCalledTimes(1);
    });

    it('SIGNED_OUT clears the stored snapshot', async () => {
        writeLibraryCache(
            'user-1',
            [{ id: 'f1', user_id: 'user-1', name: 'Calculus' }],
            [{ id: 'c1', user_id: 'user-1', folder_id: null, name: 'Note' }]
        );
        expect(readLibraryCache('user-1')).not.toBeNull();

        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue([]);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockResolvedValue([]);

        const { rerender } = render(
            <MantineProvider>
                <LibraryDataProvider>
                    <div />
                </LibraryDataProvider>
            </MantineProvider>
        );

        mockAuthState = {
            user: null,
            session: null,
            status: 'signedOut',
            isDegraded: false,
        };

        rerender(
            <MantineProvider>
                <LibraryDataProvider>
                    <div />
                </LibraryDataProvider>
            </MantineProvider>
        );

        await waitFor(() => {
            expect(readLibraryCache('user-1')).toBeNull();
        });
    });

    it('background refresh never sets status back to loading', async () => {
        writeLibraryCache(
            'user-1',
            [{ id: 'f1', user_id: 'user-1', name: 'Cached Folder' }],
            [{ id: 'c1', user_id: 'user-1', folder_id: null, name: 'Cached Note' }]
        );

        let resolveRefresh!: (v: canvasesApi.CanvasMetadata[]) => void;
        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue([{ id: 'f1', user_id: 'user-1', name: 'Cached Folder' }]);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockImplementation(
            () => new Promise(res => { resolveRefresh = res; })
        );

        const statuses: string[] = [];
        const StatusSpy = () => {
            const { status, isRefreshing, refresh } = useLibraryData();
            statuses.push(status);
            return (
                <div>
                    <span data-testid="status">{status}</span>
                    <span data-testid="refreshing">{String(isRefreshing)}</span>
                    <button onClick={() => void refresh()}>Refresh</button>
                </div>
            );
        };

        render(
            <MantineProvider>
                <LibraryDataProvider>
                    <StatusSpy />
                </LibraryDataProvider>
            </MantineProvider>
        );

        await waitFor(() => {
            expect(screen.getByTestId('status').textContent).toBe('ready');
            expect(screen.getByTestId('refreshing').textContent).toBe('true');
        });

        await act(async () => {
            resolveRefresh([{ id: 'c1', user_id: 'user-1', folder_id: null, name: 'Fresh Note' }]);
        });

        await waitFor(() => {
            expect(screen.getByTestId('refreshing').textContent).toBe('false');
        });

        expect(statuses).not.toContain('loading');
    });
});
