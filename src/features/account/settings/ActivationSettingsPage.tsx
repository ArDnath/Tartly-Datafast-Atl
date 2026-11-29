'use client';

import { useQuery } from '@tanstack/react-query';
import {
  SettingsEmpty,
  SettingsGrid,
  SettingsHeader,
  SettingsMeter,
  SettingsPage,
  SettingsSection,
  SettingsStack,
  SettingsStat,
} from '@/components/common/SettingsUI';
import { useApi } from '@/components/hooks';
import { useLoginQuery } from '@/features/auth/hooks/useLoginQuery';

interface ActivationStage {
  key: string;
  label: string;
  description: string;
  count: number;
  fromStartPercent: number;
  stepPercent: number;
}

interface ActivationFunnelResponse {
  generatedAt: string;
  stages: ActivationStage[];
  totals: { events: number; payments: number };
}

function formatCount(value: number) {
  return value.toLocaleString('en-US');
}

export function ActivationSettingsPage() {
  const { get } = useApi();
  const { user, isLoading: authLoading } = useLoginQuery();
  const funnelQuery = useQuery({
    queryKey: ['platform-activation'],
    queryFn: () => get('/admin/activation') as Promise<ActivationFunnelResponse>,
    refetchOnWindowFocus: true,
    enabled: Boolean(user?.isPlatformAdmin),
  });

  return (
    <SettingsPage>
      <SettingsHeader
        eyebrow="Platform"
        title="Activation funnel"
        description="Derived from durable records: accounts, workspaces, websites, the first real event, an active payment connection, and the first matched payment. No synthetic activation events are written."
      />

      {!authLoading && !user?.isPlatformAdmin ? (
        <SettingsEmpty>
          This page is only available to platform operators. Workspace ownership does not grant
          access.
        </SettingsEmpty>
      ) : null}

      {funnelQuery.isLoading ? <SettingsEmpty>Loading activation data…</SettingsEmpty> : null}

      {funnelQuery.error ? (
        <SettingsEmpty>
          {funnelQuery.error instanceof Error
            ? funnelQuery.error.message
            : 'Could not load the activation funnel.'}
        </SettingsEmpty>
      ) : null}

      {funnelQuery.data ? (
        <>
          <SettingsGrid>
            <SettingsStat
              label="Events received"
              value={formatCount(funnelQuery.data.totals.events)}
            />
            <SettingsStat
              label="Payments recorded"
              value={formatCount(funnelQuery.data.totals.payments)}
            />
          </SettingsGrid>

          <SettingsSection title="Stages" description="Share of accounts that reached each stage.">
            <SettingsStack>
              {funnelQuery.data.stages.map(stage => (
                <SettingsMeter
                  key={stage.key}
                  label={stage.label}
                  value={Math.min(stage.fromStartPercent, 100)}
                  max={100}
                  valueText={`${formatCount(stage.count)} accounts`}
                  description={stage.description}
                  status={`${stage.fromStartPercent}% of signups · ${stage.stepPercent}% of previous`}
                />
              ))}
            </SettingsStack>
          </SettingsSection>

          <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 11 }}>
            Generated {new Date(funnelQuery.data.generatedAt).toLocaleString('en-US')}. Refreshes
            when the page regains focus.
          </p>
        </>
      ) : null}
    </SettingsPage>
  );
}
