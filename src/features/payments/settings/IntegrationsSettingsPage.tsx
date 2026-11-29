'use client';

import { useQueries } from '@tanstack/react-query';
import { Favicon } from '@/components/common/Favicon';
import { useApi, useNavigation } from '@/components/hooks';
import { Internet as Globe2 } from '@/components/icons';
import { useWebsiteOverviewQuery } from '@/features/portfolio/hooks/useWebsiteOverviewQuery';
import {
  SettingsBadge,
  SettingsEmpty,
  SettingsGrid,
  SettingsHeader,
  SettingsLink,
  SettingsPage,
  SettingsRow,
  SettingsSection,
  SettingsTile,
  SettingsTileFooter,
  SettingsTileHeader,
} from '@/components/common/SettingsUI';
import { WebsiteAddButton } from '@/features/websites/WebsiteAddButton';
import { useActiveWorkspace } from '@/features/workspaces/hooks/useActiveWorkspace';
import { BRAND } from '@/lib/brand';

interface WebsiteRow {
  id: string;
  name: string;
  domain?: string | null;
  access?: { canUpdate?: boolean };
}

interface ProviderConnection {
  id: string;
  providerName: string;
  connectionStatus: string;
  webhookStatus: string;
  hasCredentials: boolean;
  hasWebhookSecret: boolean;
  lastSyncAt?: string | null;
}

const PROVIDER_LABELS: Record<string, string> = {
  stripe: 'Stripe',
  dodo: 'Dodo Payments',
  lemonsqueezy: 'Lemon Squeezy',
  polar: 'Polar',
  yolfi: 'Yolfi',
  manual: 'Manual payment API',
};

function isConnected(connection: ProviderConnection) {
  return (
    connection.hasCredentials &&
    connection.connectionStatus === 'active' &&
    connection.webhookStatus === 'configured'
  );
}

function ConnectionList({ connections }: { connections: ProviderConnection[] }) {
  if (!connections.length) {
    return <SettingsEmpty>No analytics payment provider connected yet.</SettingsEmpty>;
  }

  return (
    <div>
      {connections.map(connection => {
        const connected = isConnected(connection);
        const label = PROVIDER_LABELS[connection.providerName] || connection.providerName;

        return (
          <SettingsRow
            key={connection.id}
            label={label}
            action={
              <SettingsBadge tone={connected ? 'good' : 'warn'}>
                {connected ? 'Connected' : `Needs review (${connection.connectionStatus})`}
              </SettingsBadge>
            }
          />
        );
      })}
    </div>
  );
}

export function IntegrationsSettingsPage() {
  const { get } = useApi();
  const { renderUrl } = useNavigation();
  const { activeWorkspace, workspaceId, isLoading: workspaceLoading } = useActiveWorkspace();
  const { data, isLoading } = useWebsiteOverviewQuery();
  const websites = (data?.data || []) as WebsiteRow[];

  const connectionQueries = useQueries({
    queries: websites.map(website => ({
      queryKey: ['payment-provider-connections', website.id],
      queryFn: () =>
        get(`/websites/${website.id}/payment-provider-connections`) as Promise<{
          data: ProviderConnection[];
        }>,
      enabled: Boolean(workspaceId),
    })),
  });

  if (workspaceLoading) {
    return <p style={{ color: 'var(--text-muted)', margin: 0 }}>Loading integrations…</p>;
  }

  if (!workspaceId || !activeWorkspace) {
    return (
      <SettingsPage>
        <SettingsHeader
          eyebrow="Workspace"
          title="Integrations"
          description="Create or select a workspace to review its analytics payment connections."
        />
      </SettingsPage>
    );
  }

  const connectedCount = connectionQueries.reduce(
    (total, query) =>
      total + (query.data?.data || []).filter(connection => isConnected(connection)).length,
    0,
  );

  return (
    <SettingsPage>
      <SettingsHeader
        eyebrow="Workspace"
        title="Integrations"
        description={`These are analytics integrations: customer payment providers that let ${BRAND.name} measure their revenue. Platform billing for your ${BRAND.name} subscription is separate and lives under Plan and usage.`}
        actions={<WebsiteAddButton />}
      />

      <SettingsSection title="Analytics payment connections">
        <SettingsRow label="Connected providers" value={`${connectedCount}`} />
        <SettingsRow label="Websites" value={`${websites.length}`} />
        <SettingsRow
          label="Credential handling"
          description="Provider credentials are encrypted at rest and never returned to the browser."
          value="Encrypted"
        />
        <SettingsRow
          label="Webhook secrets"
          description={`${BRAND.name} creates webhook secrets where the provider supports it.`}
          value="Server-side"
        />
      </SettingsSection>

      {isLoading ? (
        <SettingsEmpty>Loading websites…</SettingsEmpty>
      ) : websites.length ? (
        <SettingsGrid>
          {websites.map((website, index) => {
            const query = connectionQueries[index];
            const connections = query?.data?.data || [];

            return (
              <SettingsTile key={website.id}>
                <SettingsTileHeader
                  icon={
                    website.domain ? (
                      <Favicon domain={website.domain} style={{ width: 18, height: 18 }} />
                    ) : (
                      <Globe2 aria-hidden="true" />
                    )
                  }
                  title={website.name}
                  description={website.domain || 'No domain yet'}
                />

                {query?.isLoading ? (
                  <SettingsEmpty>Checking provider connections…</SettingsEmpty>
                ) : query?.error ? (
                  <SettingsEmpty>Could not read provider connections.</SettingsEmpty>
                ) : (
                  <ConnectionList connections={connections} />
                )}

                {website.access?.canUpdate ? (
                  <SettingsTileFooter>
                    <SettingsLink href={renderUrl(`/app/${website.id}/settings#payments`, false)}>
                      Manage payment connections
                    </SettingsLink>
                  </SettingsTileFooter>
                ) : null}
              </SettingsTile>
            );
          })}
        </SettingsGrid>
      ) : (
        <SettingsSection
          title="No websites in this workspace yet"
          description="Add a website first. Payment providers connect per website so revenue stays inside its tenant boundary."
        >
          <WebsiteAddButton />
        </SettingsSection>
      )}

      <SettingsSection
        title="Provider guides"
        description="Setup steps, attribution fields, and official provider links live in the documentation."
      >
        <SettingsLink href="/docs">Open the integration documentation</SettingsLink>
      </SettingsSection>
    </SettingsPage>
  );
}
