'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import { BrandMark } from '@/components/brand/BrandMark';
import { useApi, useModified } from '@/components/hooks';
import { Check } from '@/components/icons';
import { ThemeToggle } from '@/components/theme/ThemeToggle';
import { useLoginQuery } from '@/features/auth/hooks/useLoginQuery';
import { sanitizeOnboardingNextPath } from '@/features/onboarding/lib/next-path';
import {
  getStepIndex,
  type OnboardingStep,
  resolveOnboardingStep,
} from '@/features/onboarding/lib/steps';
import { normalizeWebsiteDomain } from '@/features/onboarding/lib/website-domain';
import { useActiveWorkspace } from '@/features/workspaces/hooks/useActiveWorkspace';
import { BRAND } from '@/lib/brand';
import { OnboardingGlobe } from './background/OnboardingGlobe';
import { BackGlyph, Spinner } from './components/OnboardingControls';
import styles from './Onboarding.module.css';
import { PaymentStep } from './steps/PaymentStep';
import { TrackerStep } from './steps/TrackerStep';
import { WebsiteStep } from './steps/WebsiteStep';

type Direction = 'forward' | 'backward';

const STEPPER: { id: OnboardingStep; label: string; optional?: boolean }[] = [
  { id: 'website', label: 'Add site' },
  { id: 'tracker', label: 'Install script' },
  { id: 'payments', label: 'Attribute revenue', optional: true },
];

interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  planId: string | null;
  subscriptionStatus: string;
  onboardingCompletedAt?: string | null;
  role: string;
}

interface WebsiteSummary {
  id: string;
  name: string;
  domain: string | null;
  workspaceId: string | null;
}

interface WorkspaceListItem {
  role: string;
  workspace: Omit<WorkspaceSummary, 'role'>;
}

interface ConnectionSummary {
  providerName: string;
  connectionStatus: string;
  webhookStatus: string;
  hasCredentials: boolean;
}

interface OnboardingWebsiteResponse {
  workspace: WorkspaceSummary;
  website: WebsiteSummary;
}

