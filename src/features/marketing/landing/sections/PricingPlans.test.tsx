import { describe, expect, test } from 'vitest';
import { render } from '@/test/render';
import { PricingPlans } from './PricingPlans';

describe('pricing plans row', () => {
  test('lays out all three landing plans as siblings in one flex row', () => {
    const { container } = render(<PricingPlans />);

    const row = container.querySelector('[data-pricing-row]') as HTMLElement;
    const cards = row.querySelectorAll(':scope > [data-reveal]');

    expect(row).toHaveClass('flex-col', 'md:flex-row');
    expect(cards).toHaveLength(3);
    expect(cards[2].querySelector('[data-plan="agency"]')).not.toBeNull();
    expect(cards[2]).toHaveClass('flex-1', 'min-w-0', 'self-stretch');
    expect(row.querySelector('[data-plan="solo"] ul')).toHaveClass('lg:grid-cols-2');
  });

  test('lays out all three compact pricing plans as siblings in one flex row', () => {
    const { container } = render(<PricingPlans compact headingAs="h2" />);

    const row = container.querySelector('[data-pricing-row]') as HTMLElement;
    const cards = row.querySelectorAll(':scope > [data-reveal]');

    expect(row).toHaveClass('flex-col', 'lg:flex-row');
    expect(cards).toHaveLength(3);
    expect(cards[2].querySelector('[data-plan="agency"]')).not.toBeNull();
    expect(cards[2]).toHaveClass('flex-1', 'min-w-0', 'self-stretch');
  });
});
