import { describe, expect, test } from 'vitest';
import {
  DOCS_PAGES,
  getDocsNeighbors,
  getDocsPage,
  getSection,
  getStaticDocsParams,
  resolveDocsSlug,
} from './registry';

describe('docs registry', () => {
  test('every page has a unique slug and complete metadata', () => {
    const slugs = new Set<string>();

    for (const page of DOCS_PAGES) {
      expect(page.slug).toMatch(/^[a-z0-9-]+$/);
      expect(slugs.has(page.slug)).toBe(false);
      slugs.add(page.slug);
      expect(page.title.length).toBeGreaterThan(0);
      expect(page.summary.length).toBeGreaterThan(0);
      expect(getSection(page.section)).toBeDefined();
    }
  });

  test('resolves canonical slugs and keeps legacy URLs working', () => {
    expect(resolveDocsSlug(undefined)).toBe('');
    expect(resolveDocsSlug([])).toBe('');
    expect(resolveDocsSlug(['install'])).toBe('installation');
    expect(resolveDocsSlug(['stripe'])).toBe('stripe');
    expect(resolveDocsSlug(['revenue-guides', 'stripe'])).toBe('stripe');
    expect(resolveDocsSlug(['revenue-guides', 'dodo-payments'])).toBe('dodopayments');
    expect(resolveDocsSlug(['revenue-guides', 'manual'])).toBe('manual-payments');
    expect(resolveDocsSlug(['unknown'])).toBe('unknown');
  });

  test('only known pages resolve', () => {
    expect(getDocsPage('getting-started')?.title).toBe('Quickstart');
    expect(getDocsPage('installation')?.title).toBe('All install guides');
    expect(getDocsPage('')).toBeDefined();
    expect(getDocsPage('nope')).toBeUndefined();
  });

  test('neighbors follow the sidebar order and stop at the edges', () => {
    const first = DOCS_PAGES[0];
    const second = DOCS_PAGES[1];

    expect(getDocsNeighbors(first.slug).previous).toBeUndefined();
    expect(getDocsNeighbors(first.slug).next?.slug).toBe(second.slug);
    expect(getDocsNeighbors('').previous).toBeUndefined();
    expect(getDocsNeighbors('').next).toBeUndefined();
  });

  test('static params include the home route and legacy URLs', () => {
    const params = getStaticDocsParams();
    const flat = params.map(entry => entry.slug.join('/'));

    expect(flat).toContain('');
    expect(flat).toContain('install');
    expect(flat).toContain('revenue-guides/stripe');
    expect(flat).toContain('getting-started');
  });
});
