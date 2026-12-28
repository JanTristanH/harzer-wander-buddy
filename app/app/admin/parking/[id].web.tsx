import React from 'react';
import { Text, View } from 'react-native';

import { BuddyBackdrop } from '@/components/page-shell';
import { themedStyles } from '@/hooks/use-theme';

export default function WebAdminParkingFallback() {
  const styles = useStyles();
  return (
    <View style={styles.container}>
      <BuddyBackdrop />
      <Text style={styles.title}>Admin-Karte im Web nicht verfügbar</Text>
      <Text style={styles.body}>
        Das Bearbeiten von Parkplätzen mit Karte ist aktuell nur in der mobilen App verfügbar.
      </Text>
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  title: {
    color: colors.ink('#000000'),
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 12,
    textAlign: 'center',
  },
  body: {
    color: colors.ink('#000000'),
    fontSize: 14,
    textAlign: 'center',
  },
}));
