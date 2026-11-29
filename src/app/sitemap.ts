import type { MetadataRoute } from 'next';
import { DOCS_PAGES, docsHref } from '@/features/docs/registry';
import { ALTERNATIVES } from '@/features/marketing/alternatives/alternatives-content';
import { BRAND } from '@/lib/brand';

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  const staticRoutes = ['', '/pricing', '/docs', '/legal', '/alternatives'];

  return [
    ...staticRoutes.map(route => ({
      url: `${BRAND.url}${route}`,
      lastModified: now,
      changeFrequency: route === '' ? ('weekly' as const) : ('monthly' as const),
      priority: route === '' ? 1 : route === '/pricing' ? 0.9 : 0.7,
    })),
    ...ALTERNATIVES.map(item => ({
      url: `${BRAND.url}/alternatives/${item.slug}`,
      lastModified: now,
      changeFrequency: 'monthly' as const,
      priority: 0.6,
    })),
    ...DOCS_PAGES.map(page => ({
      url: `${BRAND.url}${docsHref(page.slug)}`,
      lastModified: now,
      changeFrequency: 'monthly' as const,
      priority: 0.6,
    })),
  ];
}
