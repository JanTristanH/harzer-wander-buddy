import { Link } from 'expo-router';
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { BuddyColors } from '@/constants/theme';

// The account page needs a sign-in; next to it, "Datenschutz" looks like a duplicate.
export function LegalLinks({ showAccount = true }: { showAccount?: boolean }) {
  return <View style={styles.links}>
    <Link href={'/legal/imprint' as never} style={styles.link}>Impressum</Link>
    <Link href={'/legal/privacy' as never} style={styles.link}>Datenschutz</Link>
    <Link href={'/legal/terms' as never} style={styles.link}>Nutzungshinweise</Link>
    {showAccount ? <Link href={'/account-privacy' as never} style={styles.link}>Konto und Datenschutz</Link> : null}
  </View>;
}
const styles = StyleSheet.create({
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, paddingVertical: 18 },
  link: { color: BuddyColors.link, fontSize: 14, textDecorationLine: 'underline', paddingVertical: 8 },
});
