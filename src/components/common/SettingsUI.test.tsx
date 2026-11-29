import { expect, test, vi } from 'vitest';
import { render, screen } from '@/test/render';
import { SettingsCombobox, SettingsMeter, SettingsSwitch } from './SettingsUI';

test('SettingsSwitch calls back with the next checked state', async () => {
  const onCheckedChange = vi.fn();
  const { user } = render(
    <SettingsSwitch
      label="Weekly summary"
      description="Get a Monday digest."
      checked={false}
      onCheckedChange={onCheckedChange}
    />,
  );

  await user.click(screen.getByRole('switch', { name: 'Weekly summary' }));
  expect(onCheckedChange).toHaveBeenCalledTimes(1);
  expect(onCheckedChange).toHaveBeenCalledWith(true, expect.anything());
});

test('SettingsMeter exposes an accessible name, value, and range', () => {
  render(
    <SettingsMeter
      label="Events"
      value={40}
      max={100}
      valueText="40 / 100"
      status="Healthy"
      tone="good"
    />,
  );

  const meter = screen.getByRole('meter', { name: 'Events' });
  expect(meter).toHaveAttribute('aria-valuenow', '40');
  expect(meter).toHaveAttribute('aria-valuemax', '100');
  expect(screen.getByText('40 / 100')).toBeInTheDocument();
  expect(screen.getByText('Healthy')).toBeInTheDocument();
});

test('SettingsCombobox filters and reports the chosen value', async () => {
  const onValueChange = vi.fn();
  const { user } = render(
    <SettingsCombobox
      label="Timezone"
      items={[
        { value: 'UTC', label: 'UTC' },
        { value: 'Europe/London', label: 'Europe/London' },
      ]}
      value={null}
      onValueChange={onValueChange}
      placeholder="Search timezones"
    />,
  );

  expect(screen.getByLabelText('Timezone')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Show Timezone' }));
  await user.type(screen.getByPlaceholderText('Search timezones'), 'Lon');
  await user.click(await screen.findByRole('option', { name: 'Europe/London' }));

  expect(onValueChange).toHaveBeenCalledTimes(1);
  expect(onValueChange).toHaveBeenCalledWith('Europe/London', expect.anything());
});
