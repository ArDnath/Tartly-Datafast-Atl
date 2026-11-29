import { describe, expect, test } from 'vitest';
import { PLANS } from '@/lib/plans';
import { getLegalDocument, LEGAL_DOCUMENTS } from './legal-content';

describe('legal content', () => {
  test('every document has a unique slug and at least one section', () => {
    const slugs = LEGAL_DOCUMENTS.map(document => document.slug);

    expect(new Set(slugs).size).toBe(slugs.length);

    for (const document of LEGAL_DOCUMENTS) {
      expect(document.sections.length).toBeGreaterThan(0);
      expect(document.summary.length).toBeGreaterThan(10);
    }
  });

  test('the required documents exist', () => {
    for (const slug of ['privacy', 'terms', 'cookies', 'dpa', 'subprocessors', 'acceptable-use']) {
      expect(getLegalDocument(slug), slug).toBeDefined();
    }
  });

  test('describes the configured lifetime commercial model', () => {
    const terms = JSON.stringify(getLegalDocument('terms'));
    const privacy = JSON.stringify(getLegalDocument('privacy'));

    for (const plan of PLANS) {
      expect(terms).toContain(plan.name);
    }

    expect(terms).not.toContain('two paid plans');
    expect(terms).not.toContain('renew automatically');
    expect(terms).toContain('one-time lifetime plans');
    expect(terms).toContain('no cancellation period');
    expect(privacy).not.toContain('Starter and Pro');

    for (const plan of PLANS) {
      expect(privacy).toContain(`${plan.retentionDays} days`);
    }
  });

  test('does not claim a certification that is not implemented', () => {
    const text = JSON.stringify(LEGAL_DOCUMENTS).toLowerCase();

    for (const claim of ['soc 2 certified', 'gdpr certified', 'iso 27001 certified']) {
      expect(text).not.toContain(claim);
    }
  });
});
