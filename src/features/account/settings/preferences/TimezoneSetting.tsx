'use client';

import { SettingsActions, SettingsButton, SettingsCombobox } from '@/components/common/SettingsUI';
import { useMessages, useTimezone } from '@/components/hooks';
import { getTimezone } from '@/lib/date';

const timezones = Intl.supportedValuesOf('timeZone');

export function TimezoneSetting() {
  const { t, labels } = useMessages();
  const { timezone, saveTimezone } = useTimezone();

  return (
    <SettingsActions>
      <SettingsCombobox
        label={t(labels.timezone)}
        items={timezones.map(value => ({ value, label: value }))}
        value={timezone}
        onValueChange={next => next && saveTimezone(next)}
        placeholder="Search timezones"
        emptyMessage="No matching timezones"
      />
      <SettingsButton onClick={() => saveTimezone(getTimezone())}>{t(labels.reset)}</SettingsButton>
    </SettingsActions>
  );
}
