import React from 'react';
import { Wordmark } from './Wordmark';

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
            className={`solveiq-text-loader bg-transparent select-none ${className}`.trim()}
        >
            <Wordmark size="md" />
        </span>
    );
};
