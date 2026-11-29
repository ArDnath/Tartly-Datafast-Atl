import { expect, test } from 'vitest';
import { render, screen } from '@/test/render';
import { AppLogoutButton, AppUpgradeLink } from './AppLogoutButton';

test('logout is an in-nav control, not a fixed corner link', () => {
  render(<AppLogoutButton />, { route: '/app' });

  const logout = screen.getByRole('link', { name: 'Logout' });

  expect(logout).toHaveAttribute('href', '/logout');
  expect(logout).toHaveClass('app-nav-action');
  expect(logout).not.toHaveClass('app-logout');
  expect(logout).toHaveTextContent('Logout');
});

test('the bottom-left affordance links to billing settings', () => {
  render(<AppUpgradeLink />, { route: '/app' });

  const upgrade = screen.getByRole('link', { name: 'Upgrade your plan' });

  expect(upgrade).toHaveAttribute('href', '/app/settings/billing');
  expect(upgrade).toHaveClass('app-upgrade');
  expect(upgrade).toHaveTextContent('Upgrade');
});
