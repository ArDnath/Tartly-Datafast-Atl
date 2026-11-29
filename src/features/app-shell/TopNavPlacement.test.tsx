import { expect, test, vi } from 'vitest';
import { render, screen } from '@/test/render';
import { TopNav } from './TopNav';

vi.mock('@/features/auth/hooks/useLoginQuery', () => ({
  useLoginQuery: () => ({
    user: { id: 'user-1', displayName: 'Ada', username: 'ada@example.com' },
    isLoading: false,
  }),
}));

vi.mock('@/features/app-shell/components/UserButton', () => ({
  UserButton: () => <span>Account menu</span>,
}));

vi.mock('@/components/theme/ThemeToggle', () => ({
  ThemeToggle: () => <button type="button">Theme</button>,
}));

test('logout is rendered inside the top nav, not as a fixed corner control', () => {
  const { container } = render(<TopNav />, { route: '/app' });

  const logout = screen.getByRole('link', { name: 'Logout' });

  expect(logout.closest('[data-app-top-nav]')).not.toBeNull();
  expect(logout).toHaveClass('app-nav-action');
  expect(logout).not.toHaveClass('app-logout');
  expect(container.querySelector('.app-upgrade')).toBeNull();
});
