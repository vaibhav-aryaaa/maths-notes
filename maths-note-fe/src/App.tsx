import { useState, useEffect, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, useNavigate, useParams, useLocation } from 'react-router-dom';
import '@mantine/core/styles.css';
import { MantineProvider, useMantineColorScheme, createTheme, type MantineColorsTuple } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import '@mantine/notifications/styles.css';
import { SolveIQLoader } from '@/components/ui/SolveIQLoader';

// Warm amber primary palette for Mantine
const amberPalette: MantineColorsTuple = [
    '#fffbeb',
    '#fef3c7',
    '#fde68a',
    '#fcd34d',
    '#fbbf24',
    '#f59e0b',
    '#d97706',
    '#b45309',
    '#92400e',
    '#78350f'
];

const mantineTheme = createTheme({
    primaryColor: 'amber',
    colors: {
        amber: amberPalette,
    },
    defaultRadius: 6,
    fontFamily: "'Inter Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    headings: {
        fontFamily: "'Instrument Serif', Georgia, serif",
    },
});

import Home from '@/screens/home';
import Landing from '@/screens/landing';
import { AuthManager } from '@/components/AuthManager';
import { AuthProvider, useAuth } from '@/lib/AuthProvider';
import { LibraryDataProvider, useLibraryData } from '@/lib/LibraryDataContext';

const LibraryScreen = lazy(() => import('@/screens/library'));
const ShareView = lazy(() => import('@/screens/share'));
const ResetPassword = lazy(() => import('@/screens/reset-password/ResetPassword'));
const PrivacyPolicy = lazy(() => import('@/screens/legal/PrivacyPolicy'));
const TermsOfService = lazy(() => import('@/screens/legal/TermsOfService'));

import { ErrorBoundary } from '@/components/ErrorBoundary';

import '@/index.css';

const RouteFallback = () => (
    <div className="w-full h-screen flex items-center justify-center bg-[var(--lib-bg-page)]">
        <SolveIQLoader />
    </div>
);

let hasShownInitialLibrarySplash = false;

const SPLASH_MIN_MS = 400;
const SPLASH_CAP_MS = 1200;
const SPLASH_FADE_MS = 250;

export function resetInitialLibrarySplashForTests(): void {
    hasShownInitialLibrarySplash = false;
}

/**
 * On initial cold page load on `/` or `/library*` (when no cached library snapshot exists),
 * shows the minimal glowing SolveIQ loader until library data is ready (min 400 ms) or at
 * most 1200 ms, then fades out over 250 ms. Skipped on reduced motion, cache hits, or
 * signedOut / unverified auth states.
 */
export const InitialLibrarySplash = () => {
    const { status } = useAuth();
    const { status: libraryStatus, hasCachedData } = useLibraryData();
    const location = useLocation();
    const [mountedAt] = useState(() => Date.now());
    const [phase, setPhase] = useState<'active' | 'fading' | 'done'>(() => {
        if (hasShownInitialLibrarySplash || hasCachedData) {
            hasShownInitialLibrarySplash = true;
            return 'done';
        }
        const prefersReducedMotion =
            typeof window !== 'undefined' &&
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (prefersReducedMotion) {
            hasShownInitialLibrarySplash = true;
            return 'done';
        }
        return 'active';
    });

    const isEntryRoute = location.pathname === '/' || location.pathname.startsWith('/library');

    useEffect(() => {
        if (phase !== 'active') return;

        // Dismiss immediately for non-entry routes, signedOut, or unverified auth
        if (!isEntryRoute || (status !== 'loading' && status !== 'signedIn')) {
            hasShownInitialLibrarySplash = true;
            const id = window.setTimeout(() => setPhase('done'), 0);
            return () => window.clearTimeout(id);
        }

        const elapsed = Date.now() - mountedAt;
        const remainingCap = Math.max(0, SPLASH_CAP_MS - elapsed);

        // Hard cap so the splash can never get stuck
        const capTimer = window.setTimeout(() => {
            hasShownInitialLibrarySplash = true;
            setPhase('fading');
        }, remainingCap);

        let readyTimer: number | null = null;
        const isLibrarySettled =
            libraryStatus === 'ready' || libraryStatus === 'error' || hasCachedData;
        if (status === 'signedIn' && isLibrarySettled) {
            const remainingMin = Math.max(0, SPLASH_MIN_MS - elapsed);
            readyTimer = window.setTimeout(() => {
                hasShownInitialLibrarySplash = true;
                setPhase('fading');
            }, Math.min(remainingMin, remainingCap));
        }

        return () => {
            window.clearTimeout(capTimer);
            if (readyTimer !== null) window.clearTimeout(readyTimer);
        };
    }, [phase, status, libraryStatus, hasCachedData, isEntryRoute, mountedAt]);

    useEffect(() => {
        if (phase !== 'fading') return;
        const doneTimer = window.setTimeout(() => setPhase('done'), SPLASH_FADE_MS);
        return () => window.clearTimeout(doneTimer);
    }, [phase]);

    if (phase === 'done' || !isEntryRoute) return null;

    return (
        <div
            aria-hidden="true"
            className={`fixed inset-0 z-[200] flex items-center justify-center bg-[var(--lib-bg-page)] transition-opacity duration-250 ease-out ${
                phase === 'fading' ? 'opacity-0 pointer-events-none' : 'opacity-100'
            }`}
        >
            <SolveIQLoader />
        </div>
    );
};

