'use client';
import { Column, Loading, Row } from '@talivia/react-zen';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { ThemeToggle } from '@/components/theme/ThemeToggle';
import { useLoginQuery } from '@/features/auth/hooks/useLoginQuery';
import { sanitizeAuthReturnUrl } from '@/features/auth/lib/auth-return-url';
import { resolveClientPostSignInPath } from '@/features/auth/lib/post-signin-destination';
import { APP_SECRET_CONFIGURATION_ERROR_CODE } from '@/lib/app-config';
import type { ApiError } from '@/lib/types';
import { LoginForm } from './LoginForm';

export function LoginPage() {
  const { user, isLoading, error } = useLoginQuery();
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedReturnUrl = searchParams.get('returnUrl');
  const returnUrl = sanitizeAuthReturnUrl(requestedReturnUrl);
  const configurationError =
    (error as ApiError)?.code === APP_SECRET_CONFIGURATION_ERROR_CODE ? error : undefined;

  useEffect(() => {
    if (user) {
      router.replace(resolveClientPostSignInPath(returnUrl, Boolean(user.onboardingRequired)));
    }
  }, [user, router, returnUrl]);

  if (isLoading || user) {
    return (
      <>
        <ThemeToggle floating />
        <Loading placement="absolute" />
      </>
    );
  }

  return (
    <Row className="talivia-auth-shell talivia-auth-split" height="100vh">
      <ThemeToggle floating />
      <div className="talivia-auth-visual" aria-hidden="true">
        <img
          className="talivia-auth-visual-image"
          src="/images/retro-halftone-mountain-sunset.png"
          alt=""
          decoding="async"
        />
      </div>
      <Column className="talivia-auth-split-panel" alignItems="center" justifyContent="center">
        <LoginForm
          returnUrl={returnUrl}
          initialError={configurationError}
          errorCode={searchParams.get('error')}
        />
      </Column>
    </Row>
  );
}
