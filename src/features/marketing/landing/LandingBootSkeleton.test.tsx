import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { LandingBootSkeleton } from './LandingBootSkeleton';

function mockReadyState(state: DocumentReadyState) {
  return vi.spyOn(Document.prototype, 'readyState', 'get').mockReturnValue(state);
}

function withReducedMotion(run: () => void) {
  const original = window.matchMedia;

  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query.includes('prefers-reduced-motion'),
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));

  try {
    run();
  } finally {
    window.matchMedia = original;
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('landing first-load skeleton', () => {
  test('covers the page until the document has loaded, then leaves', async () => {
    mockReadyState('interactive');
    render(<LandingBootSkeleton />);

    expect(screen.getByRole('status', { name: /loading Tartly/i })).toBeInTheDocument();

    fireEvent.load(window);

    await waitFor(() => {
      expect(screen.queryByRole('status', { name: /loading Tartly/i })).not.toBeInTheDocument();
    });
  });

  test('does not replay after a client-side navigation once the document is ready', () => {
    mockReadyState('complete');
    render(<LandingBootSkeleton />);

    expect(screen.queryByRole('status', { name: /loading Tartly/i })).not.toBeInTheDocument();
  });

  test('removes the cover immediately when reduced motion is requested', () => {
    mockReadyState('interactive');
    let matchMediaCalls = 0;

    withReducedMotion(() => {
      const base = window.matchMedia;

      window.matchMedia = vi.fn().mockImplementation((query: string) => {
        matchMediaCalls += 1;
        return base(query);
      });

      render(<LandingBootSkeleton />);
      fireEvent.load(window);

      expect(screen.queryByRole('status', { name: /loading Tartly/i })).not.toBeInTheDocument();
    });

    expect(matchMediaCalls).toBeGreaterThan(0);
  });
});
