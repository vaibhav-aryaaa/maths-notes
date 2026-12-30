import React, { useEffect, useRef, useState } from 'react';
import { Modal, TextInput, PasswordInput, Button, Text, Group, Stack, Alert, LoadingOverlay, Menu, useMantineColorScheme } from '@mantine/core';
import { supabase } from '@/lib/supabase';
import { notifications } from '@mantine/notifications';
import { LogOut, Trash2, Cloud, Mail, Lock, User as UserIcon, X, LogIn, Shield, FileText } from 'lucide-react';
import { Wordmark } from '@/components/ui/Wordmark';

import type { User } from '@supabase/supabase-js';

const GOOGLE_CLIENT_ID =
    import.meta.env.VITE_GOOGLE_CLIENT_ID ||
    '234566954158-u1glq24eq2mfg3i59pi8qvtmcrv91kim.apps.googleusercontent.com';

interface GoogleCredentialResponse {
    credential: string;
}

declare global {
    interface Window {
        google?: {
            accounts?: {
                id?: {
                    initialize: (config: {
                        client_id: string;
                        nonce?: string;
                        callback: (response: GoogleCredentialResponse) => void;
                    }) => void;
                    renderButton: (
                        parent: HTMLElement,
                        options: {
                            theme?: 'outline' | 'filled_blue' | 'filled_black';
                            size?: 'large' | 'medium' | 'small';
                            width?: number;
                            text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
                            shape?: 'rectangular' | 'pill' | 'circle' | 'square';
                        }
                    ) => void;
                };
            };
        };
    }
}

async function generateGoogleNonce(): Promise<{ nonce: string; hashedNonce: string }> {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    const nonce = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    const hashBuffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce));
    const hashedNonce = Array.from(new Uint8Array(hashBuffer), (b) =>
        b.toString(16).padStart(2, '0')
    ).join('');
    return { nonce, hashedNonce };
}

interface AuthManagerProps {
    user?: User | null;
    clearHistory?: () => Promise<void>;
    isFocusMode?: boolean;
    opened?: boolean;
    onOpenedChange?: (opened: boolean) => void;
    initialSignUp?: boolean;
    modalOnly?: boolean;
    pillTrigger?: boolean;
}

