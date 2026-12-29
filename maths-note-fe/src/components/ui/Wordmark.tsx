import React from 'react';

export interface WordmarkProps {
    className?: string;
    size?: 'sm' | 'md' | 'lg' | 'xl';
}

const SIZE_CLASSES: Record<NonNullable<WordmarkProps['size']>, string> = {
    sm: 'text-sm',
    md: 'text-lg sm:text-xl',
    lg: 'text-xl md:text-2xl',
    xl: 'text-2xl',
};

/**
 * Canonical SolveIQ wordmark ("Solve" + amber-accented "IQ").
 */
export const Wordmark: React.FC<WordmarkProps> = ({ className = '', size = 'md' }) => {
    return (
        <span
            className={`font-black tracking-tight font-sans select-none text-[var(--lib-text-primary)] ${SIZE_CLASSES[size]} ${className}`.trim()}
        >
            Solve<span style={{ color: 'var(--lib-accent)' }}>IQ</span>
        </span>
    );
};
