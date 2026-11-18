import { render, screen } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import LandingLoading from '../../../app/(marketing)/loading';
import { LandingSkeleton } from './LandingSkeleton';

describe('landing loading skeleton', () => {
  test('announces loading as a polite status', () => {
    render(<LandingSkeleton />);

    const status = screen.getByRole('status', { name: /loading Tartly/i });

    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveAttribute('aria-busy', 'true');
    expect(status).toHaveTextContent(/Loading Tartly/i);
  });

  test('paints only decorative placeholders, never page content', () => {
    const { container } = render(<LandingSkeleton />);
    const art = container.querySelector('[data-skeleton-art]');

    expect(art).toHaveAttribute('aria-hidden', 'true');
    expect(art?.querySelectorAll('.lp-skeleton').length).toBeGreaterThan(30);
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  test('is the route-level fallback for the landing page', () => {
    render(<LandingLoading />);

    expect(screen.getByRole('status', { name: /loading Tartly/i })).toBeInTheDocument();
  });
});
