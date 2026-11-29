import { useMessages } from '@/components/hooks';
import { useLoginQuery } from '@/features/auth/hooks/useLoginQuery';
import {
  SettingsHeader,
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from '@/components/common/SettingsUI';
import { ROLES } from '@/lib/constants';
import { LocalUsersSettings } from './LocalUsersSettings';
import { PasswordChangeForm } from './PasswordChangeForm';

export function ProfileSettings() {
  const { user } = useLoginQuery();
  const { t, labels } = useMessages();

  if (!user) {
    return null;
  }

  const { username, role } = user;

  const renderRole = (value: string) => {
    if (value === ROLES.user) {
      return t(labels.user);
    }
    if (value === ROLES.admin) {
      return t(labels.admin);
    }
    if (value === ROLES.viewOnly) {
      return t(labels.viewOnly);
    }

    return t(labels.unknown);
  };

  return (
    <SettingsPage>
      <SettingsHeader
        eyebrow="Account"
        title={t(labels.profile)}
        description="Your sign-in identity and password. Workspace access is managed separately."
      />

      <SettingsSection title="Profile">
        <SettingsRow label={t(labels.username)} value={username} />
        <SettingsRow label={t(labels.role)} value={renderRole(role)} />
        <SettingsRow label="Sign-in method" value="Username and password" />
      </SettingsSection>

      <SettingsSection
        title="Change password"
        description="Changing the password revokes every active session, including this one."
      >
        <PasswordChangeForm />
      </SettingsSection>

      {user.isAdmin ? <LocalUsersSettings /> : null}
    </SettingsPage>
  );
}
