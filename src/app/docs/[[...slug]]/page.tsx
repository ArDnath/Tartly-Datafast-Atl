import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DocsPage } from '@/features/docs/DocsPage';
import {
  DOCS_HOME_PAGE,
  getDocsPage,
  getStaticDocsParams,
  resolveDocsSlug,
} from '@/features/docs/registry';

export function generateStaticParams() {
  return getStaticDocsParams();
}

export default async function Page({ params }: { params: Promise<{ slug?: string[] }> }) {
  const { slug } = await params;
  const page = getDocsPage(resolveDocsSlug(slug));

  if (!page) {
    notFound();
  }

  return <DocsPage page={page} />;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug?: string[] }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const page = getDocsPage(resolveDocsSlug(slug)) ?? DOCS_HOME_PAGE;

  return {
    title: page.slug ? `${page.title} | Documentation` : 'Documentation',
    description: page.summary,
  };
}
