'use client';

import { SettingsActions, SettingsButton, SettingsCombobox } from '@/components/common/SettingsUI';
import { useLocale, useMessages } from '@/components/hooks';
import { DEFAULT_LOCALE } from '@/lib/constants';
import { languages } from '@/lib/lang';

export function LanguageSetting() {
  const { t, labels } = useMessages();
  const { locale, saveLocale } = useLocale();

  return (
    <SettingsActions>
      <SettingsCombobox
        label={t(labels.language)}
        items={Object.entries(languages).map(([value, language]) => ({
          value,
          label: language.label,
        }))}
        value={locale}
        onValueChange={next => next && saveLocale(next)}
        placeholder="Search languages"
        emptyMessage="No matching languages"
      />
      <SettingsButton onClick={() => saveLocale(DEFAULT_LOCALE)}>{t(labels.reset)}</SettingsButton>
    </SettingsActions>
  );
}
