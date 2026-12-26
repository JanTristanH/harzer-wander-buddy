import { Link } from 'expo-router';
import React from 'react';
import { View } from 'react-native';

import { themedStyles } from '@/hooks/use-theme';

// The account page needs a sign-in; next to it, "Datenschutz" looks like a duplicate.
export function LegalLinks({ showAccount = true }: { showAccount?: boolean }) {
  const styles = useStyles();
  return <View style={styles.links}>
    <Link href={'/legal/imprint' as never} style={styles.link}>Impressum</Link>
    <Link href={'/legal/privacy' as never} style={styles.link}>Datenschutz</Link>
    <Link href={'/legal/terms' as never} style={styles.link}>Nutzungshinweise</Link>
    {showAccount ? <Link href={'/account-privacy' as never} style={styles.link}>Konto und Datenschutz</Link> : null}
  </View>;
}
const useStyles = themedStyles(({ buddy }) => ({
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, paddingVertical: 18 },
  link: { color: buddy.link, fontSize: 14, textDecorationLine: 'underline', paddingVertical: 8 },
}));
