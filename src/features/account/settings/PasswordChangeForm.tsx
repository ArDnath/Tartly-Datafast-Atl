'use client';

import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { useMessages, useUpdateQuery } from '@/components/hooks';
import {
  SettingsActions,
  SettingsButton,
  SettingsField,
  SettingsInput,
  SettingsNotice,
  SettingsStack,
} from '@/components/common/SettingsUI';

export function PasswordChangeForm() {
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [formError, setFormError] = useState<string>();
  const { getErrorMessage, messages, t } = useMessages();
  const { mutateAsync, error, isPending, toast } = useUpdateQuery('/me/password');

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(undefined);

    if (!currentPassword || !newPassword || !confirmPassword) {
      setFormError('Fill in every password field.');
      return;
    }

    if (newPassword.length < 8) {
      setFormError('New password must be at least 8 characters.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setFormError('New passwords do not match.');
      return;
    }

    try {
      await mutateAsync({ currentPassword, newPassword });
    } catch {
      return;
    }

    toast(t(messages.saved));

    // The server revokes every session on password change, including this one.
    router.replace('/login?returnUrl=%2Fapp');
  };

  return (
    <form onSubmit={handleSubmit}>
      <SettingsStack>
        {formError || error ? (
          <SettingsNotice tone="danger">{formError || getErrorMessage(error)}</SettingsNotice>
        ) : null}
        <SettingsField label="Current password" name="currentPassword">
          <SettingsInput
            type="password"
            value={currentPassword}
            onValueChange={setCurrentPassword}
            autoComplete="current-password"
            placeholder="Current password"
            required
          />
        </SettingsField>
        <SettingsField
          label="New password"
          name="newPassword"
          description="At least 8 characters, up to 72."
        >
          <SettingsInput
            type="password"
            value={newPassword}
            onValueChange={setNewPassword}
            autoComplete="new-password"
            placeholder="New password"
            required
          />
        </SettingsField>
        <SettingsField label="Confirm new password" name="confirmPassword">
          <SettingsInput
            type="password"
            value={confirmPassword}
            onValueChange={setConfirmPassword}
            autoComplete="new-password"
            placeholder="Confirm new password"
            required
          />
        </SettingsField>
        <SettingsActions>
          <SettingsButton type="submit" variant="primary" disabled={isPending}>
            {isPending ? 'Changing…' : 'Change password'}
          </SettingsButton>
        </SettingsActions>
      </SettingsStack>
    </form>
  );
}
