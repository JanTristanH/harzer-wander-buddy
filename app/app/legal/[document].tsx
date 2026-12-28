import { useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Text } from 'react-native';
import { LegalLinks } from '@/components/legal-links';
import { PageCard, PageShell } from '@/components/page-shell';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { appConfig } from '@/lib/config';

type LegalContent = { ready: boolean; documents: Record<string, { title: string; text: string }> };
export default function LegalScreen() {
  const styles = useStyles();
  const { buddy } = useTheme();
  const { document } = useLocalSearchParams<{ document: string }>();
  const [content, setContent] = useState<LegalContent | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setContent(null); setError('');
    void fetch(`${appConfig.backendUrl.replace(/\/$/, '')}/legal/content`)
      .then(async response => {
        if (!response.ok) throw new Error('Rechtstexte konnten nicht geladen werden. Bitte prüfe deine Verbindung.');
        return response.json() as Promise<LegalContent>;
      }).then(data => { if (active) setContent(data); })
      .catch(err => { if (active) setError(err instanceof Error ? err.message : 'Laden fehlgeschlagen.'); });
    return () => { active = false; };
  }, [document]);
  const doc = content?.documents[document];
  return <PageShell
    eyebrow="Rechtliches"
    footer={<LegalLinks showAccount={false} />}
    title={doc?.title ?? 'Rechtliches'}>
    {error ? <PageCard><Text accessibilityRole="alert" style={styles.errorText}>{error}</Text></PageCard> : !content ? <ActivityIndicator accessibilityLabel="Rechtstext wird geladen" color={buddy.icon} /> : null}
    {content && !doc ? <PageCard><Text style={styles.text}>Dieser Rechtstext ist nicht verfügbar.</Text></PageCard> : null}
    {doc ? <>
      {!content?.ready && document === 'privacy' ? <PageCard><Text accessibilityRole="alert" style={styles.errorText}>Entwurf: Betriebsangaben noch unvollständig.</Text></PageCard> : null}
      <PageCard><Text selectable style={styles.text}>{doc.text}</Text></PageCard>
    </> : null}
  </PageShell>;
}
const useStyles = themedStyles(({ buddy }) => ({
  text: { fontSize: 15, lineHeight: 24, color: buddy.cardTitle },
  errorText: { fontSize: 14, lineHeight: 21, color: buddy.error },
}));
