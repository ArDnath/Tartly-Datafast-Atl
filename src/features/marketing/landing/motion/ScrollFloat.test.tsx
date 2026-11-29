import { render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { ScrollFloat } from './ScrollFloat';

function withReducedMotion() {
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
    render(<ScrollFloat as="h2">Reduced motion text</ScrollFloat>);
  } finally {
    window.matchMedia = original;
  }
}

describe('ScrollFloat', () => {
  test('splits plain text into words and letters with one accessible copy', () => {
    const { container } = render(
      <ScrollFloat as="h2" containerClassName="lp-display">
        Simple pricing
      </ScrollFloat>,
    );

    expect(screen.getByRole('heading', { name: 'Simple pricing' })).toBeInTheDocument();
    // The visual copy is hidden from assistive tech; the sr copy carries the name.
    expect(container.querySelector('.scroll-float-sr')).toHaveTextContent('Simple pricing');
    expect(container.querySelector('.scroll-float-text')).toHaveAttribute('aria-hidden', 'true');
    expect(container.querySelectorAll('.scroll-float-word')).toHaveLength(2);
    expect(container.querySelectorAll('.scroll-float-char')).toHaveLength(13);
  });

  test('forwards the id and tag so aria-labelledby can target it', () => {
    const { container } = render(
      <ScrollFloat as="p" id="payments-title">
        Connects to the payment providers you already use
      </ScrollFloat>,
    );

    const target = container.querySelector('#payments-title');
    expect(target?.tagName).toBe('P');
    expect(target?.className).toContain('scroll-float');
  });

  test('keeps inline markup intact and animates it as a single piece', () => {
    const { container } = render(
      <ScrollFloat as="h2">
        WHAT YOU CAN <span className="lp-highlight-pink">ANSWER</span>
      </ScrollFloat>,
    );

    expect(screen.getByRole('heading', { name: 'WHAT YOU CAN ANSWER' })).toBeInTheDocument();
    const piece = container.querySelector('.scroll-float-piece');
    expect(piece).toBeInTheDocument();
    expect(piece?.querySelector('.lp-highlight-pink')).toHaveTextContent('ANSWER');
    // The highlighted word is never split, so its marker stays unbroken.
    expect(piece?.querySelectorAll('.scroll-float-char')).toHaveLength(0);
  });

  test('renders the final state without motion when the visitor asks for less', () => {
    withReducedMotion();

    expect(screen.getByRole('heading', { name: 'Reduced motion text' })).toBeInTheDocument();
    expect(document.querySelector('.scroll-float-sr')).toHaveTextContent('Reduced motion text');
  });
});
