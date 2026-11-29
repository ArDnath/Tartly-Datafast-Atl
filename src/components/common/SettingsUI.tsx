'use client';

import { Button } from '@ui-sdk/react/button';
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxLabel,
  ComboboxList,
  ComboboxTrigger,
} from '@ui-sdk/react/combobox';
import { Field, FieldDescription, FieldError, FieldLabel } from '@ui-sdk/react/field';
import { Input } from '@ui-sdk/react/input';
import { Meter, MeterIndicator, MeterLabel, MeterTrack, MeterValue } from '@ui-sdk/react/meter';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@ui-sdk/react/select';
import { Separator } from '@ui-sdk/react/separator';
import { Switch, SwitchThumb } from '@ui-sdk/react/switch';
import type { ComponentProps, ReactNode } from 'react';
import Link, { type LinkProps } from '@/components/common/Link';
import styles from './SettingsUI.module.css';

type SettingsOption = { value: string; label: string };

type ButtonProps = ComponentProps<typeof Button>;
type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function SettingsButton({
  variant = 'secondary',
  className,
  ...props
}: Omit<ButtonProps, 'className'> & { variant?: ButtonVariant; className?: string }) {
  return (
    <Button
      {...props}
      data-variant={variant}
      className={[styles.button, className].filter(Boolean).join(' ')}
    />
  );
}

export function SettingsLink({ className, ...props }: LinkProps & { className?: string }) {
  return <Link {...props} className={[styles.link, className].filter(Boolean).join(' ')} />;
}

export function SettingsPage({ children }: { children: ReactNode }) {
  return <div className={styles.page}>{children}</div>;
}

export function SettingsHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className={styles.header}>
      <div className={styles.headerCopy}>
        {eyebrow ? <p className={styles.eyebrow}>{eyebrow}</p> : null}
        <h1 className={styles.title}>{title}</h1>
        {description ? <p className={styles.description}>{description}</p> : null}
      </div>
      {actions ? <div className={styles.headerActions}>{actions}</div> : null}
    </header>
  );
}

export function SettingsSection({
  title,
  description,
  action,
  children,
  className,
  tone = 'default',
}: {
  title?: string;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  tone?: 'default' | 'danger';
}) {
  return (
    <section className={[styles.section, className].filter(Boolean).join(' ')} data-tone={tone}>
      {title || description || action ? (
        <div className={styles.sectionHeader}>
          <div className={styles.sectionCopy}>
            {title ? <h2 className={styles.sectionTitle}>{title}</h2> : null}
            {description ? <p className={styles.sectionDescription}>{description}</p> : null}
          </div>
          {action ? <div className={styles.sectionAction}>{action}</div> : null}
        </div>
      ) : null}
      <div className={styles.sectionBody}>{children}</div>
    </section>
  );
}

export function SettingsGrid({ children }: { children: ReactNode }) {
  return <div className={styles.grid}>{children}</div>;
}

export function SettingsRow({
  label,
  description,
  value,
  action,
}: {
  label: ReactNode;
  description?: ReactNode;
  value?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={styles.row}>
      <div className={styles.rowCopy}>
        <span className={styles.rowLabel}>{label}</span>
        {description ? <span className={styles.rowDescription}>{description}</span> : null}
      </div>
      {value ? <div className={styles.rowValue}>{value}</div> : null}
      {action ? <div className={styles.rowAction}>{action}</div> : null}
    </div>
  );
}

export function SettingsBadge({
  children,
  tone = 'neutral',
}: {
  children: ReactNode;
  tone?: 'neutral' | 'good' | 'warn' | 'danger';
}) {
  return (
    <span className={styles.badge} data-tone={tone}>
      <span className={styles.badgeDot} aria-hidden="true" />
      {children}
    </span>
  );
}

export function SettingsField({
  label,
  description,
  error,
  children,
  ...props
}: Omit<ComponentProps<typeof Field>, 'children'> & {
  label: ReactNode;
  description?: ReactNode;
  error?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Field {...props} className={styles.field}>
      <FieldLabel className={styles.fieldLabel}>{label}</FieldLabel>
      {children}
      {description ? (
        <FieldDescription className={styles.fieldDescription}>{description}</FieldDescription>
      ) : null}
      {error ? <FieldError className={styles.fieldError}>{error}</FieldError> : null}
    </Field>
  );
}

export function SettingsInput(props: Omit<ComponentProps<typeof Input>, 'className'>) {
  return <Input {...props} className={styles.input} />;
}

