import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Wordmark } from './Wordmark';

describe('Task 78C: Wordmark', () => {
    it('renders "SolveIQ" as text content with "IQ" in its own accent-coloured span and no role', () => {
        const { container } = render(<Wordmark size="lg" />);
        const outer = screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === 'SolveIQ');
        expect(outer).toBeTruthy();
        expect(outer.getAttribute('role')).toBeNull();

        const iqSpan = container.querySelector('span > span') as HTMLElement | null;
        expect(iqSpan).toBeTruthy();
        expect(iqSpan!.textContent).toBe('IQ');
        expect(iqSpan!.style.color).toBe('var(--lib-accent)');
    });
});
