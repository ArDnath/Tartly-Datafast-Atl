import { useMessages } from '@/components/hooks';
import { useLoginQuery } from '@/features/auth/hooks/useLoginQuery';
import {
  SettingsHeader,
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from '@/components/common/SettingsUI';
import { DateRangeSetting } from './DateRangeSetting';
import { LanguageSetting } from './LanguageSetting';
import { TimezoneSetting } from './TimezoneSetting';

export function PreferenceSettings() {
  const { user } = useLoginQuery();
  const { t, labels } = useMessages();

  if (!user) {
    return null;
  }

  return (
    <SettingsPage>
      <SettingsHeader
        eyebrow="Account"
        title={t(labels.preferences)}
        description="Defaults for dates, timezone, and language. These apply to this browser profile."
      />

      <SettingsSection title="Defaults">
        <SettingsRow
          label={t(labels.defaultDateRange)}
          description="The range loaded when you open a dashboard."
          action={<DateRangeSetting />}
        />
        <SettingsRow
          label={t(labels.timezone)}
          description="Used for reports and date boundaries."
          action={<TimezoneSetting />}
        />
        <SettingsRow
          label={t(labels.language)}
          description="Interface language."
          action={<LanguageSetting />}
        />
      </SettingsSection>

      <SettingsSection title="About">
        <SettingsRow label={t(labels.version)} value={`v${process.env.ossVersion}`} />
      </SettingsSection>
    </SettingsPage>
  );
}
