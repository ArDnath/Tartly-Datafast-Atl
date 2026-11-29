'use client';

import { useToast } from '@talivia/react-zen';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import {
  SettingsActions,
  SettingsBadge,
  SettingsButton,
  SettingsEmpty,
  SettingsField,
  SettingsFormGrid,
  SettingsHeader,
  SettingsInput,
  SettingsPage,
  SettingsRow,
  SettingsSection,
  SettingsSeparator,
  SettingsStack,
} from '@/components/common/SettingsUI';
import { useApi } from '@/components/hooks';
import { useLoginQuery } from '@/features/auth/hooks/useLoginQuery';

interface AdminUser {
  id: string;
  username: string;
  displayName?: string | null;
  createdAt: string;
  deletedAt?: string | null;
  suspendedAt: string | null;
  suspensionReason?: string | null;
}

interface AdminWorkspace {
  id: string;
  name: string;
  slug: string;
  planId: string;
  createdAt: string;
  deletedAt?: string | null;
  suspendedAt: string | null;
  suspensionReason?: string | null;
  ownerUsername: string | null;
}

interface AdminAccountsResponse {
  query: string;
  users: AdminUser[];
  workspaces: AdminWorkspace[];
}

function formatDate(value?: string | null) {
  if (!value) {
    return '—';
  }

  return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(new Date(value));
}

function SuspensionRow({
  target,
  id,
  label,
  detail,
  suspendedAt,
  reason,
  onDone,
}: {
  target: 'users' | 'workspaces';
  id: string;
  label: string;
  detail: string;
  suspendedAt: string | null;
  reason?: string | null;
  onDone: () => Promise<void>;
}) {
  const { post } = useApi();
  const { toast } = useToast();
  const [draftReason, setDraftReason] = useState('');
  const [busy, setBusy] = useState(false);

  const toggle = async () => {
    setBusy(true);

    try {
      await post(`/admin/${target}/${id}/suspension`, {
        suspended: !suspendedAt,
        reason: !suspendedAt ? draftReason.trim() || undefined : undefined,
      });
      toast(suspendedAt ? 'Access restored.' : 'Account suspended.');
      setDraftReason('');
      await onDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsStack>
      <SettingsRow
        label={label}
        description={detail}
        action={
          <SettingsBadge tone={suspendedAt ? 'warn' : 'good'}>
            {suspendedAt ? `Suspended ${formatDate(suspendedAt)}` : 'Active'}
          </SettingsBadge>
        }
      />

      {suspendedAt && reason ? (
        <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 11 }}>Reason: {reason}</p>
      ) : null}

      <SettingsSeparator />

      {!suspendedAt ? (
        <div>
          <SettingsFormGrid>
            <SettingsField label="Suspension reason" name={`reason-${id}`}>
              <SettingsInput
                value={draftReason}
                onValueChange={setDraftReason}
                placeholder="Optional reason (max 500)"
              />
            </SettingsField>
            <SettingsActions>
              <SettingsButton variant="danger" onClick={() => void toggle()} disabled={busy}>
                {busy ? 'Working…' : 'Suspend'}
              </SettingsButton>
            </SettingsActions>
          </SettingsFormGrid>
        </div>
      ) : (
        <SettingsActions>
          <SettingsButton onClick={() => void toggle()} disabled={busy}>
            {busy ? 'Working…' : 'Restore access'}
          </SettingsButton>
        </SettingsActions>
      )}
    </SettingsStack>
  );
}

export function PlatformAdminSettingsPage() {
  const { get } = useApi();
  const { user } = useLoginQuery();
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState('');
  const queryClient = useQueryClient();

  const accountsQuery = useQuery({
    queryKey: ['platform-admin-accounts', submitted],
    queryFn: () =>
      get(
        `/admin/accounts?query=${encodeURIComponent(submitted)}`,
      ) as Promise<AdminAccountsResponse>,
    enabled: Boolean(user?.isPlatformAdmin) && submitted.length >= 2,
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['platform-admin-accounts'] });
  };

  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitted(query.trim());
  };

  if (!user?.isPlatformAdmin) {
    return (
      <SettingsPage>
        <SettingsHeader
          eyebrow="Platform"
          title="Abuse controls"
          description="Platform operations. This page is restricted to the platform allowlist."
        />
        <SettingsEmpty>
          This page is only available to platform operators. Workspace ownership does not grant
          access.
        </SettingsEmpty>
      </SettingsPage>
    );
  }

  return (
    <SettingsPage>
      <SettingsHeader
        eyebrow="Platform"
        title="Abuse controls"
        description="Suspend abusive accounts without deleting data. Every action is written to the audit log."
      />

      <SettingsSection
        title="Search accounts"
        description="Search an exact email or workspace name. Suspension revokes live sessions immediately and blocks sign-in; it does not delete events, invoices, or audit history."
      >
        <form onSubmit={handleSearch}>
          <SettingsFormGrid>
            <SettingsField label="Search" name="query">
              <SettingsInput
                value={query}
                onValueChange={setQuery}
                placeholder="Email or workspace name (min 2 characters)"
              />
            </SettingsField>
            <SettingsActions>
              <SettingsButton type="submit" disabled={query.trim().length < 2}>
                Search
              </SettingsButton>
            </SettingsActions>
          </SettingsFormGrid>
        </form>
      </SettingsSection>

      {accountsQuery.isLoading ? <SettingsEmpty>Searching…</SettingsEmpty> : null}

      {accountsQuery.error ? (
        <SettingsEmpty>
          {accountsQuery.error instanceof Error
            ? accountsQuery.error.message
            : 'Could not search accounts.'}
        </SettingsEmpty>
      ) : null}

      {submitted.length >= 2 && accountsQuery.data ? (
        <>
          <SettingsSection title={`Users (${accountsQuery.data.users.length})`}>
            {accountsQuery.data.users.length === 0 ? (
              <SettingsEmpty>No matching users.</SettingsEmpty>
            ) : null}
            {accountsQuery.data.users.map(item => (
              <SuspensionRow
                key={item.id}
                target="users"
                id={item.id}
                label={item.username}
                detail={`User ID ${item.id} · created ${formatDate(item.createdAt)}${
                  item.deletedAt ? ' · deleted' : ''
                }`}
                suspendedAt={item.suspendedAt}
                reason={item.suspensionReason}
                onDone={refresh}
              />
            ))}
          </SettingsSection>

          <SettingsSection title={`Workspaces (${accountsQuery.data.workspaces.length})`}>
            {accountsQuery.data.workspaces.length === 0 ? (
              <SettingsEmpty>No matching workspaces.</SettingsEmpty>
            ) : null}
            {accountsQuery.data.workspaces.map(item => (
              <SuspensionRow
                key={item.id}
                target="workspaces"
                id={item.id}
                label={`${item.name} (${item.slug})`}
                detail={`${item.planId} · owner ${item.ownerUsername ?? 'unknown'} · created ${formatDate(
                  item.createdAt,
                )}${item.deletedAt ? ' · deleted' : ''}`}
                suspendedAt={item.suspendedAt}
                reason={item.suspensionReason}
                onDone={refresh}
              />
            ))}
          </SettingsSection>
        </>
      ) : null}
    </SettingsPage>
  );
}
