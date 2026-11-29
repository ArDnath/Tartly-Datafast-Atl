'use client';

import { useCallback, useEffect, useState } from 'react';
import { useApi } from '@/components/hooks';
import type { InstallVerifyState } from '@/features/websites/components/InstallExperience';
import { BRAND } from '@/lib/brand';
import { Reveal, StepCard, StepHeading } from '../components/OnboardingControls';
import styles from '../Onboarding.module.css';
import { TrackerAgentPrompt } from './TrackerAgentPrompt';

export function TrackerStep({
  website,
  onContinue,
}: {
  website: { id: string; domain: string | null };
  onContinue: () => void;
}) {
  const { get: apiGet } = useApi();
  const [hostUrl, setHostUrl] = useState<string>(BRAND.url);
  const [verify, setVerify] = useState<InstallVerifyState | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setHostUrl(window.location.origin);
    }
  }, []);

  const checkInstallation = useCallback(async () => {
    try {
      const result = (await apiGet(
        `/websites/${website.id}/onboarding/verify`,
      )) as InstallVerifyState;

      setVerify(result);
      setVerifyError(null);
    } catch (cause) {
      setVerifyError(
        cause instanceof Error ? cause.message : 'Could not check the tracker right now.',
      );
    }
  }, [apiGet, website.id]);

  useEffect(() => {
    let active = true;

    void checkInstallation();

    const interval = setInterval(() => {
      if (active) {
        void checkInstallation();
      }
    }, 5000);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [checkInstallation]);

  const installed = verify?.installed ?? false;
  const eventCount = verify?.eventCount ?? 0;
  const statusText = installed
    ? eventCount > 0
      ? `Ready to go — ${eventCount.toLocaleString('en-US')} event${eventCount === 1 ? '' : 's'} received.`
      : 'Ready to go.'
    : (verifyError ??
      'Waiting for your first event. Deploy the prompt, then open your site to start the check.');

  return (
    <StepCard>
      <StepHeading
        title="Install the tracker"
        subtitle={`One prompt installs ${BRAND.name} on ${website.domain || 'your site'} and starts measuring visits and the path to revenue.`}
      />

      <div className={styles.form}>
        <Reveal index={1}>
          <TrackerAgentPrompt websiteId={website.id} domain={website.domain} hostUrl={hostUrl} />
        </Reveal>

        <Reveal index={2}>
          <p className={styles.installStatus} data-installed={installed}>
            <span className={styles.installStatusDot} aria-hidden="true" />
            {statusText}
          </p>
        </Reveal>

        <Reveal index={3}>
          <button type="button" className={styles.primary} onClick={onContinue}>
            OK, I&apos;ve installed the script
          </button>
        </Reveal>
      </div>
    </StepCard>
  );
}
