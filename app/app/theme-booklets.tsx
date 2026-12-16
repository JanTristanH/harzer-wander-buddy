import React from 'react';
import { useRouter } from 'expo-router';
import { SignInRequiredScreen } from '@/components/auth-locked-state';
import { PageShell } from '@/components/page-shell';
import { ThemeBookletsView } from '@/components/theme-booklets-view';
import { useThemeCatalogQuery } from '@/lib/queries';
import { useAuth } from '@/lib/auth';

export default function ThemeBookletsScreen() {
  const router = useRouter();
  const { isAuthenticated } = useAuth();
  const { data, isPending, error, refetch } = useThemeCatalogQuery();
  if (!isAuthenticated) return <SignInRequiredScreen showBack title="Deine Themenhefte" body="Melde dich an, um deinen persönlichen Sammelfortschritt zu sehen." onSignIn={() => router.push('/login' as never)} />;
  return <PageShell eyebrow="Profil" title="Themenhefte & Themenwege"
    subtitle="Entdecke die Stempel, die zu deinem Themenheft oder Wanderweg gehören. Ein Besuch zählt in allen zugeordneten Sammlungen.">
    <ThemeBookletsView collections={data ?? []} loading={isPending} error={error?.message}
      onBadgePress={id => router.push(`/profile/badges/${id}` as never)}
      onStampPress={id => router.push(`/stamps/${id}` as never)} onRefresh={() => void refetch()} />
  </PageShell>;
}
