'use client';

import { useQuery } from '@tanstack/react-query';
import { useApi } from '@/components/hooks';
import { useLoginQuery } from '@/features/auth/hooks/useLoginQuery';
import {
  SettingsEmpty,
  SettingsHeader,
  SettingsPage,
  SettingsSection,
} from '@/components/common/SettingsUI';

interface AuditRow {
  id: string;
  eventType: string;
  resourceType: string | null;
  resourceId: string | null;
  userId: string | null;
  websiteId: string | null;
  createdAt: string;
}

interface AuditResponse {
  data: AuditRow[];
  pagination: { limit: number; has_more: boolean };
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

/**
 * Platform-operator audit list. The API omits IP, user agent, and metadata;
 * this screen shows the durable action trail without leaking request details.
 */
export function AuditSettingsPage() {
  const { get } = useApi();
  const { user } = useLoginQuery();
  const auditQuery = useQuery({
    queryKey: ['platform-audit'],
    queryFn: () => get('/admin/audit?limit=100') as Promise<AuditResponse>,
    enabled: Boolean(user?.isPlatformAdmin),
    refetchOnWindowFocus: true,
  });

  if (!user?.isPlatformAdmin) {
    return (
      <SettingsPage>
        <SettingsHeader
          eyebrow="Platform"
          title="Audit trail"
          description="Audit trail for platform operators. Workspace ownership does not grant access."
        />
        <SettingsEmpty>This page is only available to platform operators.</SettingsEmpty>
      </SettingsPage>
    );
  }

  return (
    <SettingsPage>
      <SettingsHeader
        eyebrow="Platform"
        title="Audit trail"
        description="Durable audit trail for billing, membership, keys, deletion, and suspension actions."
      />

      <SettingsSection
        title="Recent events"
        description="Newest first. IP addresses, user agents, and metadata are omitted from this list; use the audit row ID for a separate investigation if needed."
      >
        {auditQuery.isLoading ? <SettingsEmpty>Loading audit events…</SettingsEmpty> : null}
        {auditQuery.error ? (
          <SettingsEmpty>
            {auditQuery.error instanceof Error
              ? auditQuery.error.message
              : 'Could not load audit events.'}
          </SettingsEmpty>
        ) : null}

        {auditQuery.data ? (
          auditQuery.data.data.length === 0 ? (
            <SettingsEmpty>No audit events have been recorded yet.</SettingsEmpty>
          ) : (
            auditQuery.data.data.map(row => (
              <div
                key={row.id}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 3,
                  padding: '10px 0',
                  borderBottom: '1px solid var(--border-muted)',
                }}
              >
                <span style={{ color: 'var(--text-primary)', fontSize: 13, fontWeight: 600 }}>
                  {row.eventType}
                </span>
                <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                  {row.resourceType ?? 'resource'} {row.resourceId ?? '—'} ·{' '}
                  {formatDate(row.createdAt)}
                </span>
                <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                  actor {row.userId ?? 'system'}
                  {row.websiteId ? ` · website ${row.websiteId}` : ''}
                </span>
              </div>
            ))
          )
        ) : null}
      </SettingsSection>
    </SettingsPage>
  );
}
