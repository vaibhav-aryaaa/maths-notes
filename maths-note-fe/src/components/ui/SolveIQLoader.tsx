import React from 'react';

interface SolveIQLoaderProps {
    className?: string;
}

/**
 * Minimal glowing "SolveIQ" text-only loading indicator on a transparent background.
 */
export const SolveIQLoader: React.FC<SolveIQLoaderProps> = ({ className = '' }) => {
    return (
        <span
            role="status"
            aria-label="Loading"
            data-testid="solveiq-loader"
            className={`solveiq-text-loader bg-transparent select-none text-lg font-semibold tracking-tight text-stone-800 dark:text-stone-200 ${className}`.trim()}
        >
            Solve<span className="text-amber-600 dark:text-amber-400">IQ</span>
        </span>
    );
};
