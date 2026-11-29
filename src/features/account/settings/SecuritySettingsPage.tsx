'use client';

import { useToast } from '@talivia/react-zen';
import { type FormEvent, useState } from 'react';
import { useApi, useMessages } from '@/components/hooks';
import { DialogButton } from '@/components/input/DialogButton';
import { PasswordChangeForm } from '@/features/account/settings/PasswordChangeForm';
import { useLoginQuery } from '@/features/auth/hooks/useLoginQuery';
import {
  SettingsActions,
  SettingsBadge,
  SettingsButton,
  SettingsField,
  SettingsHeader,
  SettingsInput,
  SettingsNotice,
  SettingsPage,
  SettingsRow,
  SettingsSection,
  SettingsStack,
} from '@/components/common/SettingsUI';
import { BRAND } from '@/lib/brand';

function formatDate(value?: Date | string | null) {
  if (!value) {
    return '—';
  }

  const date = new Date(value);

  return Number.isNaN(date.valueOf())
    ? '—'
    : new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(date);
}

function AccountDeletionForm({ onClose }: { onClose: () => void }) {
  const { toast } = useToast();
  const { getErrorMessage } = useMessages();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<Error | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (confirmation !== 'DELETE') {
      setError(new Error('Type DELETE exactly to confirm.'));
      return;
    }

    setIsDeleting(true);

    try {
      const response = await fetch('/api/me/account', {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, confirmation }),
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error?.message || 'Could not delete this account.');
      }

      toast('Account deleted. Owned workspaces were soft-deleted and sessions were revoked.');
      window.location.href = '/login';
    } catch (cause) {
      setError(cause instanceof Error ? cause : new Error('Could not delete this account.'));
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      <SettingsStack>
        <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 13, lineHeight: 1.6 }}>
          This soft-deletes every workspace you own, revokes all sessions, and anonymises the
          account row. Analytics data is left for the tenant-scoped retention job; it is not
          silently hard-deleted from this dialog.
        </p>
        {error ? <SettingsNotice tone="danger">{getErrorMessage(error)}</SettingsNotice> : null}
        <SettingsField label="Current password" name="password">
          <SettingsInput
            type="password"
            value={password}
            onValueChange={setPassword}
            autoComplete="current-password"
            required
          />
        </SettingsField>
        <SettingsField label="Type DELETE to confirm" name="confirmation">
          <SettingsInput
            value={confirmation}
            onValueChange={setConfirmation}
            autoComplete="off"
            required
          />
        </SettingsField>
        <SettingsActions>
          <SettingsButton onClick={onClose}>Cancel</SettingsButton>
          <SettingsButton type="submit" variant="danger" disabled={isDeleting}>
            {isDeleting ? 'Deleting…' : 'Delete account'}
          </SettingsButton>
        </SettingsActions>
      </SettingsStack>
    </form>
  );
}

export function SecuritySettingsPage() {
  const { user } = useLoginQuery();
  const { post } = useApi();
  const { toast } = useToast();
  const [isSending, setIsSending] = useState(false);
  const [verificationMessage, setVerificationMessage] = useState<string | null>(null);
  const [verificationTone, setVerificationTone] = useState<'success' | 'danger'>('success');

  const resendVerification = async () => {
    setIsSending(true);
    setVerificationMessage(null);

    try {
      const result = (await post('/auth/email/resend')) as {
        sent: boolean;
        alreadyVerified?: boolean;
      };

      if (result.alreadyVerified) {
        setVerificationTone('success');
        setVerificationMessage('This email address is already verified.');
      } else {
        setVerificationTone('success');
        setVerificationMessage('Verification email sent. Check your inbox for the link.');
        toast('Verification email sent.');
      }
    } catch (cause) {
      setVerificationTone('danger');
      setVerificationMessage(
        cause instanceof Error ? cause.message : 'Could not send a verification email.',
      );
    } finally {
      setIsSending(false);
    }
  };

  if (!user) {
    return null;
  }

  return (
    <SettingsPage>
      <SettingsHeader
        eyebrow="Account"
        title="Security"
        description={`${BRAND.name} sign-in, email verification, and account lifecycle. Tenant access is re-checked on every request, not inferred from this page.`}
      />

      <SettingsSection title="Sign-in">
        <SettingsRow label="Username" value={user.username} />
        <SettingsRow label="Role" value={user.role} />
        <SettingsRow label="Account created" value={formatDate(user.createdAt)} />
        <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 12, lineHeight: 1.6 }}>
          Browsers use an HttpOnly, SameSite=Lax session cookie. The raw session token is never
          returned in a response body. API integrations use API keys instead.
        </p>
      </SettingsSection>

      <SettingsSection title="Email verification">
        <SettingsRow
          label="Status"
          action={
            <SettingsBadge tone={user.emailVerifiedAt ? 'good' : 'warn'}>
              {user.emailVerifiedAt ? 'Verified' : 'Not verified'}
            </SettingsBadge>
          }
        />
        {!user.emailVerifiedAt ? (
          <SettingsActions>
            <SettingsButton onClick={() => void resendVerification()} disabled={isSending}>
              {isSending ? 'Sending…' : 'Send verification email'}
            </SettingsButton>
          </SettingsActions>
        ) : null}
        {verificationMessage ? (
          <SettingsNotice tone={verificationTone}>{verificationMessage}</SettingsNotice>
        ) : null}
      </SettingsSection>

      <SettingsSection
        title="Change password"
        description="Changing the password revokes every active session, including this one. You will be signed out and asked to sign in again."
      >
        <PasswordChangeForm />
      </SettingsSection>

      <SettingsSection
        title="Your data"
        description="Download a portable JSON copy of your account, workspace memberships, website list, and active session metadata. It never includes passwords, tokens, provider credentials, or another member's data."
      >
        <SettingsActions>
          <SettingsButton render={<a href="/api/me/export" download />}>
            Download account data (JSON)
          </SettingsButton>
        </SettingsActions>
      </SettingsSection>

      <SettingsSection
        tone="danger"
        title="Delete account"
        description="Account deletion is permanent from a product-access point of view. It removes access to every owned workspace and anonymises the account. Download any data you need first."
      >
        <SettingsActions>
          <DialogButton
            label="Delete account"
            title="Delete account"
            variant="danger"
            width="520px"
          >
            {({ close }) => <AccountDeletionForm onClose={close} />}
          </DialogButton>
        </SettingsActions>
      </SettingsSection>
    </SettingsPage>
  );
}