const ThemeSync = ({ children }: { children: React.ReactNode }) => {
    const { colorScheme } = useMantineColorScheme();

    useEffect(() => {
        const root = window.document.documentElement;
        if (colorScheme === 'dark') {
            root.classList.add('dark');
            root.classList.remove('light');
        } else {
            root.classList.add('light');
            root.classList.remove('dark');
        }
    }, [colorScheme]);

    return <>{children}</>;
};

const AppContent = () => {
    const navigate = useNavigate();
    const { status } = useAuth();
    const [authModalOpened, setAuthModalOpened] = useState(false);
    const [authInitialSignUp, setAuthInitialSignUp] = useState(false);

    useEffect(() => {
        if (status === 'signedIn') {
            navigate('/library', { replace: true });
        }
    }, [status, navigate]);

    const handleStartGuest = () => {
        navigate('/canvas/guest');
    };

    const handleSignIn = () => {
        setAuthInitialSignUp(false);
        setAuthModalOpened(true);
    };

    if (status === 'loading') {
        return <RouteFallback />;
    }

    return (
        <>
            <Landing 
                onStartGuest={handleStartGuest}
                onSignIn={handleSignIn}
            />
            <AuthManager 
                modalOnly
                user={null}
                clearHistory={async () => {}}
                opened={authModalOpened}
                onOpenedChange={setAuthModalOpened}
                initialSignUp={authInitialSignUp}
            />
        </>
    );
};

const CanvasRoute = () => {
    const { id } = useParams<{ id?: string }>();
    const navigate = useNavigate();
    const isGuestRoute = id === 'guest';
    const { status } = useAuth();

    useEffect(() => {
        if (status === 'loading' || status === 'unverified') {
            return;
        }

        if (isGuestRoute) {
            if (status === 'signedIn') {
                navigate('/library', { replace: true });
            }
        } else {
            if (status === 'signedOut') {
                navigate('/', { replace: true });
            }
        }
    }, [isGuestRoute, status, navigate]);

    if (status === 'loading') {
        return <RouteFallback />;
    }

    return <Home />;
};

const App = () => {
    return (
        <MantineProvider theme={mantineTheme} defaultColorScheme="dark">
            <Notifications />
            <ThemeSync>
                <AuthProvider>
                    <LibraryDataProvider>
                        <BrowserRouter>
                            <InitialLibrarySplash />
                            <Suspense fallback={<RouteFallback />}>
                                <Routes>
                                    <Route path="/" element={<ErrorBoundary name="Home Screen"><AppContent /></ErrorBoundary>} />
                                    <Route path="/canvas/:id" element={<ErrorBoundary name="Canvas Screen"><CanvasRoute /></ErrorBoundary>} />
                                    <Route path="/library" element={<ErrorBoundary name="Library Screen"><LibraryScreen /></ErrorBoundary>} />
                                    <Route path="/library/recent" element={<ErrorBoundary name="Library Recent Screen"><LibraryScreen /></ErrorBoundary>} />
                                    <Route path="/library/favorites" element={<ErrorBoundary name="Library Favorites Screen"><LibraryScreen /></ErrorBoundary>} />
                                    <Route path="/library/trash" element={<ErrorBoundary name="Library Trash Screen"><LibraryScreen /></ErrorBoundary>} />
                                    <Route path="/library/folder/:folderId" element={<ErrorBoundary name="Library Folder Screen"><LibraryScreen /></ErrorBoundary>} />
                                    <Route path="/share/:shareId" element={<ErrorBoundary name="Share View"><ShareView /></ErrorBoundary>} />
                                    <Route path="/reset-password" element={<ErrorBoundary name="Reset Password"><ResetPassword /></ErrorBoundary>} />
                                    <Route path="/privacy" element={<ErrorBoundary name="Privacy Policy"><PrivacyPolicy /></ErrorBoundary>} />
                                    <Route path="/terms" element={<ErrorBoundary name="Terms of Service"><TermsOfService /></ErrorBoundary>} />
                                </Routes>
                            </Suspense>
                        </BrowserRouter>
                    </LibraryDataProvider>
                </AuthProvider>
            </ThemeSync>
        </MantineProvider>
    );
};

export default App;