'use client';

import { Favicon } from '@/components/common/Favicon';
import { useNavigation } from '@/components/hooks';
import { Internet as Globe2 } from '@/components/icons';
import { useWebsiteOverviewQuery } from '@/features/portfolio/hooks/useWebsiteOverviewQuery';
import {
  SettingsEmpty,
  SettingsGrid,
  SettingsHeader,
  SettingsLink,
  SettingsPage,
  SettingsSection,
  SettingsTile,
  SettingsTileFooter,
  SettingsTileHeader,
} from '@/components/common/SettingsUI';
import { WebsiteAddButton } from '@/features/websites/WebsiteAddButton';
import { useActiveWorkspace } from '@/features/workspaces/hooks/useActiveWorkspace';

interface WebsiteRow {
  id: string;
  name: string;
  domain?: string | null;
  access?: { canUpdate?: boolean };
}

export function WebsitesSettingsPage() {
  const { activeWorkspace, workspaceId, isLoading: workspaceLoading } = useActiveWorkspace();
  const { renderUrl } = useNavigation();
  const { data, isLoading } = useWebsiteOverviewQuery();

  if (workspaceLoading) {
    return <p style={{ color: 'var(--text-muted)', margin: 0 }}>Loading websites…</p>;
  }

  if (!workspaceId || !activeWorkspace) {
    return (
      <SettingsPage>
        <SettingsHeader
          eyebrow="Workspace"
          title="Websites"
          description="Create or select a workspace to manage its websites."
        />
      </SettingsPage>
    );
  }

  const websites = (data?.data || []) as WebsiteRow[];

  return (
    <SettingsPage>
      <SettingsHeader
        eyebrow="Workspace"
        title="Websites"
        description={`Every website belongs to ${activeWorkspace.name}. Open a site to manage its tracking, attribution, API keys, and payment connections.`}
        actions={<WebsiteAddButton />}
      />

      {isLoading ? (
        <SettingsEmpty>Loading websites…</SettingsEmpty>
      ) : websites.length ? (
        <SettingsGrid>
          {websites.map(website => (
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
              <SettingsTileFooter>
                <SettingsLink href={renderUrl(`/app/${website.id}`, false)}>
                  Open dashboard
                </SettingsLink>
                {website.access?.canUpdate ? (
                  <SettingsLink href={renderUrl(`/app/${website.id}/settings`, false)}>
                    Website settings
                  </SettingsLink>
                ) : null}
              </SettingsTileFooter>
            </SettingsTile>
          ))}
        </SettingsGrid>
      ) : (
        <SettingsSection
          title="No websites in this workspace yet"
          description="Add a website to install the tracker and start attributing revenue. Your plan's website allowance is shown on Plan and usage."
        >
          <SettingsEmpty>
            Once a website is added it appears here with its dashboard and settings links.
          </SettingsEmpty>
          <WebsiteAddButton />
        </SettingsSection>
      )}
    </SettingsPage>
  );
}
