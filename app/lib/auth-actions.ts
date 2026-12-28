import { confirmAction } from '@/lib/confirm-action';
import { useRouter } from 'expo-router';

import { useAuth } from '@/lib/auth';

const DEFAULT_SIGN_IN_BODY =
  'Diese Aktion ist nur mit einem Konto verfügbar. Möchtest du dich anmelden?';

export function useRequireSignInAction() {
  const router = useRouter();
  const { isAuthenticated } = useAuth();

  return (message = DEFAULT_SIGN_IN_BODY) => {
    if (isAuthenticated) {
      return true;
    }

    confirmAction({
      title: 'Anmelden erforderlich',
      message,
      confirmText: 'Anmelden',
      onConfirm: () => router.push('/login' as never),
    });

    return false;
  };
}