export function OnboardingFlow({
  initialWebsite,
  nextPath,
  mode = 'first-run',
  onFinished,
}: {
  initialWebsite?: string;
  nextPath?: string;
  /** `add-website` reuses this exact flow from the signed-in app. */
  mode?: 'first-run' | 'add-website';
  onFinished?: (websiteId: string) => void;
} = {}) {
  const router = useRouter();
  const { get: apiGet, post: apiPost } = useApi();
  const { touch } = useModified();
  const { user, setUser, isLoading: authLoading } = useLoginQuery();
  const { activeWorkspace, workspaces, isLoading: workspacesLoading } = useActiveWorkspace();
  const userId = user?.id;
  const isAddMode = mode === 'add-website';
  const pageClassName = `${styles.page}${isAddMode ? ` ${styles.embedded}` : ''}`;

  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState<OnboardingStep>('website');
  const [direction, setDirection] = useState<Direction>('forward');
  const [workspace, setWorkspace] = useState<WorkspaceSummary | null>(null);
  const [website, setWebsite] = useState<WebsiteSummary | null>(null);
  const [connectedProviders, setConnectedProviders] = useState<string[]>([]);
  const [domain, setDomain] = useState(() => normalizeWebsiteDomain(initialWebsite ?? '') ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isAddMode) {
      return;
    }

    if (authLoading) {
      return;
    }

    if (!userId) {
      router.replace(`/login?returnUrl=${encodeURIComponent('/onboarding')}`);
      return;
    }

    let cancelled = false;

    apiGet('/workspaces')
      .then(async (items: WorkspaceListItem[] = []) => {
        if (cancelled) {
          return;
        }

        const owned =
          items.find(item => item.role === 'OWNER' && !item.workspace.onboardingCompletedAt) ||
          items.find(item => item.role === 'OWNER');

        // A brand-new account has no membership yet. It must stay here and
        // create its workspace from the website step; sending it to /app makes
        // the shell bounce straight back to /onboarding (an endless redirect).
        // Invited members already have a membership but no OWNER role, so they
        // belong in the app instead.
        if (!owned) {
          if (items.length === 0) {
            setStep('website');
            setReady(true);
            return;
          }

          router.replace('/app');
          return;
        }

        const current: WorkspaceSummary = { ...owned.workspace, role: owned.role };

        setWorkspace(current);

        if (current.onboardingCompletedAt) {
          router.replace('/app');
          return;
        }

        try {
          const response = (await apiGet('/websites', {
            workspaceId: current.id,
            pageSize: 1,
          })) as { data?: WebsiteSummary[] };
          const firstWebsite = response.data?.[0];

          if (!firstWebsite) {
            setStep('website');
            setReady(true);
            return;
          }

          setWebsite(firstWebsite);
          setDomain(firstWebsite.domain || '');

          let hasPaymentConnection = false;

          try {
            const connections = (await apiGet(
              `/websites/${firstWebsite.id}/payment-provider-connections`,
            )) as { data?: ConnectionSummary[] };
            const active = (connections.data || []).filter(
              connection =>
                connection.hasCredentials &&
                connection.connectionStatus === 'active' &&
                connection.webhookStatus === 'configured',
            );

            hasPaymentConnection = active.length > 0;
            setConnectedProviders(active.map(connection => connection.providerName));
          } catch {
            // A provider lookup failure must not block the tracker step.
          }

          if (cancelled) {
            return;
          }

          const nextStep = resolveOnboardingStep({
            hasWorkspace: true,
            onboardingCompletedAt: null,
            hasWebsite: true,
            hasPaymentConnection,
          });

          if (nextStep === 'complete') {
            router.replace('/app');
            return;
          }

          setStep(nextStep);
          setReady(true);
        } catch (cause) {
          if (!cancelled) {
            setLoadError(
              cause instanceof Error ? cause.message : 'Could not load your setup progress.',
            );
            setReady(true);
          }
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setLoadError(
            cause instanceof Error ? cause.message : 'Could not load your setup progress.',
          );
          setReady(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [apiGet, authLoading, isAddMode, router, userId]);

  useEffect(() => {
    if (!isAddMode || authLoading) {
      return;
    }

    if (!userId) {
      router.replace(`/login?returnUrl=${encodeURIComponent('/app/new')}`);
      return;
    }

    if (workspacesLoading || ready) {
      return;
    }

    const target =
      activeWorkspace || workspaces.find(item => item.role === 'OWNER') || workspaces[0] || null;

    if (!target) {
      setLoadError('Open a workspace before adding a website.');
      setReady(true);
      return;
    }

    if (target.role !== 'OWNER' && target.role !== 'ADMIN') {
      setLoadError('Only workspace owners and admins can add a website.');
      setReady(true);
      return;
    }

    setWorkspace(target);
    setStep('website');
    setReady(true);
  }, [
    activeWorkspace,
    authLoading,
    isAddMode,
    ready,
    router,
    userId,
    workspaces,
    workspacesLoading,
  ]);

  function go(next: OnboardingStep, nextDirection: Direction = 'forward') {
    setError(null);
    setDirection(nextDirection);
    setStep(next);
    window.scrollTo({
      top: 0,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }

  async function handleWebsiteSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    const normalized = normalizeWebsiteDomain(domain);

    if (!normalized?.includes('.')) {
      setError('Enter the domain you want to track, for example acme.com.');
      return;
    }

    setBusy(true);

    try {
      if (isAddMode && !website) {
        if (!workspace) {
          setError('Open a workspace before adding a website.');
          return;
        }

        const created = (await apiPost('/websites', {
          domain: normalized,
          name: normalized,
          workspaceId: workspace.id,
        })) as WebsiteSummary;

        setWebsite(created);
        setDomain(normalized);
        touch('websites');
      } else if (website) {
        const nextWebsite =
          website.domain === normalized
            ? website
            : ((await apiPost(`/websites/${website.id}`, {
                domain: normalized,
                name: normalized,
              })) as WebsiteSummary);

        setWebsite(nextWebsite);
        setDomain(normalized);
      } else {
        const result = (await apiPost('/onboarding/website', {
          domain: normalized,
        })) as OnboardingWebsiteResponse;

        setWorkspace(result.workspace);
        setWebsite(result.website);
        setDomain(normalized);

        if (user) {
          setUser({ ...user, onboardingRequired: true });
        }
      }

      go('tracker');
    } catch (cause) {
      if ((cause as { code?: string })?.code === 'already-onboarded') {
        router.replace('/app');
        return;
      }

      setError(cause instanceof Error ? cause.message : 'Could not save your website.');
    } finally {
      setBusy(false);
    }
  }

  async function handleFinish() {
    if (!workspace) {
      setError('Your workspace is not ready yet. Refresh the page and try again.');
      return;
    }

    if (isAddMode) {
      if (!website) {
        setError('Create the website before finishing setup.');
        return;
      }

      if (onFinished) {
        onFinished(website.id);
      } else {
        router.replace(`/app/${website.id}`);
      }

      return;
    }

    setError(null);
    setBusy(true);

    try {
      await apiPost('/onboarding/complete', { workspaceId: workspace.id });

      if (user) {
        setUser({ ...user, onboardingRequired: false });
      }

      // Preserve a checkout or deep-link intent across first-run setup. The
      // sanitizer limits the destination to /app and /checkout. Otherwise land
      // on the new website's dashboard, not the portfolio.
      const destination = sanitizeOnboardingNextPath(nextPath);
      const defaultDestination = website ? `/app/${website.id}?welcome=1` : '/app?welcome=1';

      // The singleton welcome gate reads this flag once and then rewrites the
      // URL, so a refresh never replays the animation.
      router.replace(destination ?? defaultDestination);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not finish setup.');
      setBusy(false);
    }
  }

  if (authLoading || !ready) {
    return (
      <main className={pageClassName} aria-label={`${BRAND.name} setup`}>
        <OnboardingGlobe />
        <ThemeToggle floating />
        <div className={styles.loading}>
          <BrandMark size={48} />
          <Spinner />
          <p>Getting things ready…</p>
        </div>
      </main>
    );
  }

  if (loadError) {
    return (
      <main className={pageClassName} aria-label={`${BRAND.name} setup`}>
        <OnboardingGlobe />
        <ThemeToggle floating />
        <div className={styles.loading}>
          <BrandMark size={48} />
          <p>We could not load your setup progress.</p>
          <p className={styles.error}>{loadError}</p>
          <button
            type="button"
            className={styles.secondary}
            onClick={() => window.location.reload()}
          >
            Try again
          </button>
        </div>
      </main>
    );
  }

  const currentIndex = getStepIndex(step);
  const isFirstStep = currentIndex === 0;

  // The tracker and payments steps are fixed viewport canvases: only the
  // install prompt / form fields scroll, so the step never pushes the page
  // into a scrollbar.
  const flowClassName = `${pageClassName}${step === 'tracker' || step === 'payments' ? ` ${styles.viewportLocked}` : ''}`;

  return (
    <main className={flowClassName} aria-label={`${BRAND.name} setup`}>
      <OnboardingGlobe />
      <header className={styles.header}>
        <button
          type="button"
          className={styles.backButton}
          aria-label={isFirstStep && isAddMode ? 'Back to websites' : 'Go back'}
          disabled={(isFirstStep && !isAddMode) || busy}
          onClick={() => {
            if (isFirstStep && isAddMode) {
              router.push('/app');
            } else if (step === 'tracker') {
              go('website', 'backward');
            } else if (step === 'payments') {
              go('tracker', 'backward');
            }
          }}
        >
          <BackGlyph />
        </button>
        <div className={styles.headerMeta}>
          <ol className={styles.stepper} aria-label="Setup progress">
            {STEPPER.map((item, index) => {
              const done = index < currentIndex;
              const active = index === currentIndex;

              return (
                <li
                  key={item.id}
                  className={`${styles.stepperItem} ${active ? styles.stepperItemActive : ''}`}
                  aria-current={active ? 'step' : undefined}
                >
                  {done ? (
                    <Check
                      className={styles.stepperCheck}
                      aria-hidden="true"
                      width={13}
                      height={13}
                      strokeWidth={2}
                    />
                  ) : (
                    <span className={styles.stepperDot} aria-hidden="true" />
                  )}
                  <span className={styles.stepperLabel}>
                    {item.label}
                    {item.optional && <span className={styles.stepperOptional}> optional</span>}
                  </span>
                </li>
              );
            })}
          </ol>
          <ThemeToggle />
        </div>
      </header>

      <div className={styles.body}>
        <div
          key={step}
          data-step={step}
          className={`${styles.stepPanel} ${direction === 'backward' ? styles.backward : ''}`}
        >
          {step === 'website' && (
            <WebsiteStep
              domain={domain}
              busy={busy}
              error={error}
              editing={Boolean(website)}
              onDomainChange={setDomain}
              onSubmit={event => void handleWebsiteSubmit(event)}
            />
          )}

          {step === 'tracker' && website && (
            <TrackerStep website={website} onContinue={() => go('payments')} />
          )}

          {step === 'payments' && website && (
            <PaymentStep
              websiteId={website.id}
              connectedProviders={connectedProviders}
              busy={busy}
              error={error}
              onBack={() => go('tracker', 'backward')}
              onFinish={() => void handleFinish()}
              onConnected={providerName =>
                setConnectedProviders(current =>
                  current.includes(providerName) ? current : [...current, providerName],
                )
              }
            />
          )}
        </div>
      </div>

      <footer className={styles.footer}>
        <Link className={styles.signOut} href={isAddMode ? '/app' : '/logout'}>
          {isAddMode ? 'Cancel' : 'Sign out'}
        </Link>
      </footer>
    </main>
  );
}
