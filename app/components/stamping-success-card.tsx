import { themedStyles, useTheme } from '@/hooks/use-theme';
import Feather from '@expo/vector-icons/Feather';
import React from 'react';
import { Image } from 'expo-image';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { triggerHaptic } from '@/lib/haptics-preferences';
import { useRouter } from 'expo-router';
import { useAuth } from '@/lib/auth';
import type { BadgeEntry } from '@/lib/badge-types';
import type { StampingFeedback } from '@/lib/stamping-feedback';
import { announce } from './booklet-scan-progress';
import { BadgeArtwork } from './badge-artwork';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

function UnlockShine() {
  const reducedMotion = useReducedMotion();
  const offset = useSharedValue(-40);
  React.useEffect(() => {
    if (!reducedMotion) offset.value = withTiming(80, { duration: 950 });
  }, [offset, reducedMotion]);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: offset.value }, { rotate: '20deg' }],
  }));
  if (reducedMotion) return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', bottom: 0, width: 64, height: 64, borderRadius: 32, overflow: 'hidden' }}>
      <Animated.View style={[{ width: 24, height: 90, top: -13 }, style]}>
        <LinearGradient
          colors={['#ffffff00', '#ffffffaa', '#ffffff00']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
    </View>
  );
}

/**
 * Opens a single new badge, where it can be added to the profile, or the album for several.
 * Undefined during the onboarding, which every other page leads back to.
 */
export function useOpenBadges() {
  const router = useRouter();
  const { hasCompletedOnboarding } = useAuth();
  if (!hasCompletedOnboarding) return undefined;
  return (badges: BadgeEntry[]) => router.push(
    (badges.length === 1 ? `/profile/badges/${badges[0].id}` : '/profile/badges') as never);
}

/** Without `onClose` the card is part of a page, which keeps its own primary action. */
export function StampingSuccessCard({ feedback, friendVisitCount = 0, savedVisitCount = 0, onClose, onBadges }: {
  feedback: StampingFeedback | null;
  friendVisitCount?: number;
  savedVisitCount?: number;
  onClose?(): void;
  onBadges?(badges: BadgeEntry[]): void;
}) {
  const colors = useTheme();
  const hasNewBadge = !!feedback?.newBadges.length;
  React.useEffect(() => { if (hasNewBadge) void triggerHaptic('badgeEarned'); }, [hasNewBadge]);
  const styles = useStyles();
  const { height } = useWindowDimensions();
  const badges = feedback?.newBadges ?? [];
  const badge = badges[0];
  const title = badges.length > 1 ? `${badges.length} neue Abzeichen freigeschaltet!` : badge ? `${badge.name} freigeschaltet!`
    : feedback?.newPlaces ? feedback.places.length === 1 ? `${feedback.places[0]} gesammelt!` : 'Deine Sammlung wächst!'
      : feedback?.visitCount ? 'Besuch festgehalten'
        : savedVisitCount ? 'Besuche gespeichert' : 'Gruppenbesuche gespeichert';
  React.useEffect(() => announce(title), [title]);
  return <View style={[styles.card, onClose && styles.floating]} testID="stamping-success-card">
    <View style={styles.header}>
      <View style={styles.heading}>
        <Feather name={badge ? 'award' : 'check-circle'} size={22} color={colors.ink('#2e6b4b')} />
        <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={styles.title}>{title}</Text>
      </View>
      {onClose ? <Pressable accessibilityRole="button" accessibilityLabel="Erfolg schließen" onPress={onClose} style={styles.close}>
        <Feather name="x" size={22} color={colors.ink('#2e6b4b')} />
      </Pressable> : null}
    </View>
    <ScrollView style={onClose && { maxHeight: height * 0.4 }} contentContainerStyle={styles.body}>
      {badges.length > 1 ? <View style={styles.badges}>
        {badges.map(entry => <BadgeArtwork key={entry.id} entry={entry} size={48} />)}
      </View> : badge ? <View style={styles.milestone}>
        <View>
          <BadgeArtwork entry={badge} size={64} />
          <UnlockShine key={badge.id} />
        </View>
        {onClose ? <Image source={require('@/assets/images/buddy/stamp-success-badge.png')} contentFit="contain" style={{ width: 64, height: 64 }} accessible={false} /> : null}
      </View> : null}
      {feedback?.visitCount ? <>
        <Text style={styles.progress}>
          {feedback.newPlaces ? `${feedback.beforeCount} → ${feedback.afterCount} reguläre Stempel`
            : `Erneut besucht · weiterhin ${feedback.afterCount} reguläre Stempel`}
        </Text>
        {!badge && feedback.nextGoal ? <Text style={styles.text}>
          Nächstes Ziel: {feedback.nextGoal.name} · {feedback.nextGoal.progress.map(part => `${part.current}/${part.total} ${part.label}`).join(' · ')}
        </Text> : null}
      </> : null}
      {badges.length > 1 ? <Text style={styles.text}>
        Neu im digitalen Album: {badges.map(entry => entry.name).join(', ')}.
      </Text> : null}
      {!feedback && savedVisitCount > 0 ? <Text style={styles.text}>
        {savedVisitCount} {savedVisitCount === 1 ? 'Besuch bestätigt.' : 'Besuche bestätigt.'}
      </Text> : null}
      {friendVisitCount > 0 ? <Text style={styles.text}>
        {feedback?.visitCount || savedVisitCount ? 'Zusätzlich ' : ''}{friendVisitCount} {friendVisitCount === 1 ? 'Besuch' : 'Besuche'} für die Gruppe gespeichert.
      </Text> : null}
      {badge && onBadges ? <Pressable accessibilityRole="button" onPress={() => onBadges(badges)} style={[styles.action, !onClose && styles.secondary]}>
        <Text style={[styles.actionText, !onClose && styles.secondaryText]}>Abzeichen ansehen</Text>
      </Pressable> : null}
    </ScrollView>
  </View>;
}

const useStyles = themedStyles((colors) => ({
  card: { width: '100%', maxWidth: 430, alignSelf: 'center', backgroundColor: colors.fill('#f2f6e9'), borderColor: colors.line('#b9c9a8'), borderWidth: 1, borderRadius: 20, padding: 12 },
  floating: { elevation: 12, boxShadow: '0 8px 28px rgba(22,42,25,0.18)' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  heading: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 },
  title: { flex: 1, color: colors.ink('#214d36'), fontSize: 18, lineHeight: 24, fontWeight: '700' },
  close: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  body: { gap: 8, paddingHorizontal: 4, paddingBottom: 4 },
  milestone: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10, rowGap: 4 },
  progress: { color: colors.ink('#214d36'), fontSize: 17, lineHeight: 24, fontWeight: '700', fontVariant: ['tabular-nums'] },
  text: { color: colors.ink('#3c513d'), fontSize: 14, lineHeight: 21 },
  action: { alignSelf: 'flex-start', marginTop: 4, minHeight: 48, borderRadius: 12, backgroundColor: colors.fill('#2e6b4b'), paddingHorizontal: 14, justifyContent: 'center' },
  actionText: { color: colors.ink('#fff'), fontSize: 14, fontWeight: '700' },
  secondary: { backgroundColor: colors.buddy.secondary },
  secondaryText: { color: colors.buddy.onSecondary },
}));
