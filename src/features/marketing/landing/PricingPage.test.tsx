import { describe, expect, test } from 'vitest';
import { render, screen, within } from '@/test/render';
import { PricingPage } from './PricingPage';
import { PRICING_HEADLINE, PRICING_SUBHEADLINE } from './pricingCopy';

describe('pricing page', () => {
  test('promotes the landing-page pricing band as the page', () => {
    render(<PricingPage />);

    expect(screen.getByRole('heading', { name: PRICING_HEADLINE, level: 1 })).toBeInTheDocument();
    expect(screen.getAllByText('$99.00').length).toBeGreaterThan(0);
    expect(screen.getAllByText('$199.00').length).toBeGreaterThan(0);
    expect(screen.getAllByText('$399.00').length).toBeGreaterThan(0);
    expect(screen.getByText('Recommended')).toBeInTheDocument();
    expect(screen.getAllByText(/one-time/i).length).toBeGreaterThan(0);
  });

  test('uses the same lifetime promise as the landing band', () => {
    render(<PricingPage />);
    const heading = screen.getByRole('heading', { level: 1 });

    expect(heading.textContent).toBe(PRICING_HEADLINE);
    expect(heading).toHaveClass('whitespace-pre-line');
    expect(screen.getByText(PRICING_SUBHEADLINE)).toBeInTheDocument();
  });

  test('keeps lifetime entitlements sourced from the plan config', () => {
    const { container } = render(<PricingPage />);

    const solo = container.querySelector('[data-plan="solo"]') as HTMLElement;
    const studio = container.querySelector('[data-plan="studio"]') as HTMLElement;
    const agency = container.querySelector('[data-plan="agency"]') as HTMLElement;

    expect(solo).not.toBeNull();
    expect(studio).not.toBeNull();
    expect(agency).not.toBeNull();

    expect(solo).toHaveTextContent('3 websites');
    expect(solo).toHaveTextContent('100k events / month');
    expect(studio).toHaveTextContent('10 websites');
    expect(studio).toHaveTextContent('250k events / month');
    expect(studio).toHaveTextContent('100 session replays / month');
    expect(agency).toHaveTextContent('30 websites');
    expect(agency).toHaveTextContent('500k events / month');
    expect(agency).toHaveTextContent('10 team members');
  });

  test('shows the four capacity add-on prices', () => {
    const { container } = render(<PricingPage />);

    const strip = screen.getByRole('list', { name: 'Capacity add-ons' });

    expect(container.querySelector('[data-pricing-row]')?.contains(strip)).toBe(false);

    expect(strip).toHaveTextContent('+250k events / month');
    expect(strip).toHaveTextContent('+500k events / month');
    expect(strip).toHaveTextContent('+1M events / month');
    expect(strip).toHaveTextContent('+250 replays / month');
    expect(within(strip).getByText('$19.00/mo')).toBeInTheDocument();
    expect(within(strip).getByText('$29.00/mo')).toBeInTheDocument();
    expect(within(strip).getByText('$49.00/mo')).toBeInTheDocument();
    expect(within(strip).getByText('$15.00/mo')).toBeInTheDocument();
    expect(screen.getByText(/PROPOSED \/ UNVERIFIED/)).toBeInTheDocument();
  });

  test('links each lifetime card to checkout with its plan id', () => {
    const { container } = render(<PricingPage />);

    const solo = container.querySelector('[data-plan="solo"]') as HTMLElement;
    const agency = container.querySelector('[data-plan="agency"]') as HTMLElement;

    expect(within(solo).getByRole('link', { name: /Choose Solo Lifetime/i })).toHaveAttribute(
      'href',
      '/checkout?plan=solo&planId=solo',
    );
    expect(within(agency).getByRole('link', { name: /Choose Agency Lifetime/i })).toHaveAttribute(
      'href',
      '/checkout?plan=agency&planId=agency',
    );
  });

  test('stays a single pricing screen with no billing toggle or traffic slider', () => {
    const { container } = render(<PricingPage />);

    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /yearly/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /monthly/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /What counts as an event/i })).toBeNull();
    expect(container.querySelector('.landing-root')).not.toBeNull();
  });
});