export function SettingsSelect({
  label,
  items,
  value,
  defaultValue,
  onValueChange,
  name,
  placeholder,
}: {
  label?: string;
  items: Array<string | SettingsOption>;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string | null) => void;
  name?: string;
  placeholder?: string;
}) {
  return (
    <Select
      items={items}
      value={value}
      defaultValue={defaultValue}
      onValueChange={onValueChange}
      name={name}
      placeholder={placeholder}
    >
      {label ? <SelectLabel className={styles.fieldLabel}>{label}</SelectLabel> : null}
      <SelectTrigger className={styles.selectTrigger}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent className={styles.selectContent}>
        {items.map(item => {
          const option = typeof item === 'string' ? { value: item, label: item } : item;
          return (
            <SelectItem key={option.value} value={option.value} className={styles.selectItem}>
              {option.label}
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}

export function SettingsCombobox({
  label,
  items,
  value,
  onValueChange,
  placeholder,
  emptyMessage = 'No matches',
  name,
}: {
  label: string;
  items: SettingsOption[];
  value: string | null;
  onValueChange: (value: string | null) => void;
  placeholder?: string;
  emptyMessage?: string;
  name?: string;
}) {
  const labels = new Map(items.map(item => [item.value, item.label]));

  return (
    <Combobox
      value={value}
      onValueChange={onValueChange}
      items={items.map(item => item.value)}
      itemToLabel={option => labels.get(option) ?? option}
      name={name}
    >
      <div className={styles.comboboxField}>
        <ComboboxLabel className={styles.fieldLabel}>{label}</ComboboxLabel>
        <div className={styles.comboboxRow}>
          <ComboboxInput className={styles.comboboxInput} placeholder={placeholder} />
          <ComboboxTrigger className={styles.comboboxTrigger} aria-label={`Show ${label}`}>
            <span aria-hidden="true" className={styles.chevron} />
          </ComboboxTrigger>
        </div>
      </div>
      <ComboboxContent className={styles.selectContent}>
        <ComboboxEmpty className={styles.comboboxEmpty}>{emptyMessage}</ComboboxEmpty>
        <ComboboxList>
          {items.map(item => (
            <ComboboxItem
              key={item.value}
              value={item.value}
              label={item.label}
              className={styles.selectItem}
            >
              <span>{item.label}</span>
              <ComboboxItemIndicator className={styles.comboboxIndicator} aria-hidden="true">
                ✓
              </ComboboxItemIndicator>
            </ComboboxItem>
          ))}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}

export function SettingsSwitch({
  label,
  description,
  checked,
  onCheckedChange,
  name,
}: {
  label: string;
  description?: ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  name?: string;
}) {
  return (
    <Field className={styles.switchField}>
      <div className={styles.switchCopy}>
        <FieldLabel className={styles.fieldLabel}>{label}</FieldLabel>
        {description ? (
          <FieldDescription className={styles.fieldDescription}>{description}</FieldDescription>
        ) : null}
      </div>
      <Switch
        className={styles.switch}
        checked={checked}
        onCheckedChange={onCheckedChange}
        name={name}
      >
        <SwitchThumb className={styles.switchThumb} />
      </Switch>
    </Field>
  );
}

export function SettingsMeter({
  label,
  value,
  max,
  valueText,
  description,
  status,
  tone = 'default',
}: {
  label: string;
  value: number;
  max: number;
  valueText: string;
  description?: ReactNode;
  status?: ReactNode;
  tone?: 'default' | 'good' | 'warn' | 'danger';
}) {
  return (
    <Meter value={value} max={max} className={styles.meter} data-tone={tone}>
      <div className={styles.meterHead}>
        <MeterLabel className={styles.meterLabel}>{label}</MeterLabel>
        <MeterValue className={styles.meterValue}>{valueText}</MeterValue>
      </div>
      <MeterTrack className={styles.meterTrack}>
        <MeterIndicator className={styles.meterIndicator} />
      </MeterTrack>
      {description || status ? (
        <div className={styles.meterFooter}>
          {description ? <span className={styles.meterDescription}>{description}</span> : null}
          {status ? <span className={styles.meterStatus}>{status}</span> : null}
        </div>
      ) : null}
    </Meter>
  );
}

export function SettingsSeparator({ className }: { className?: string }) {
  return <Separator className={[styles.separator, className].filter(Boolean).join(' ')} />;
}

export function SettingsStat({
  label,
  value,
  description,
}: {
  label: string;
  value: ReactNode;
  description?: ReactNode;
}) {
  return (
    <div className={styles.stat}>
      <span className={styles.statLabel}>{label}</span>
      <span className={styles.statValue}>{value}</span>
      {description ? <span className={styles.statDescription}>{description}</span> : null}
    </div>
  );
}

export function SettingsTile({ children }: { children: ReactNode }) {
  return <div className={styles.tile}>{children}</div>;
}

export function SettingsTileHeader({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={styles.tileHeader}>
      {icon ? <span className={styles.tileIcon}>{icon}</span> : null}
      <div className={styles.tileCopy}>
        <span className={styles.tileTitle}>{title}</span>
        {description ? <span className={styles.tileDescription}>{description}</span> : null}
      </div>
      {action ? <div className={styles.tileAction}>{action}</div> : null}
    </div>
  );
}

export function SettingsTileFooter({ children }: { children: ReactNode }) {
  return <div className={styles.tileFooter}>{children}</div>;
}

export function SettingsFormGrid({ children }: { children: ReactNode }) {
  return <div className={styles.formGrid}>{children}</div>;
}

export function SettingsActions({ children }: { children: ReactNode }) {
  return <div className={styles.formActions}>{children}</div>;
}

export function SettingsStack({ children }: { children: ReactNode }) {
  return <div className={styles.stack}>{children}</div>;
}

export function SettingsEmpty({ children }: { children: ReactNode }) {
  return <p className={styles.empty}>{children}</p>;
}

export function SettingsNotice({
  children,
  tone = 'neutral',
}: {
  children: ReactNode;
  tone?: 'neutral' | 'success' | 'danger';
}) {
  return (
    <div className={styles.notice} data-tone={tone} role="status">
      {children}
    </div>
  );
}
