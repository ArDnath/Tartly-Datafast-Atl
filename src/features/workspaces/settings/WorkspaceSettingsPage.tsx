'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import Link from '@/components/common/Link';
import { useApi, useNavigation } from '@/components/hooks';
import {
  SettingsActions,
  SettingsBadge,
  SettingsButton,
  SettingsEmpty,
  SettingsField,
  SettingsFormGrid,
  SettingsHeader,
  SettingsInput,
  SettingsNotice,
  SettingsPage,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
} from '@/components/common/SettingsUI';
import { useActiveWorkspace } from '@/features/workspaces/hooks/useActiveWorkspace';
import { getPlanOrNull } from '@/lib/plans';

interface Member {
  id: string;
  role: string;
  userId: string;
  user: { id: string; username: string; displayName?: string | null };
}

interface Invitation {
  id: string;
  email: string;
  role: string;
  expiresAt: string;
  createdAt: string;
}

const ROLE_ITEMS = [
  { value: 'MEMBER', label: 'Member' },
  { value: 'VIEWER', label: 'Viewer' },
  { value: 'ADMIN', label: 'Admin' },
];

export function WorkspaceSettingsPage() {
  const { get, post, del } = useApi();
  const { renderUrl } = useNavigation();
  const queryClient = useQueryClient();
  const { workspaceId, activeWorkspace, isLoading: workspaceLoading } = useActiveWorkspace();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('MEMBER');
  const [message, setMessage] = useState<string | null>(null);
  const [messageTone, setMessageTone] = useState<'success' | 'danger'>('success');
  const [busy, setBusy] = useState(false);

  const membersQuery = useQuery({
    queryKey: ['workspace-members', workspaceId],
    queryFn: () => get(`/workspaces/${workspaceId}/members`) as Promise<Member[]>,
    enabled: Boolean(workspaceId),
  });

  const invitationsQuery = useQuery({
    queryKey: ['workspace-invitations', workspaceId],
    queryFn: () => get(`/workspaces/${workspaceId}/invitations`) as Promise<Invitation[]>,
    enabled: Boolean(workspaceId),
  });

  if (workspaceLoading) {
    return <p style={{ color: 'var(--text-muted)', margin: 0 }}>Loading workspace…</p>;
  }

  if (!workspaceId || !activeWorkspace) {
    return (
      <SettingsPage>
        <SettingsHeader
          eyebrow="Workspace"
          title="Workspace"
          description="Create or select a workspace to manage members and invitations."
        />
      </SettingsPage>
    );
  }

  const plan = getPlanOrNull(activeWorkspace.planId);

  const handleInvite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = email.trim();

    if (!trimmed) {
      setMessageTone('danger');
      setMessage('Enter an email address to send an invitation.');
      return;
    }

    setBusy(true);
    setMessage(null);

    try {
      const invitation = (await post(`/workspaces/${workspaceId}/invitations`, {
        email: trimmed,
        role,
      })) as Invitation & { emailDelivered: boolean };

      setMessageTone('success');
      setMessage(
        invitation.emailDelivered
          ? `Invitation sent to ${invitation.email}.`
          : `Invitation created for ${invitation.email}, but email delivery is not configured. In development, open .dev-emails/outbox.log for the link.`,
      );
      setEmail('');
      await invitationsQuery.refetch();
    } catch (cause) {
      setMessageTone('danger');
      setMessage(cause instanceof Error ? cause.message : 'Could not create the invitation.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async (invitationId: string) => {
    await del(`/workspaces/${workspaceId}/invitations/${invitationId}`);
    await invitationsQuery.refetch();
  };

  const handleRemoveMember = async (memberId: string) => {
    try {
      await del(`/workspaces/${workspaceId}/members/${memberId}`);
      await queryClient.invalidateQueries({ queryKey: ['workspace-members', workspaceId] });
      setMessageTone('success');
      setMessage('Member removed.');
    } catch (cause) {
      setMessageTone('danger');
      setMessage(cause instanceof Error ? cause.message : 'Could not remove the member.');
    }
  };

  return (
    <SettingsPage>
      <SettingsHeader
        eyebrow="Workspace"
        title={activeWorkspace.name}
        description={
          plan
            ? `${plan.name} plan · ${plan.websiteLimit} website${plan.websiteLimit === 1 ? '' : 's'} · ${plan.memberLimit} member${plan.memberLimit === 1 ? '' : 's'} · ${activeWorkspace.subscriptionStatus}`
            : `No plan selected · ${activeWorkspace.subscriptionStatus}`
        }
        actions={
          <>
            <SettingsButton render={<Link href={renderUrl('/app/settings/websites', false)} />}>
              Manage websites
            </SettingsButton>
            <SettingsButton
              variant="ghost"
              render={<Link href={renderUrl('/app/settings/billing', false)} />}
            >
              Plan and usage
            </SettingsButton>
          </>
        }
      />

      {message ? <SettingsNotice tone={messageTone}>{message}</SettingsNotice> : null}

      <SettingsSection
        title="Members"
        description="People with access to this workspace. Roles are enforced on every request."
      >
        {membersQuery.isLoading ? <SettingsEmpty>Loading members…</SettingsEmpty> : null}
        {membersQuery.data?.length ? (
          membersQuery.data.map(member => (
            <SettingsRow
              key={member.id}
              label={member.user.displayName || member.user.username}
              description={member.role.toLowerCase()}
              action={
                member.role === 'OWNER' ? (
                  <SettingsBadge>Owner</SettingsBadge>
                ) : (
                  <SettingsButton variant="danger" onClick={() => handleRemoveMember(member.id)}>
                    Remove
                  </SettingsButton>
                )
              }
            />
          ))
        ) : !membersQuery.isLoading ? (
          <SettingsEmpty>No members found for this workspace.</SettingsEmpty>
        ) : null}
      </SettingsSection>

      <SettingsSection
        title="Invite a member"
        description="Invitations expire automatically. The role is applied when the invitation is accepted."
      >
        <form onSubmit={handleInvite}>
          <SettingsFormGrid>
            <SettingsField label="Email" name="email">
              <SettingsInput
                type="email"
                value={email}
                onValueChange={value => setEmail(value)}
                placeholder="teammate@example.com"
                autoComplete="email"
                required
              />
            </SettingsField>
            <SettingsField label="Role" name="role">
              <SettingsSelect
                items={ROLE_ITEMS}
                value={role}
                onValueChange={value => value && setRole(value)}
              />
            </SettingsField>
          </SettingsFormGrid>
          <SettingsActions>
            <SettingsButton type="submit" variant="primary" disabled={busy}>
              {busy ? 'Sending…' : 'Send invitation'}
            </SettingsButton>
          </SettingsActions>
        </form>
      </SettingsSection>

      <SettingsSection
        title="Pending invitations"
        description="Revoke an invitation to invalidate its link immediately."
      >
        {invitationsQuery.data?.length ? (
          invitationsQuery.data.map(invitation => (
            <SettingsRow
              key={invitation.id}
              label={invitation.email}
              description={`${invitation.role.toLowerCase()} · expires ${new Date(invitation.expiresAt).toLocaleDateString('en-US')}`}
              action={
                <SettingsButton variant="ghost" onClick={() => handleRevoke(invitation.id)}>
                  Revoke
                </SettingsButton>
              }
            />
          ))
        ) : (
          <SettingsEmpty>No pending invitations.</SettingsEmpty>
        )}
      </SettingsSection>
    </SettingsPage>
  );
}
