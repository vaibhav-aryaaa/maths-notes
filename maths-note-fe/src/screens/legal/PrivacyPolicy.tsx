import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Wordmark } from '@/components/ui/Wordmark';
import { CONTACT_EMAIL } from '@/constants';

export default function PrivacyPolicy() {
    return (
        <div className="min-h-screen bg-[#fafaf9] dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-sans px-6 py-10 md:py-16">
            <div className="max-w-2xl mx-auto">
                <div className="flex items-center justify-between mb-10">
                    <Link
                        to="/"
                        className="inline-flex items-center gap-2 text-sm font-semibold text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
                    >
                        <ArrowLeft size={16} />
                        <span>Back to SolveIQ</span>
                    </Link>
                    <Wordmark size="md" />
                </div>

                <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight mb-2">
                    Privacy Policy
                </h1>
                <p className="text-sm text-stone-500 dark:text-stone-400 mb-8">
                    Last updated: January 1, 2027
                </p>

                <div className="space-y-6 text-sm md:text-base leading-relaxed text-stone-700 dark:text-stone-300">
                    <section>
                        <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 mb-2">
                            1. Guest Mode
                        </h2>
                        <p>
                            When you use SolveIQ as a guest without signing in, your drawings, canvas strokes, and solve history stay in your browser&apos;s <code>sessionStorage</code> only. Nothing is stored in our database.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 mb-2">
                            2. Signed-In Accounts &amp; Cloud Storage
                        </h2>
                        <p>
                            When you sign in (including via Google Sign-In), we store your account email, display name, notebooks, vector strokes, thumbnails, and solve history in Supabase Postgres, protected by per-user Row-Level Security (RLS) so only you can access your data.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 mb-2">
                            3. AI Solving &amp; Processing
                        </h2>
                        <p>
                            To solve equations and generate step-by-step explanations, cropped images of the selected math area and Co-Pilot prompts are sent to our AI providers (Groq and Google Gemini). The solve endpoint processes the image in memory and does not write it to server disk.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 mb-2">
                            4. Analytics &amp; Diagnostics
                        </h2>
                        <p>
                            Error reports (Sentry) contain technical details such as the error message, stack trace, browser/device type, and page address. Product analytics (PostHog) contain anonymous event names like &ldquo;solve started&rdquo;. Neither receives drawings, strokes, or images, and session recording is not used.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 mb-2">
                            5. Deleting Your Data
                        </h2>
                        <p>
                            You can delete individual notebooks or folders (move to Trash and permanently delete) at any time, or permanently purge all of your synced data from <strong>Account Settings → Delete My Data</strong>.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 mb-2">
                            6. Contact
                        </h2>
                        <p>
                            Questions about this policy can be directed to{' '}
                            <a
                                href={`mailto:${CONTACT_EMAIL}`}
                                className="underline text-stone-900 dark:text-stone-100"
                            >
                                {CONTACT_EMAIL}
                            </a>
                            .
                        </p>
                    </section>
                </div>
            </div>
        </div>
    );
}
