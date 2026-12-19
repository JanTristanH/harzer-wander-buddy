import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { BuddyBackdrop } from '@/components/page-shell';

export default function WebAdminParkingFallback() {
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

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 12,
    textAlign: 'center',
  },
  body: {
    fontSize: 14,
    textAlign: 'center',
  },
});
