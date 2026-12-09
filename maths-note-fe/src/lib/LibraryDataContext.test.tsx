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
    invalidateLibrary,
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
    FolderFloat: ({ label, sublabel, onFolderClick, actionsMenu }: any) => (
        <div>
            <button type="button" onClick={onFolderClick}>
                <span>{label}</span>
                <span>{sublabel}</span>
            </button>
            {actionsMenu}
        </div>
    ),
}));

vi.mock('@/lib/canvasesApi', () => ({
    fetchFolders: vi.fn(),
    fetchCanvasesMetadata: vi.fn(),
    fetchCanvasThumbnailBlob: vi.fn(),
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
                        <Route path="/library/recent" element={<LibraryScreen />} />
                        <Route path="/library/favorites" element={<LibraryScreen />} />
                        <Route path="/library/trash" element={<LibraryScreen />} />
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
            expect(screen.getByText('Root Note')).toBeTruthy();
            expect(screen.queryByText('Derivatives')).toBeNull();
        });

        expect(canvasesApi.fetchCanvasesMetadata).toHaveBeenCalledTimes(1);
        expect(canvasesApi.fetchCanvasesMetadata).toHaveBeenCalledWith();

        // Click into Calculus ("Calculus") -> Derivatives appears immediately without refetch
        fireEvent.click(screen.getByRole('button', { name: /Calculus/i }));
        await waitFor(() => {
            expect(screen.getByText('Derivatives')).toBeTruthy();
            expect(screen.queryByText('Root Note')).toBeNull();
        });

        // Go back to Library and click into Empty Folder -> immediately shows empty state
        fireEvent.click(screen.getByRole('button', { name: 'Library' }));
        await waitFor(() => {
            expect(screen.getByText('Root Note')).toBeTruthy();
        });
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
            [{ id: 'c1', user_id: 'user-1', folder_id: null, name: 'Cached Note', updated_at: new Date().toISOString() }]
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
            expect(screen.getByRole('heading', { name: /Notebooks\s*2/i })).toBeTruthy();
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

    it('mounting LibraryScreen with cached data refreshes once in background, never sets loading, and renders updated name/thumbnail', async () => {
        writeLibraryCache(
            'user-1',
            [],
            [{ id: 'c1', user_id: 'user-1', folder_id: null, name: 'Old Name', thumbnail: 'old.png', updated_at: new Date().toISOString() }]
        );

        let resolveCanvases!: (v: canvasesApi.CanvasMetadata[]) => void;
        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue([]);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockImplementation(
            () => new Promise(res => { resolveCanvases = res; })
        );

        const statuses: string[] = [];
        const Spy = () => {
            const { status } = useLibraryData();
            statuses.push(status);
            return null;
        };

        renderWithApp('/library', <Spy />);

        // Cached name is shown immediately without skeleton
        expect(screen.getByText('Old Name')).toBeTruthy();
        expect(screen.queryByTestId('library-skeleton')).toBeNull();
        expect(statuses).not.toContain('loading');

        await waitFor(() => {
            expect(typeof resolveCanvases).toBe('function');
        });
        expect(canvasesApi.fetchFolders).toHaveBeenCalledTimes(1);
        expect(canvasesApi.fetchCanvasesMetadata).toHaveBeenCalledTimes(1);

        await act(async () => {
            resolveCanvases([
                { id: 'c1', user_id: 'user-1', folder_id: null, name: 'Renamed Note', thumbnail: 'new.png', updated_at: new Date().toISOString() },
            ]);
        });

        await waitFor(() => {
            expect(screen.getByText('Renamed Note')).toBeTruthy();
            const img = screen.getByAltText('Renamed Note') as HTMLImageElement;
            expect(img.getAttribute('src')).toBe('new.png');
        });
        expect(statuses).not.toContain('loading');
    });

    it('second mount while a refresh is in flight does not start a second request', async () => {
        let resolveFolders!: (v: canvasesApi.Folder[]) => void;
        let resolveCanvases!: (v: canvasesApi.CanvasMetadata[]) => void;

        vi.mocked(canvasesApi.fetchFolders).mockImplementation(
            () => new Promise(res => { resolveFolders = res; })
        );
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockImplementation(
            () => new Promise(res => { resolveCanvases = res; })
        );

        const TwoMounts = () => {
            const [mountSecond, setMountSecond] = React.useState(false);
            return (
                <div>
                    <LibraryScreen />
                    {mountSecond && <LibraryScreen />}
                    <button onClick={() => setMountSecond(true)}>Mount Second</button>
                </div>
            );
        };

        render(
            <MantineProvider>
                <Notifications />
                <LibraryDataProvider>
                    <MemoryRouter initialEntries={['/library']}>
                        <Routes>
                            <Route path="/library" element={<TwoMounts />} />
                        </Routes>
                    </MemoryRouter>
                </LibraryDataProvider>
            </MantineProvider>
        );

        await waitFor(() => {
            expect(canvasesApi.fetchCanvasesMetadata).toHaveBeenCalledTimes(1);
        });

        fireEvent.click(screen.getByText('Mount Second'));

        await act(async () => {
            await Promise.resolve();
        });

        // Deduplicated: still only 1 fetch in flight
        expect(canvasesApi.fetchFolders).toHaveBeenCalledTimes(1);
        expect(canvasesApi.fetchCanvasesMetadata).toHaveBeenCalledTimes(1);

        await act(async () => {
            resolveFolders([]);
            resolveCanvases([]);
        });
    });

    it('guest migration completion triggers store refresh and First Notebook appears without a focus event', async () => {
        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue([]);
        vi.mocked(canvasesApi.fetchCanvasesMetadata)
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([
                { id: 'c-first', user_id: 'user-1', folder_id: null, name: 'First Notebook', updated_at: new Date().toISOString() },
            ]);
        vi.mocked(canvasesApi.createCanvas).mockResolvedValue({
            id: 'c-first',
            user_id: 'user-1',
            folder_id: null,
            name: 'First Notebook',
            updated_at: new Date().toISOString(),
        });

        renderWithApp('/library');

        await waitFor(() => {
            expect(screen.getByText('No notebooks yet')).toBeTruthy();
        });

        // Simulate guest migration finishing (createCanvas + invalidateLibrary, no focus event)
        await act(async () => {
            await canvasesApi.createCanvas({ name: 'First Notebook' });
            invalidateLibrary();
        });

        await waitFor(() => {
            expect(screen.getByText('First Notebook')).toBeTruthy();
        });
        expect(canvasesApi.fetchCanvasesMetadata).toHaveBeenCalledTimes(2);
    });

    it('isSlow is never true while cached data is on screen, and is true after 3s when there is no data', async () => {
        vi.useFakeTimers();

        // 1. With cached data -> isSlow stays false even after 3.5s
        writeLibraryCache(
            'user-1',
            [],
            [{ id: 'c1', user_id: 'user-1', folder_id: null, name: 'Cached Note' }]
        );
        vi.mocked(canvasesApi.fetchFolders).mockImplementation(() => new Promise(() => {}));
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockImplementation(() => new Promise(() => {}));

        const SlowSpy = () => {
            const { isSlow } = useLibraryData();
            return <span data-testid="is-slow">{String(isSlow)}</span>;
        };

        const { unmount } = render(
            <MantineProvider>
                <LibraryDataProvider>
                    <SlowSpy />
                </LibraryDataProvider>
            </MantineProvider>
        );

        await act(async () => {
            await vi.advanceTimersByTimeAsync(3500);
        });
        expect(screen.getByTestId('is-slow').textContent).toBe('false');
        unmount();

        // 2. Without cached data -> isSlow becomes true after 3s
        localStorage.clear();
        render(
            <MantineProvider>
                <LibraryDataProvider>
                    <SlowSpy />
                </LibraryDataProvider>
            </MantineProvider>
        );

        expect(screen.getByTestId('is-slow').textContent).toBe('false');
        await act(async () => {
            await vi.advanceTimersByTimeAsync(3100);
        });
        expect(screen.getByTestId('is-slow').textContent).toBe('true');
    });

    it('opening Trash, closing it, trashing a notebook, and opening Trash again refetches and lists the notebook without showing skeleton', async () => {
        const note = { id: 'c1', user_id: 'user-1', folder_id: null, name: 'Algebra Notes', updated_at: new Date().toISOString() };
        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue([]);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockResolvedValue([note]);
        vi.mocked(canvasesApi.deleteCanvas).mockResolvedValue({ status: 'success' });
        vi.mocked(canvasesApi.fetchTrash)
            .mockResolvedValueOnce({ folders: [], canvases: [] })
            .mockResolvedValueOnce({
                folders: [],
                canvases: [{ ...note, deleted_at: new Date().toISOString() }],
            });

        const TrashHarness = () => {
            const { trashCanvas } = useLibraryData();
            return (
                <button data-testid="trash-c1" onClick={() => void trashCanvas('c1')}>
                    Trash C1
                </button>
            );
        };

        renderWithApp('/library', <TrashHarness />);

        await waitFor(() => {
            expect(screen.getByText('Algebra Notes')).toBeTruthy();
        });

        // Open Trash first time -> Trash count hidden while idle, then becomes (0)
        fireEvent.click(screen.getByRole('button', { name: /Library Navigation Menu/i }));
        await waitFor(() => {
            const trashItem = screen.getByRole('menuitem', { name: /Trash/i });
            expect(trashItem.textContent).not.toContain('(0)');
            fireEvent.click(trashItem);
        });

        await waitFor(() => {
            expect(screen.getByText('Trash is empty')).toBeTruthy();
        });
        expect(canvasesApi.fetchTrash).toHaveBeenCalledTimes(1);

        // Close Trash
        fireEvent.click(screen.getByText('Back to Library'));
        await waitFor(() => {
            expect(screen.getByText('Algebra Notes')).toBeTruthy();
        });

        // Trash the notebook
        await act(async () => {
            fireEvent.click(screen.getByTestId('trash-c1'));
        });

        // Open Trash again -> refetches and does NOT show skeleton (no Loader)
        fireEvent.click(screen.getByRole('button', { name: /Library Navigation Menu/i }));
        await waitFor(() => {
            fireEvent.click(screen.getByRole('menuitem', { name: /Trash/i, hidden: true }));
        });

        // Since trashStatus is already 'ready', no Mantine Loader skeleton should appear
        expect(document.querySelector('.mantine-Loader-root')).toBeNull();

        await waitFor(() => {
            expect(canvasesApi.fetchTrash).toHaveBeenCalledTimes(2);
            expect(screen.getByText('Algebra Notes')).toBeTruthy();
        });
    });

    it('restoreCanvas with a trashed parent folder restores to root (folder_id: null)', async () => {
        const trashedNote = {
            id: 'c-orphaned',
            user_id: 'user-1',
            folder_id: 'f-trashed',
            name: 'Orphaned Note',
            deleted_at: new Date().toISOString(),
        };
        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue([]);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockResolvedValue([]);
        vi.mocked(canvasesApi.fetchTrash).mockResolvedValue({
            folders: [{ id: 'f-trashed', user_id: 'user-1', name: 'Trashed Folder', deleted_at: new Date().toISOString() }],
            canvases: [trashedNote],
        });
        vi.mocked(canvasesApi.restoreCanvas).mockResolvedValue({ status: 'success' });

        const RestoreHarness = () => {
            const { canvases, status, refreshTrash, restoreCanvas, trashStatus } = useLibraryData();
            return (
                <div>
                    <button onClick={() => void refreshTrash()}>Load Trash</button>
                    <button onClick={() => void restoreCanvas('c-orphaned')}>Restore</button>
                    <span data-testid="lib-status">{status}</span>
                    <span data-testid="trash-status">{trashStatus}</span>
                    <span data-testid="restored-folder-id">
                        {canvases.find(c => c.id === 'c-orphaned')?.folder_id === null ? 'null' : String(canvases.find(c => c.id === 'c-orphaned')?.folder_id)}
                    </span>
                </div>
            );
        };

        render(
            <MantineProvider>
                <LibraryDataProvider>
                    <RestoreHarness />
                </LibraryDataProvider>
            </MantineProvider>
        );

        await waitFor(() => {
            expect(screen.getByTestId('lib-status').textContent).toBe('ready');
        });

        await act(async () => {
            fireEvent.click(screen.getByText('Load Trash'));
        });

        await waitFor(() => {
            expect(screen.getByTestId('trash-status').textContent).toBe('ready');
        });

        await act(async () => {
            fireEvent.click(screen.getByText('Restore'));
        });

        await waitFor(() => {
            expect(screen.getByTestId('restored-folder-id').textContent).toBe('null');
        });
    });

    it('Task 73C: empty notebook renders paper preview with no "Empty Canvas" text', async () => {
        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue([]);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockResolvedValue([
            { id: 'c1', user_id: 'user-1', folder_id: null, name: 'Blank Note', thumbnail: null, updated_at: new Date().toISOString() },
        ]);

        renderWithApp('/library');

        await waitFor(() => {
            expect(screen.getByText('Blank Note')).toBeTruthy();
        });
        expect(screen.queryByText('Empty Canvas')).toBeNull();
        expect(document.querySelector('.lib-cover-grid')).not.toBeNull();
    });

    it('Task 73C: uses formatRelativeTime for card dates, puts exact date in title, and never calls toLocaleDateString in screens/library', async () => {
        const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
        const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
        const localeDateSpy = vi.spyOn(Date.prototype, 'toLocaleDateString');
        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue([]);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockResolvedValue([
            { id: 'c1', user_id: 'user-1', folder_id: null, name: 'Dated Note', updated_at: twoHoursAgo },
            { id: 'c2', user_id: 'user-1', folder_id: null, name: 'Older Note', updated_at: tenDaysAgo },
        ]);

        renderWithApp('/library');

        await waitFor(() => {
            const dateEl = screen.getByText('Edited 2h ago');
            expect(dateEl).toBeTruthy();
            expect(dateEl.getAttribute('title')).toBeTruthy();
            expect(screen.getByText('Edited 1 week ago')).toBeTruthy();
        });
        expect(localeDateSpy).not.toHaveBeenCalled();
        localeDateSpy.mockRestore();
    });

    it('Task 73C: folder tile says "1 notebook" for one and "n notebooks" otherwise', async () => {
        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue([
            { id: 'f1', user_id: 'user-1', name: 'Single' },
            { id: 'f2', user_id: 'user-1', name: 'Multiple' },
        ]);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockResolvedValue([
            { id: 'c1', user_id: 'user-1', folder_id: 'f1', name: 'N1', updated_at: new Date().toISOString() },
            { id: 'c2', user_id: 'user-1', folder_id: 'f2', name: 'N2', updated_at: new Date().toISOString() },
            { id: 'c3', user_id: 'user-1', folder_id: 'f2', name: 'N3', updated_at: new Date().toISOString() },
        ]);

        renderWithApp('/library');

        await waitFor(() => {
            expect(screen.getByText('1 notebook')).toBeTruthy();
            expect(screen.getByText('2 notebooks')).toBeTruthy();
        });
    });

    it('Task 73C: when recent equals all, no "View all" link is shown and heading is "Notebooks"', async () => {
        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue([]);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockResolvedValue([
            { id: 'c1', user_id: 'user-1', folder_id: null, name: 'Note A', updated_at: new Date().toISOString() },
            { id: 'c2', user_id: 'user-1', folder_id: null, name: 'Note B', updated_at: new Date().toISOString() },
        ]);

        renderWithApp('/library');

        await waitFor(() => {
            expect(screen.getByText('Note A')).toBeTruthy();
        });
        expect(screen.queryByText(/View all/i)).toBeNull();
        expect(screen.getByRole('heading', { name: /Notebooks\s*2/i })).toBeTruthy();
    });

    it('Task 73C: card menu button has aria-label="Notebook options" and is focusable', async () => {
        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue([]);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockResolvedValue([
            { id: 'c1', user_id: 'user-1', folder_id: null, name: 'Focusable Note', updated_at: new Date().toISOString() },
        ]);

        renderWithApp('/library');

        await waitFor(() => {
            expect(screen.getByText('Focusable Note')).toBeTruthy();
        });

        const menuBtn = screen.getByRole('button', { name: 'Notebook options' });
        expect(menuBtn).toBeTruthy();
        menuBtn.focus();
        expect(document.activeElement).toBe(menuBtn);
    });

    it('Task 73D: search input has placeholder "Search notebooks" and aria-label, and old text is gone', async () => {
        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue([]);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockResolvedValue([]);

        renderWithApp('/library');

        await waitFor(() => {
            const input = screen.getByRole('textbox', { name: 'Search notebooks' });
            expect(input).toBeTruthy();
            expect(input.getAttribute('placeholder')).toBe('Search notebooks');
        });
        expect(screen.queryByPlaceholderText(/models, datasets/i)).toBeNull();
    });

    it('Task 73D: layout, favourites, and theme buttons update aria-label with state and favourites has aria-pressed', async () => {
        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue([]);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockResolvedValue([]);

        renderWithApp('/library');

        await waitFor(() => {
            expect(screen.getByRole('button', { name: 'Switch to list view' })).toBeTruthy();
        });

        const layoutBtn = screen.getByRole('button', { name: 'Switch to list view' });
        fireEvent.click(layoutBtn);
        expect(screen.getByRole('button', { name: 'Switch to grid view' })).toBeTruthy();

        const favBtn = screen.getByRole('button', { name: 'Open Favourites' });
        expect(favBtn.getAttribute('aria-current')).toBeNull();
        fireEvent.click(favBtn);
        await waitFor(() => {
            expect(favBtn.getAttribute('aria-current')).toBe('page');
        });

        const themeBtn = screen.getByRole('button', { name: /Switch to (dark|light) mode/i });
        const initialThemeLabel = themeBtn.getAttribute('aria-label');
        fireEvent.click(themeBtn);
        expect(themeBtn.getAttribute('aria-label')).not.toBe(initialThemeLabel);
    });

    it('Task 73D: inside a folder, breadcrumb reads "Library" (button) then folder name (not a button)', async () => {
        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue([
            { id: 'f1', user_id: 'user-1', name: 'Calculus' },
        ]);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockResolvedValue([]);

        renderWithApp('/library/folder/f1');

        await waitFor(() => {
            const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
            expect(nav).toBeTruthy();
            const libBtn = screen.getByRole('button', { name: 'Library' });
            expect(nav.contains(libBtn)).toBe(true);
            expect(screen.queryByRole('button', { name: 'Calculus' })).toBeNull();
            expect(nav.textContent).toContain('Calculus');
        });
    });

    it('Task 73D: notebook card menu, heart, and folder menu are reachable with Tab (focusable and not tabIndex=-1)', async () => {
        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue([
            { id: 'f1', user_id: 'user-1', name: 'Calculus' },
        ]);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockResolvedValue([
            { id: 'c1', user_id: 'user-1', folder_id: null, name: 'Note 1', updated_at: new Date().toISOString() },
        ]);

        renderWithApp('/library');

        await waitFor(() => {
            expect(screen.getByText('Note 1')).toBeTruthy();
        });

        const cardMenu = screen.getByRole('button', { name: 'Notebook options' });
        const heartBtn = screen.getByRole('button', { name: 'Add to favorites' });
        const folderMenu = screen.getByRole('button', { name: 'Folder options' });

        for (const el of [cardMenu, heartBtn, folderMenu]) {
            expect(el.getAttribute('tabindex')).not.toBe('-1');
            el.focus();
            expect(document.activeElement).toBe(el);
        }
    });

    it('Task 74D: each of the 5 URLs renders its view and unknown folder shows "Folder not found"', async () => {
        const folders = [{ id: 'f1', user_id: 'user-1', name: 'Calculus' }];
        const now = new Date().toISOString();
        const canvases = [
            { id: 'c1', user_id: 'user-1', folder_id: 'f1', name: 'Folder Note', updated_at: now, is_favorite: true },
            { id: 'c2', user_id: 'user-1', folder_id: null, name: 'Unfiled Note', updated_at: now, is_favorite: false },
        ];
        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue(folders);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockResolvedValue(canvases);
        vi.mocked(canvasesApi.fetchTrash).mockResolvedValue({ folders: [], canvases: [] });

        // 1. /library
        const r1 = renderWithApp('/library');
        await waitFor(() => {
            expect(screen.getByText('Unfiled Note')).toBeTruthy();
        });
        r1.unmount();

        // 2. /library/folder/f1
        const r2 = renderWithApp('/library/folder/f1');
        await waitFor(() => {
            expect(screen.getByText('Folder Note')).toBeTruthy();
        });
        r2.unmount();

        // 3. /library/recent
        const r3 = renderWithApp('/library/recent');
        await waitFor(() => {
            expect(screen.getByRole('heading', { name: /Recent notebooks/i })).toBeTruthy();
        });
        r3.unmount();

        // 4. /library/favorites
        const r4 = renderWithApp('/library/favorites');
        await waitFor(() => {
            expect(screen.getByRole('heading', { name: /Favourites/i })).toBeTruthy();
            expect(screen.getByText('Folder Note')).toBeTruthy();
        });
        r4.unmount();

        // 5. /library/trash
        const r5 = renderWithApp('/library/trash');
        await waitFor(() => {
            expect(screen.getByRole('heading', { name: 'Trash' })).toBeTruthy();
        });
        r5.unmount();

        // 6. Unknown folder
        renderWithApp('/library/folder/does-not-exist');
        await waitFor(() => {
            expect(screen.getByText('Folder not found')).toBeTruthy();
        });
    });

    it('Task 74D: Library hides foldered notebooks, Recent includes foldered & excludes >30d, Favourites includes starred from any folder', async () => {
        const now = new Date().toISOString();
        const old = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString();
        const folders = [{ id: 'f1', user_id: 'user-1', name: 'Calculus' }];
        const canvases = [
            { id: 'c1', user_id: 'user-1', folder_id: 'f1', name: 'Recent In Folder', updated_at: now, is_favorite: true },
            { id: 'c2', user_id: 'user-1', folder_id: null, name: 'Old Unfiled', updated_at: old, is_favorite: true },
        ];
        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue(folders);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockResolvedValue(canvases);

        // Library shows Old Unfiled (unfiled!) and hides Recent In Folder
        const rLib = renderWithApp('/library');
        await waitFor(() => {
            expect(screen.getByText('Old Unfiled')).toBeTruthy();
            expect(screen.queryByText('Recent In Folder')).toBeNull();
        });
        rLib.unmount();

        // Recent shows Recent In Folder (with folder badge) and excludes Old Unfiled (>30d)
        const rRecent = renderWithApp('/library/recent');
        await waitFor(() => {
            expect(screen.getByText('Recent In Folder')).toBeTruthy();
            expect(screen.getByRole('button', { name: 'In folder Calculus' })).toBeTruthy();
            expect(screen.queryByText('Old Unfiled')).toBeNull();
        });
        rRecent.unmount();

        // Favourites shows both starred notebooks regardless of folder
        renderWithApp('/library/favorites');
        await waitFor(() => {
            expect(screen.getByText('Recent In Folder')).toBeTruthy();
            expect(screen.getByText('Old Unfiled')).toBeTruthy();
        });
    });

    it('Task 74D: global search from Library finds foldered notebook, shows folder label, and clicking label opens folder', async () => {
        const now = new Date().toISOString();
        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue([
            { id: 'f1', user_id: 'user-1', name: 'Calculus' },
        ]);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockResolvedValue([
            { id: 'c1', user_id: 'user-1', folder_id: 'f1', name: 'Hidden Integral', updated_at: now },
            { id: 'c2', user_id: 'user-1', folder_id: null, name: 'Root Scratchpad', updated_at: now },
        ]);

        renderWithApp('/library');

        await waitFor(() => {
            expect(screen.getByText('Root Scratchpad')).toBeTruthy();
        });

        const searchInput = screen.getByRole('textbox', { name: 'Search notebooks' });
        fireEvent.change(searchInput, { target: { value: 'Integral' } });

        await waitFor(() => {
            expect(screen.getByText('Hidden Integral')).toBeTruthy();
        });

        const folderBadge = screen.getByRole('button', { name: 'In folder Calculus' });
        fireEvent.click(folderBadge);

        await waitFor(() => {
            const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
            expect(nav.textContent).toContain('Calculus');
        });
    });

    it('Task 74D: moving a notebook into/out of a folder updates views, tile counts, and dropdown counts without refetching', async () => {
        const now = new Date().toISOString();
        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue([
            { id: 'f1', user_id: 'user-1', name: 'Calculus' },
        ]);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockResolvedValue([
            { id: 'c1', user_id: 'user-1', folder_id: null, name: 'Movable Note', updated_at: now },
        ]);
        vi.mocked(canvasesApi.updateCanvas).mockResolvedValue({
            id: 'c1',
            user_id: 'user-1',
            folder_id: 'f1',
            name: 'Movable Note',
        });

        renderWithApp('/library');

        await waitFor(() => {
            expect(screen.getByText('Movable Note')).toBeTruthy();
            expect(screen.getByText('0 notebooks')).toBeTruthy();
        });

        // Open card menu -> Move to folder -> Calculus
        fireEvent.click(screen.getByRole('button', { name: 'Notebook options' }));
        fireEvent.click(screen.getByText('Move to folder'));
        await waitFor(() => {
            expect(screen.getByText('No folder (Library)')).toBeTruthy();
        });
        fireEvent.click(screen.getByRole('button', { name: 'Calculus' }));

        await waitFor(() => {
            expect(screen.getByText('1 notebook')).toBeTruthy();
            expect(screen.getByText('No notebooks outside folders')).toBeTruthy();
        });

        // Dropdown counts reflect Library (0), Recent (1), Favourites (0), Trash hidden
        fireEvent.click(screen.getByRole('button', { name: /Library Navigation Menu/i }));
        await waitFor(() => {
            const libItem = screen.getByRole('menuitem', { name: /Library/i, hidden: true });
            const recentItem = screen.getByRole('menuitem', { name: /Recent/i, hidden: true });
            const trashItem = screen.getByRole('menuitem', { name: /Trash/i, hidden: true });
            expect(libItem.textContent).toContain('(0)');
            expect(recentItem.textContent).toContain('(1)');
            expect(trashItem.textContent).not.toContain('(0)');
        });

        expect(canvasesApi.fetchCanvasesMetadata).toHaveBeenCalledTimes(1);
    });

    it('Task 75A: moving a notebook does not change its Edited text or Recent position', async () => {
        const recentTs = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(); // 2 days ago
        const newerTs = new Date(Date.now() - 60 * 60 * 1000).toISOString(); // 1 hour ago
        const now = new Date().toISOString();

        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue([
            { id: 'f1', user_id: 'user-1', name: 'Calculus' },
        ]);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockResolvedValue([
            {
                id: 'c1',
                user_id: 'user-1',
                folder_id: null,
                name: 'Older Note',
                updated_at: recentTs,
                content_updated_at: recentTs,
            },
            {
                id: 'c2',
                user_id: 'user-1',
                folder_id: null,
                name: 'Newer Note',
                updated_at: newerTs,
                content_updated_at: newerTs,
            },
        ]);
        vi.mocked(canvasesApi.updateCanvas).mockResolvedValue({
            id: 'c1',
            user_id: 'user-1',
            folder_id: 'f1',
            name: 'Older Note',
            updated_at: now,
            content_updated_at: recentTs,
        });

        renderWithApp('/library/recent');

        await waitFor(() => {
            expect(screen.getByText('Older Note')).toBeTruthy();
            expect(screen.getByText('Newer Note')).toBeTruthy();
        });

        const expectNewerBeforeOlder = () => {
            const olderEl = screen.getByText('Older Note');
            const newerEl = screen.getByText('Newer Note');
            expect(newerEl.compareDocumentPosition(olderEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        };
        expectNewerBeforeOlder();
        const olderEditedLabel = screen.getByText(/2\s*(?:d|days?)\s*ago/i).textContent!;
        expect(olderEditedLabel).toBeTruthy();

        // Move Older Note into Calculus
        const menuButtons = screen.getAllByRole('button', { name: 'Notebook options' });
        fireEvent.click(menuButtons[1]); // Older Note is second
        fireEvent.click(screen.getByText('Move to folder'));
        await waitFor(() => {
            expect(screen.getByText('No folder (Library)')).toBeTruthy();
        });
        fireEvent.click(screen.getByRole('button', { name: 'Calculus' }));

        await waitFor(() => {
            expect(screen.getByRole('button', { name: 'In folder Calculus' })).toBeTruthy();
        });

        // Order and edited label remain unchanged
        expectNewerBeforeOlder();
        expect(screen.getByText(olderEditedLabel)).toBeTruthy();
    });

    it('Task 75A/74: changing route clears search and searching in Trash filters trash items', async () => {
        const now = new Date().toISOString();
        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue([]);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockResolvedValue([
            { id: 'c1', user_id: 'user-1', folder_id: null, name: 'Active Algebra', updated_at: now, content_updated_at: now },
        ]);
        vi.mocked(canvasesApi.fetchTrash).mockResolvedValue({
            folders: [],
            canvases: [
                { id: 't1', user_id: 'user-1', folder_id: null, name: 'Trashed Geometry', deleted_at: now },
                { id: 't2', user_id: 'user-1', folder_id: null, name: 'Trashed Calculus', deleted_at: now },
            ],
        });

        renderWithApp('/library');

        await waitFor(() => {
            expect(screen.getByText('Active Algebra')).toBeTruthy();
        });

        const searchInput = screen.getByRole('textbox', { name: 'Search notebooks' }) as HTMLInputElement;
        fireEvent.change(searchInput, { target: { value: 'Algebra' } });
        expect(searchInput.value).toBe('Algebra');

        // Navigate to Trash via dropdown menu -> search clears
        fireEvent.click(screen.getByRole('button', { name: /Library Navigation Menu/i }));
        await waitFor(() => {
            expect(screen.getByRole('menuitem', { name: /Trash/i, hidden: true })).toBeTruthy();
        });
        fireEvent.click(screen.getByRole('menuitem', { name: /Trash/i, hidden: true }));

        await waitFor(() => {
            expect(screen.getByText('Trashed Geometry')).toBeTruthy();
            expect(screen.getByText('Trashed Calculus')).toBeTruthy();
        });
        expect((screen.getByRole('textbox', { name: 'Search notebooks' }) as HTMLInputElement).value).toBe('');

        // Searching in Trash filters trash items only, never showing Active Algebra
        fireEvent.change(screen.getByRole('textbox', { name: 'Search notebooks' }), { target: { value: 'Geometry' } });
        await waitFor(() => {
            expect(screen.getByText('Trashed Geometry')).toBeTruthy();
            expect(screen.queryByText('Trashed Calculus')).toBeNull();
            expect(screen.queryByText('Active Algebra')).toBeNull();
        });
    });

    it('Task 75B: optimistic favourite toggle updates immediately and rolls back with toast on failure', async () => {
        const now = new Date().toISOString();
        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue([]);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockResolvedValue([
            { id: 'c1', user_id: 'user-1', folder_id: null, name: 'Star Note', updated_at: now, is_favorite: false },
        ]);

        let rejectPatch!: (err: Error) => void;
        vi.mocked(canvasesApi.updateCanvas).mockImplementation(
            () => new Promise((_, reject) => {
                rejectPatch = reject;
            })
        );

        renderWithApp('/library');

        await waitFor(() => {
            expect(screen.getByText('Star Note')).toBeTruthy();
        });

        const favBtn = screen.getByRole('button', { name: 'Add to favorites' });
        fireEvent.click(favBtn);

        // Optimistic update: button label switches to Remove from favorites immediately
        await waitFor(() => {
            expect(screen.getByRole('button', { name: 'Remove from favorites' })).toBeTruthy();
        });

        // Reject PATCH -> rolls back and shows error toast
        rejectPatch(new Error('Network error'));

        await waitFor(() => {
            expect(screen.getByRole('button', { name: 'Add to favorites' })).toBeTruthy();
            expect(screen.getByText('Failed to update favourite')).toBeTruthy();
        });
    });

    it('Task 75B: migrates math_note_favorites once on first load for existing canvases only', async () => {
        const now = new Date().toISOString();
        localStorage.setItem('math_note_favorites', JSON.stringify(['c1', 'nonexistent-id']));
        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue([]);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockResolvedValue([
            { id: 'c1', user_id: 'user-1', folder_id: null, name: 'Migrated Note', updated_at: now, is_favorite: false },
        ]);
        vi.mocked(canvasesApi.updateCanvas).mockResolvedValue({
            id: 'c1',
            user_id: 'user-1',
            folder_id: null,
            name: 'Migrated Note',
            is_favorite: true,
        });

        renderWithApp('/library/favorites');

        await waitFor(() => {
            expect(screen.getByText('Migrated Note')).toBeTruthy();
        });

        // Only 'c1' (existing canvas) is patched, not 'nonexistent-id'
        expect(canvasesApi.updateCanvas).toHaveBeenCalledTimes(1);
        expect(canvasesApi.updateCanvas).toHaveBeenCalledWith('c1', { is_favorite: true });
        expect(localStorage.getItem('math_note_favorites')).toBeNull();
    });

    it('Task 75C: lazy-loads thumbnail blob via fetchCanvasThumbnailBlob when has_thumbnail is true', async () => {
        const now = new Date().toISOString();
        const origCreate = URL.createObjectURL;
        const origRevoke = URL.revokeObjectURL;
        URL.createObjectURL = vi.fn(() => 'blob:mock-thumb-url');
        URL.revokeObjectURL = vi.fn();

        try {
            vi.mocked(canvasesApi.fetchFolders).mockResolvedValue([]);
            vi.mocked(canvasesApi.fetchCanvasesMetadata).mockResolvedValue([
                {
                    id: 'c-thumb',
                    user_id: 'user-1',
                    folder_id: null,
                    name: 'Lazy Thumb Note',
                    has_thumbnail: true,
                    thumbnail_version: now,
                    updated_at: now,
                },
            ]);
            vi.mocked(canvasesApi.fetchCanvasThumbnailBlob).mockResolvedValue(
                new Blob(['png'], { type: 'image/png' })
            );

            renderWithApp('/library');

            await waitFor(() => {
                expect(screen.getByText('Lazy Thumb Note')).toBeTruthy();
            });

            await waitFor(() => {
                const img = screen.getByAltText('Lazy Thumb Note') as HTMLImageElement;
                expect(img.src).toContain('blob:mock-thumb-url');
            });
            expect(canvasesApi.fetchCanvasThumbnailBlob).toHaveBeenCalledWith('c-thumb', now);
        } finally {
            URL.createObjectURL = origCreate;
            URL.revokeObjectURL = origRevoke;
        }
    });

    it('Task 75D: v2 snapshot deletes v1 keys, strips thumbnails, and logs one warn on quota error', () => {
        localStorage.setItem('solveiq_library_cache_v1_user-1', JSON.stringify({ folders: [], canvases: [] }));
        expect(readLibraryCache('user-1')).toBeNull();
        expect(localStorage.getItem('solveiq_library_cache_v1_user-1')).toBeNull();

        writeLibraryCache(
            'user-1',
            [{ id: 'f1', user_id: 'user-1', name: 'Algebra' }],
            [
                {
                    id: 'c1',
                    user_id: 'user-1',
                    folder_id: 'f1',
                    name: 'Note 1',
                    thumbnail: 'data:image/png;base64,huge-payload',
                },
            ]
        );

        const rawV2 = localStorage.getItem('solveiq_library_cache_v2_user-1');
        expect(rawV2).toBeTruthy();
        expect(rawV2).not.toContain('huge-payload');
        const parsed = JSON.parse(rawV2!);
        expect(parsed.canvases[0].thumbnail).toBeUndefined();
        expect(parsed.canvases[0].has_thumbnail).toBe(true);

        // Quota error logs one console.warn and does not retry infinitely
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new DOMException('QuotaExceededError', 'QuotaExceededError');
        });

        try {
            writeLibraryCache('user-1', [], []);
            writeLibraryCache('user-1', [], []);
            expect(warnSpy).toHaveBeenCalledTimes(1);
            expect(setItemSpy).toHaveBeenCalledTimes(2);
        } finally {
            warnSpy.mockRestore();
            setItemSpy.mockRestore();
        }
    });

    it('Task 75E: 409 limit error on create notebook shows inline modal error and toast', async () => {
        vi.mocked(canvasesApi.fetchFolders).mockResolvedValue([]);
        vi.mocked(canvasesApi.fetchCanvasesMetadata).mockResolvedValue([]);
        vi.mocked(canvasesApi.createCanvas).mockRejectedValue({
            response: {
                status: 409,
                data: {
                    detail: "You've reached the limit of 200 notebooks. Delete some to continue.",
                },
            },
        });

        renderWithApp('/library');

        await waitFor(() => {
            expect(screen.getByRole('button', { name: 'Create Notebook' })).toBeTruthy();
        });

        fireEvent.click(screen.getByRole('button', { name: 'Create Notebook' }));
        await waitFor(() => {
            expect(screen.getByPlaceholderText(/Notebook name/i)).toBeTruthy();
        });

        fireEvent.change(screen.getByPlaceholderText(/Notebook name/i), {
            target: { value: 'Notebook 201' },
        });
        fireEvent.submit(screen.getByPlaceholderText(/Notebook name/i).closest('form')!);

        await waitFor(() => {
            const matches = screen.getAllByText(
                "You've reached the limit of 200 notebooks. Delete some to continue."
            );
            // Shown both inline in the modal and in the toast notification
            expect(matches.length).toBeGreaterThanOrEqual(2);
            expect(screen.getByText('Notebook limit reached')).toBeTruthy();
        });
    });

    it('fetchCanvasThumbnailBlob requests /canvases/{id}/thumbnail?v=<thumbnail_version>', async () => {
        const realApi = await vi.importActual<typeof import('@/lib/canvasesApi')>('@/lib/canvasesApi');
        const origFetch = globalThis.fetch;
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            blob: async () => new Blob(['png'], { type: 'image/png' }),
        });
        globalThis.fetch = fetchMock as unknown as typeof fetch;

        try {
            const version = '2026-12-08T10:00:00+00:00';
            await realApi.fetchCanvasThumbnailBlob('canvas-123', version, 'tok-abc');
            expect(fetchMock).toHaveBeenCalledTimes(1);
            const [calledUrl, calledInit] = fetchMock.mock.calls[0];
            expect(calledUrl).toContain(`/canvases/canvas-123/thumbnail?v=${encodeURIComponent(version)}`);
            expect(calledInit.headers.Authorization).toBe('Bearer tok-abc');
        } finally {
            globalThis.fetch = origFetch;
        }
    });
});