export function AuthManager({
    user = null,
    clearHistory = async () => {},
    isFocusMode = false,
    opened: externalOpened,
    onOpenedChange,
    initialSignUp = false,
    modalOnly = false,
    pillTrigger = false
}: AuthManagerProps) {
    const [internalOpened, setInternalOpened] = useState(false);
    const isControlled = typeof externalOpened === 'boolean';
    const opened = isControlled ? externalOpened : internalOpened;

    const setOpened = (open: boolean) => {
        if (onOpenedChange) {
            onOpenedChange(open);
        }
        if (!isControlled) {
            setInternalOpened(open);
        }
    };

    const [prevInitialSignUp, setPrevInitialSignUp] = useState(initialSignUp);
    const [isSignUp, setIsSignUp] = useState(initialSignUp);

    if (prevInitialSignUp !== initialSignUp) {
        setPrevInitialSignUp(initialSignUp);
        setIsSignUp(initialSignUp);
    }
    const [isForgotPassword, setIsForgotPassword] = useState(false);
    const [regDisplayName, setRegDisplayName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [loading, setLoading] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [confirmPurge, setConfirmPurge] = useState(false);

    const { colorScheme } = useMantineColorScheme();
    const googleBtnRef = useRef<HTMLDivElement | null>(null);
    const [gsiRendered, setGsiRendered] = useState(false);
    const onOpenedChangeRef = useRef(onOpenedChange);
    useEffect(() => {
        onOpenedChangeRef.current = onOpenedChange;
    }, [onOpenedChange]);

    useEffect(() => {
        if (!supabase || user || !opened || isForgotPassword) return;
        let cancelled = false;
        let rendered = false;

        const tryRenderGoogleButton = async () => {
            if (rendered || cancelled) return;
            const gsi = window.google?.accounts?.id;
            const container = googleBtnRef.current;
            if (!gsi || !container) return;

            rendered = true;
            try {
                const { nonce, hashedNonce } = await generateGoogleNonce();
                if (cancelled || !googleBtnRef.current) return;

                gsi.initialize({
                    client_id: GOOGLE_CLIENT_ID,
                    nonce: hashedNonce,
                    callback: async (response: GoogleCredentialResponse) => {
                        setLoading(true);
                        setErrorMsg(null);
                        try {
                            const { error } = await supabase!.auth.signInWithIdToken({
                                provider: 'google',
                                token: response.credential,
                                nonce,
                            });
                            if (error) throw error;
                            notifications.show({
                                title: 'Signed In Successfully',
                                message: 'Welcome back! Your history is now synced.',
                                color: 'amber',
                            });
                            onOpenedChangeRef.current?.(false);
                            if (!isControlled) setInternalOpened(false);
                        } catch (err: any) {
                            setErrorMsg(err?.message || 'Google sign-in failed.');
                        } finally {
                            setLoading(false);
                        }
                    },
                });

                googleBtnRef.current.innerHTML = '';
                gsi.renderButton(googleBtnRef.current, {
                    theme: colorScheme === 'dark' ? 'filled_black' : 'outline',
                    size: 'large',
                    text: 'continue_with',
                    shape: 'rectangular',
                    width: 320,
                });
                if (!cancelled) {
                    setGsiRendered(true);
                }
            } catch {
                rendered = false;
                if (!cancelled) setGsiRendered(false);
            }
        };

        void tryRenderGoogleButton();

        const interval = window.setInterval(() => {
            if (rendered || cancelled) {
                window.clearInterval(interval);
                return;
            }
            if (window.google?.accounts?.id && googleBtnRef.current) {
                void tryRenderGoogleButton();
            }
        }, 100);

        return () => {
            cancelled = true;
            window.clearInterval(interval);
            setGsiRendered(false);
        };
    }, [user, opened, isForgotPassword, colorScheme, isControlled]);

    // If Supabase is not configured, don't show the auth controls
    if (!supabase) {
        return null;
    }

    const mapAuthError = (message: string): string => {
        const msg = message.toLowerCase();
        if (msg.includes("already registered") || msg.includes("email_exists") || msg.includes("user already exists") || msg.includes("already exists")) {
            return "That email's already registered — try signing in instead.";
        }
        if (msg.includes("invalid login credentials") || msg.includes("invalid credentials") || msg.includes("email not confirmed")) {
            return "Incorrect email or password.";
        }
        if (msg.includes("password should be") || msg.includes("password is too weak") || msg.includes("weak_password") || msg.includes("signup_password_too_short")) {
            return "Password is too weak. Please use at least 6 characters with letters and numbers.";
        }
        if (msg.includes("rate limit") || msg.includes("too many requests")) {
            return "Too many requests. Please try again in a few minutes.";
        }
        return "Something went wrong — please try again.";
    };

    const handleAuth = async (e: React.FormEvent) => {
        e.preventDefault();
        
        // Client-side validations
        if (isSignUp && !regDisplayName.trim()) {
            setErrorMsg("Display name is required.");
            return;
        }
        if (password.length < 6) {
            setErrorMsg("Password must be at least 6 characters.");
            return;
        }

        setLoading(true);
        setErrorMsg(null);

        try {
            if (isSignUp) {
                const { data, error } = await supabase!.auth.signUp({
                    email,
                    password,
                    options: {
                        data: {
                            full_name: regDisplayName,
                            display_name: regDisplayName
                        }
                    }
                });
                if (error) throw error;
                
                if (data.session) {
                    notifications.show({
                        title: 'Account Created!',
                        message: `Welcome, ${regDisplayName} — your history is now syncing!`,
                        color: 'green',
                    });
                    setOpened(false);
                } else {
                    notifications.show({
                        title: 'Verification Email Sent',
                        message: `Check your inbox at ${email} to verify your account and activate sync.`,
                        color: 'amber',
                        autoClose: 10000,
                    });
                    setOpened(false);
                }
            } else {
                const { error } = await supabase!.auth.signInWithPassword({
                    email,
                    password,
                });
                if (error) throw error;
                
                notifications.show({
                    title: 'Signed In Successfully',
                    message: 'Welcome back! Your history is now synced.',
                    color: 'green',
                });
                setOpened(false);
            }
            // Clear input fields
            setEmail('');
            setPassword('');
            setRegDisplayName('');
        } catch (err: any) {
            setErrorMsg(mapAuthError(err.message || ''));
        } finally {
            setLoading(false);
        }
    };

    const handleGoogleSignIn = async () => {
        setLoading(true);
        setErrorMsg(null);
        try {
            const { error } = await supabase!.auth.signInWithOAuth({
                provider: 'google',
                options: {
                    redirectTo: window.location.origin
                }
            });
            if (error) throw error;
        } catch (err: any) {
            setErrorMsg(mapAuthError(err.message || ''));
            setLoading(false);
        }
    };

    const handleResetPasswordRequest = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setErrorMsg(null);
        try {
            const { error } = await supabase!.auth.resetPasswordForEmail(email, {
                redirectTo: `${window.location.origin}/reset-password`
            });
            if (error) throw error;
        } catch {
            // Securely mask any errors (e.g. user not found) with identical success confirmation
        } finally {
            notifications.show({
                title: 'Reset Link Sent',
                message: 'If an account exists for that email, a password reset link has been sent to it.',
                color: 'amber',
                autoClose: 8000,
            });
            setIsForgotPassword(false);
            setEmail('');
            setLoading(false);
            setOpened(false);
        }
    };

    const handleSignOut = async () => {
        setLoading(true);
        try {
            await supabase!.auth.signOut();
            notifications.show({
                title: 'Signed Out',
                message: 'You have been signed out. Switched back to guest mode.',
                color: 'amber',
            });
            setOpened(false);
        } catch (err: any) {
            notifications.show({
                title: 'Error Signing Out',
                message: err.message,
                color: 'red',
            });
        } finally {
            setLoading(false);
        }
    };

    const handlePurgeData = async () => {
        setLoading(true);
        try {
            // 1. Wipe backend + local history
            await clearHistory();
            
            // 2. Sign out
            await supabase!.auth.signOut();

            notifications.show({
                title: 'Data Purged Successfully',
                message: 'All your account history data has been permanently deleted.',
                color: 'amber',
            });
            setConfirmPurge(false);
            setOpened(false);
        } catch (err: any) {
            notifications.show({
                title: 'Error purging data',
                message: err.message,
                color: 'red',
            });
        } finally {
            setLoading(false);
        }
    };

    const getInitials = () => {
        if (!user) return '?';
        const name = user.user_metadata?.display_name || user.user_metadata?.full_name;
        if (name) {
            const parts = name.trim().split(/\s+/);
            if (parts.length > 0) {
                return parts.map((p: string) => p[0]).join('').toUpperCase().slice(0, 2);
            }
        }
        if (user.email) {
            return user.email[0].toUpperCase();
        }
        return '?';
    };

    const displayName = user?.user_metadata?.display_name || user?.user_metadata?.full_name || '';

    const modalElement = (
        <Modal
            opened={opened}
            onClose={() => setOpened(false)}
            title={user ? "Account Settings" : ""}
            withCloseButton={!!user}
            centered
            size="sm"
            classNames={{
                content: "bg-white dark:bg-[#18181c] text-stone-800 dark:text-white border border-stone-200 dark:border-stone-800/80 rounded-2xl shadow-2xl p-4 flex flex-col font-sans",
                header: "bg-white dark:bg-[#18181c] text-stone-800 dark:text-white border-b border-stone-100 dark:border-stone-800/60 pb-3",
                title: "font-black font-sans text-base tracking-tight text-stone-900 dark:text-white"
            }}
        >
            <div className="relative p-1">
                <LoadingOverlay visible={loading} zIndex={1000} overlayProps={{ blur: 2 }} />

                {user ? (
                    /* Logged In View */
                    <Stack gap="md">
                            <Alert color="amber" title="Sync Status: Active" icon={<Cloud size={16} />} classNames={{ root: "rounded-xl border border-[var(--lib-border)] bg-[var(--lib-accent-subtle)]" }}>
                                Your canvas solves and history entries are actively synced to secure cloud storage.
                            </Alert>

                            <div>
                                <Text size="xs" c="dimmed" className="font-semibold uppercase tracking-wider mb-1">Signed In As</Text>
                                {displayName && <Text size="sm" className="font-extrabold text-stone-850 dark:text-stone-100">{displayName}</Text>}
                                <Text size="sm" className="font-bold text-[var(--lib-text-primary)] font-mono">{user.email}</Text>
                            </div>

                            <Group grow gap="sm" mt="md">
                                <Button 
                                    onClick={handleSignOut} 
                                    variant="outline" 
                                    size="xs"
                                    className="border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800/40 rounded-xl px-2"
                                    leftSection={<LogOut size={14} />}
                                >
                                    Sign Out
                                </Button>

                                {confirmPurge ? (
                                    <Button 
                                        onClick={handlePurgeData} 
                                        color="red"
                                        size="xs"
                                        className="bg-red-600 hover:bg-red-700 text-white font-bold border-none rounded-xl px-2"
                                        leftSection={<Trash2 size={14} />}
                                    >
                                        Confirm Delete?
                                    </Button>
                                ) : (
                                    <Button 
                                        onClick={() => setConfirmPurge(true)} 
                                        variant="outline"
                                        size="xs"
                                        className="border-red-200 dark:border-red-900/40 text-red-650 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/20 rounded-xl px-2"
                                        leftSection={<Trash2 size={14} />}
                                    >
                                        Delete My Data
                                    </Button>
                                )}
                            </Group>
                            {confirmPurge && (
                                <Text size="xs" c="red" className="text-center font-semibold mt-1">
                                    Warning: This will permanently wipe all your synced cloud history rows and sign you out.
                                </Text>
                            )}
                            <div className="flex items-center justify-center gap-3 pt-1 text-[11px] font-medium text-[var(--lib-text-secondary)]">
                                <a href="/privacy" target="_blank" rel="noopener noreferrer" className="hover:underline">
                                    Privacy Policy
                                </a>
                                <span aria-hidden="true">·</span>
                                <a href="/terms" target="_blank" rel="noopener noreferrer" className="hover:underline">
                                    Terms of Service
                                </a>
                            </div>
                        </Stack>
                    ) : isForgotPassword ? (
                        /* Forgot Password View */
                        <form 
                            key="forgot-password"
                            onSubmit={handleResetPasswordRequest} 
                            className="w-full relative animate-in fade-in slide-in-from-bottom-2 duration-300"
                        >
                            {/* Absolute close button */}
                            <button
                                type="button"
                                onClick={() => setOpened(false)}
                                className="absolute top-0 right-0 p-1 rounded-full text-[var(--lib-text-secondary)] hover:text-[var(--lib-text-primary)] hover:bg-stone-100 dark:hover:bg-stone-800/40 transition-colors cursor-pointer z-50 outline-none focus-visible:ring-2 focus-visible:ring-[var(--lib-accent-ring)]"
                                aria-label="Close"
                            >
                                <X size={16} />
                            </button>
                            <Stack gap="sm">
                                <Text size="xs" c="dimmed" className="text-center mb-1 font-medium">
                                    Enter your email address below and we'll send you a secure link to reset your account password.
                                </Text>

                                <TextInput
                                    label="Email Address"
                                    placeholder="name@example.com"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    required
                                    classNames={{
                                        input: "bg-stone-50 dark:bg-stone-900 text-stone-900 dark:text-white border border-stone-200 dark:border-stone-850 rounded-xl focus:border-[var(--lib-accent)] focus:ring-2 focus:ring-[var(--lib-accent-ring)] h-10 px-3",
                                        label: "text-stone-700 dark:text-stone-300 text-xs font-bold mb-1"
                                    }}
                                />

                                <Button 
                                    type="submit" 
                                    className="bg-[var(--lib-accent)] hover:bg-[var(--lib-accent-hover)] text-[var(--lib-on-accent)] font-bold h-10 mt-2 rounded-xl border-none"
                                >
                                    Send Reset Link
                                </Button>

                                <Text 
                                    size="xs" 
                                    className="self-center cursor-pointer hover:underline mt-2 font-extrabold text-stone-800 dark:text-stone-250"
                                    onClick={() => {
                                        setIsForgotPassword(false);
                                        setErrorMsg(null);
                                    }}
                                >
                                    Back to Sign In
                                </Text>
                            </Stack>
                        </form>
                    ) : (
                        /* Auth / Login View */
                        <Stack 
                            key={isSignUp ? 'signup' : 'signin'}
                            gap="sm" 
                            className="w-full relative animate-in fade-in slide-in-from-bottom-2 duration-300"
                        >
                            {/* Absolute close button */}
                            <button
                                onClick={() => setOpened(false)}
                                className="absolute top-0 right-0 p-1 rounded-full text-[var(--lib-text-secondary)] hover:text-[var(--lib-text-primary)] hover:bg-stone-100 dark:hover:bg-stone-800/40 transition-colors cursor-pointer z-50 outline-none focus-visible:ring-2 focus-visible:ring-[var(--lib-accent-ring)]"
                                aria-label="Close"
                            >
                                <X size={16} />
                            </button>
                            {/* App Logo & Custom Centered Header */}
                            <div className="flex flex-col items-center select-none mt-1">
                                <div className="flex items-center gap-1.5 mb-2 select-none justify-center">
                                    <Wordmark size="xl" />
                                </div>
                                <Text className="text-xl font-bold font-sans text-stone-900 dark:text-white tracking-tight text-center">
                                    {isSignUp ? 'Sign up to continue' : 'Sign in to continue'}
                                </Text>
                                <Text size="xs" className="text-center mt-1.5 mb-4 font-medium text-[var(--lib-text-secondary)] leading-relaxed px-2">
                                    {isSignUp 
                                        ? 'Please sign up to start your whiteboard synchronization.' 
                                        : 'Please sign in to start your whiteboard synchronization.'
                                    }
                                </Text>
                            </div>

                            {/* Email/Password Form */}
                            <form onSubmit={handleAuth} className="w-full">
                                <Stack gap="sm">
                                    {errorMsg && (
                                        <Alert color="red" title="Error" classNames={{ root: "rounded-xl border border-red-200/50 dark:border-red-950/20" }}>
                                            {errorMsg}
                                        </Alert>
                                    )}

                                    {isSignUp && (
                                        <TextInput
                                            placeholder="Display Name"
                                            value={regDisplayName}
                                            onChange={(e) => setRegDisplayName(e.target.value)}
                                            required
                                            leftSection={<UserIcon size={16} className="text-[var(--lib-text-secondary)]" />}
                                            classNames={{
                                                input: "bg-stone-50 dark:bg-stone-900/50 text-stone-900 dark:text-white border border-stone-200 dark:border-stone-850 rounded-xl focus:border-stone-400 dark:focus:border-stone-600 h-10 px-3",
                                            }}
                                        />
                                    )}

                                    <TextInput
                                        placeholder="Email Address"
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                        required
                                        leftSection={<Mail size={16} className="text-[var(--lib-text-secondary)]" />}
                                        classNames={{
                                            input: "bg-stone-50 dark:bg-stone-900/50 text-stone-900 dark:text-white border border-stone-200 dark:border-stone-850 rounded-xl focus:border-stone-400 dark:focus:border-stone-600 h-10 px-3",
                                        }}
                                    />

                                    <PasswordInput
                                        placeholder="Password"
                                        value={password}
                                        onChange={(e) => setPassword(e.target.value)}
                                        required
                                        leftSection={<Lock size={16} className="text-[var(--lib-text-secondary)]" />}
                                        classNames={{
                                            input: "bg-stone-50 dark:bg-stone-900/50 text-stone-900 dark:text-white border border-stone-200 dark:border-stone-850 rounded-xl focus:border-stone-400 dark:focus:border-stone-600 h-10 px-3",
                                        }}
                                    />
                                    {password && password.length < 6 && (
                                        <Text size="10px" c="red" className="font-semibold -mt-2 pl-1 select-none">
                                            Password must be at least 6 characters.
                                        </Text>
                                    )}

                                    {!isSignUp && (
                                        <Text
                                            size="xs"
                                            className="self-end cursor-pointer hover:underline -mt-2 pr-1 font-bold select-none text-stone-750 dark:text-stone-300"
                                            onClick={() => {
                                                setIsForgotPassword(true);
                                                setErrorMsg(null);
                                            }}
                                        >
                                            Forgot password?
                                        </Text>
                                    )}

                                    <Button 
                                        type="submit" 
                                        className="bg-stone-950 hover:bg-stone-900 dark:bg-white dark:hover:bg-stone-50 text-white dark:text-stone-950 font-bold h-10 mt-2 rounded-xl border-none transition-colors w-full cursor-pointer"
                                    >
                                        {isSignUp ? 'Sign Up' : 'Sign In'}
                                    </Button>
                                </Stack>
                            </form>

                            {/* Or continue with Divider */}
                            <div className="flex items-center my-2 select-none w-full">
                                <div className="flex-grow border-t border-stone-200/80 dark:border-stone-800/40"></div>
                                <span className="px-3 text-[10px] uppercase tracking-wider font-extrabold text-[var(--lib-text-secondary)]">Or continue with</span>
                                <div className="flex-grow border-t border-stone-200/80 dark:border-stone-800/40"></div>
                            </div>

                            {/* Google Identity Services Button (falls back to OAuth button if GSI hasn't loaded) */}
                            <div
                                ref={googleBtnRef}
                                className={gsiRendered ? 'w-full flex justify-center min-h-[40px]' : 'w-full flex justify-center h-0 overflow-hidden'}
                            />
                            {!gsiRendered && (
                                <Button
                                    type="button"
                                    onClick={handleGoogleSignIn}
                                    variant="outline"
                                    color="gray"
                                    className="border-stone-200 dark:border-stone-800 text-stone-750 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-850/40 rounded-xl h-10 font-bold w-full transition-colors flex items-center justify-center gap-2 cursor-pointer"
                                    leftSection={<GoogleIcon className="w-4 h-4" />}
                                >
                                    Continue with Google
                                </Button>
                            )}

                            {/* Switch mode footer link */}
                            <Text 
                                size="xs" 
                                className="text-center mt-4 font-semibold w-full text-[var(--lib-text-secondary)] select-none"
                            >
                                {isSignUp ? (
                                    <>
                                        Already have an account?{' '}
                                        <span 
                                            onClick={() => {
                                                setIsSignUp(false);
                                                setErrorMsg(null);
                                            }}
                                            className="underline cursor-pointer font-bold text-stone-900 dark:text-white hover:text-stone-700 dark:hover:text-stone-200 transition-colors"
                                        >
                                            Log In
                                        </span>
                                    </>
                                ) : (
                                    <>
                                        Don't have an account?{' '}
                                        <span 
                                            onClick={() => {
                                                setIsSignUp(true);
                                                setErrorMsg(null);
                                            }}
                                            className="underline cursor-pointer font-bold text-stone-900 dark:text-white hover:text-stone-700 dark:hover:text-stone-200 transition-colors"
                                        >
                                            Sign Up
                                        </span>
                                    </>
                                )}
                            </Text>
                        </Stack>
                    )}
                </div>
            </Modal>
    );

    if (modalOnly) {
        return modalElement;
    }

    return (
        <div className={`transition-opacity duration-300 ${isFocusMode ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>
            {user ? (
                /* Signed In: Avatar (Google image or initials) with Dropdown Menu */
                <Menu shadow="md" width={220} position="bottom-end" transitionProps={{ transition: 'pop-top-right', duration: 160 }}>
                    <Menu.Target>
                        {pillTrigger ? (
                            <button
                                className="h-9 pl-3.5 pr-1.5 py-0.5 rounded-full bg-white dark:bg-stone-900 border border-stone-200/70 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700 transition-all flex items-center gap-2.5 cursor-pointer outline-none shadow-[0_1px_2px_rgba(0,0,0,0.02)] select-none"
                                title={`Signed in as ${user.email}`}
                                aria-label={`Signed in as ${user.email}`}
                            >
                                <span className="text-xs font-semibold text-stone-750 dark:text-stone-200 max-w-[110px] truncate">
                                    {displayName || user.email?.split('@')[0]}
                                </span>
                                <div className="w-7 h-7 rounded-full overflow-hidden flex items-center justify-center bg-stone-200 dark:bg-stone-800 text-[var(--lib-text-primary)] font-bold text-xs shadow-xs">
                                    {user.user_metadata?.avatar_url ? (
                                        <img 
                                            src={user.user_metadata.avatar_url} 
                                            alt="Profile" 
                                            className="w-full h-full object-cover" 
                                            referrerPolicy="no-referrer"
                                        />
                                    ) : (
                                        getInitials()
                                    )}
                                </div>
                            </button>
                        ) : (
                            <button
                                className="bg-[var(--lib-accent)] hover:bg-[var(--lib-accent-hover)] text-[var(--lib-on-accent)] font-bold h-9 w-9 rounded-full flex items-center justify-center cursor-pointer shadow-md select-none hover:scale-105 active:scale-95 transition-all font-sans text-sm border-none outline-none relative"
                                title={`Signed in as ${user.email}`}
                                aria-label={`Signed in as ${user.email}`}
                            >
                                <div className="w-full h-full rounded-full overflow-hidden flex items-center justify-center bg-[var(--lib-accent)]">
                                    {user.user_metadata?.avatar_url ? (
                                        <img 
                                            src={user.user_metadata.avatar_url} 
                                            alt="Profile" 
                                            className="w-full h-full object-cover" 
                                            referrerPolicy="no-referrer"
                                        />
                                    ) : (
                                        getInitials()
                                    )}
                                </div>
                            </button>
                        )}
                    </Menu.Target>

                    <Menu.Dropdown className="bg-white/95 dark:bg-[#16161a]/95 border border-stone-200/80 dark:border-white/[0.08] backdrop-blur-md p-1.5 rounded-2xl shadow-2xl z-50">
                        <div className="px-3 py-2 select-none border-b border-stone-200/70 dark:border-white/[0.07] mb-1.5 flex flex-col gap-0.5 max-w-[200px]">
                            {displayName && (
                                <div className="flex items-center gap-1.5">
                                    <Text size="xs" className="font-extrabold text-[var(--lib-text-primary)] font-sans tracking-tight truncate">
                                        {displayName}
                                    </Text>
                                    {user.app_metadata?.provider === 'google' && (
                                        <span className="text-[9px] font-bold text-[var(--lib-text-secondary)] select-none shrink-0 bg-stone-100 dark:bg-white/[0.08] px-1 py-0.2 rounded border border-stone-200/60 dark:border-white/[0.08]">G</span>
                                    )}
                                </div>
                            )}
                            <Text size="10px" className="font-mono text-[var(--lib-text-secondary)] truncate">
                                {user.email}
                            </Text>
                        </div>

                        <Menu.Item
                            onClick={() => {
                                setErrorMsg(null);
                                setConfirmPurge(false);
                                setIsForgotPassword(false);
                                setOpened(true);
                            }}
                            leftSection={<Cloud size={14} className="text-[var(--lib-text-secondary)]" />}
                            className="hover:bg-stone-100 dark:hover:bg-white/5 text-xs text-stone-700 dark:text-white rounded-lg transition-colors p-2 font-sans"
                        >
                            Account Settings
                        </Menu.Item>

                        <Menu.Item
                            onClick={handleSignOut}
                            leftSection={<LogOut size={14} className="text-[var(--lib-text-secondary)]" />}
                            className="hover:bg-stone-100 dark:hover:bg-white/5 text-xs text-stone-700 dark:text-white rounded-lg transition-colors p-2 font-sans"
                        >
                            Sign Out
                        </Menu.Item>

                        <Menu.Item
                            component="a"
                            href="/privacy"
                            target="_blank"
                            rel="noopener noreferrer"
                            leftSection={<Shield size={14} className="text-[var(--lib-text-secondary)]" />}
                            className="hover:bg-stone-100 dark:hover:bg-white/5 text-xs text-stone-700 dark:text-white rounded-lg transition-colors p-2 font-sans"
                        >
                            Privacy Policy
                        </Menu.Item>

                        <Menu.Item
                            component="a"
                            href="/terms"
                            target="_blank"
                            rel="noopener noreferrer"
                            leftSection={<FileText size={14} className="text-[var(--lib-text-secondary)]" />}
                            className="hover:bg-stone-100 dark:hover:bg-white/5 text-xs text-stone-700 dark:text-white rounded-lg transition-colors p-2 font-sans"
                        >
                            Terms of Service
                        </Menu.Item>

                        <Menu.Divider className="border-stone-100 dark:border-stone-800/60 my-1" />

                        <Menu.Item
                            onClick={() => {
                                setErrorMsg(null);
                                setConfirmPurge(true);
                                setIsForgotPassword(false);
                                setOpened(true);
                            }}
                            color="red"
                            leftSection={<Trash2 size={14} className="text-red-500" />}
                            className="hover:bg-red-50 dark:hover:bg-red-950/20 text-xs text-red-650 dark:text-red-400 rounded-lg transition-colors p-2 font-sans font-semibold"
                        >
                            Delete My Data
                        </Menu.Item>
                    </Menu.Dropdown>
                </Menu>
            ) : (
                /* Signed Out: Clearly Labeled "Sign In" Button */
                <button
                    onClick={() => {
                        setErrorMsg(null);
                        setConfirmPurge(false);
                        setIsForgotPassword(false);
                        setOpened(true);
                    }}
                    className={pillTrigger 
                        ? "h-9 px-4 rounded-full transition-all cursor-pointer flex items-center justify-center gap-1.5 border border-stone-200/70 dark:border-stone-800 text-stone-800 dark:text-stone-200 bg-white hover:bg-stone-50 dark:bg-stone-900 dark:hover:bg-stone-800 font-semibold text-xs select-none outline-none shadow-[0_1px_2px_rgba(0,0,0,0.02)]"
                        : "sketch-button h-9 px-4.5 rounded-full transition-all cursor-pointer flex items-center justify-center gap-1.5 border-[1.5px] border-stone-800 text-stone-850 bg-white hover:bg-stone-50/50 dark:border-stone-300 dark:text-stone-100 dark:bg-[#18181c] dark:hover:bg-white/5 font-bold text-base select-none outline-none shadow-sm"
                    }
                    title="Sign in to sync history across devices"
                    aria-label="Sign in to sync history across devices"
                >
                    <LogIn size={pillTrigger ? 13 : 14} strokeWidth={2} className="shrink-0" />
                    <span className={pillTrigger ? "font-semibold text-xs tracking-normal" : "font-bold text-base tracking-wide"}>Sign In</span>
                </button>
            )}
            {modalElement}
        </div>
    );
}

const GoogleIcon = ({ className = "w-5 h-5" }: { className?: string }) => (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
        <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
        <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
        <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" fill="#FBBC05" />
        <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" fill="#EA4335" />
    </svg>
);
