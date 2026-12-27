import Feather from '@expo/vector-icons/Feather';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { StampNoticeBadge } from '@/components/stamp-notice-badge';
import { ROUTE_ORDER_BADGE_COLOR } from '@/components/tour-planner-ui';
import { OnImage } from '@/constants/theme';
import { themedStyles } from '@/hooks/use-theme';

/** One stop of a tour, identical in the tour view, the suggestions and the editor. */
export function TourStopRow({ order, title, notices, status, leg, accessibilityLabel, onPress, actions }: {
  order: string;
  title: string;
  notices?: string;
  status?: string | null;
  leg: string;
  accessibilityLabel?: string;
  onPress?: () => void;
  /** Editing controls next to the stop. */
  actions?: ReactNode;
}) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        disabled={!onPress}
        onPress={onPress}
        style={({ pressed }) => [styles.main, pressed && styles.pressed]}>
        <View testID="tour-stop-order-badge" style={styles.badge}>
          <Feather color={OnImage} name="map-pin" size={10} />
          <Text style={styles.badgeLabel}>{order}</Text>
        </View>
        <View style={styles.copy}>
          <Text style={styles.title}>{title}</Text>
          <StampNoticeBadge value={notices} />
          {status ? <Text style={styles.meta}>{status}</Text> : null}
          <Text style={styles.leg}>{leg}</Text>
        </View>
      </Pressable>
      {actions}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line('#d7dfd3'),
  },
  main: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 12 },
  pressed: { opacity: 0.7 },
  badge: {
    minWidth: 32, marginTop: 1, borderRadius: 999, backgroundColor: ROUTE_ORDER_BADGE_COLOR,
    paddingHorizontal: 7, paddingVertical: 3, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3,
  },
  badgeLabel: { color: OnImage, fontSize: 12, lineHeight: 15, fontWeight: '700' },
  copy: { flex: 1, minWidth: 0 },
  title: { fontSize: 14, lineHeight: 19, color: colors.buddy.titleText, fontWeight: '600' },
  meta: { fontSize: 12, lineHeight: 16, color: colors.buddy.hint, marginTop: 2 },
  leg: { fontSize: 12, lineHeight: 16, color: colors.buddy.body, marginTop: 2 },
}));
