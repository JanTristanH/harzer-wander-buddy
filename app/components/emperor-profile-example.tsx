import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { ProfileAvatar } from '@/components/badge-artwork';
import { BadgeTitle } from '@/components/badge-title';
import { BuddyColors, Fonts } from '@/constants/theme';
import { profileFrameLayout } from '@/lib/profile-frame-geometry';

const AVATAR_SIZE = 100;
// ProfileAvatar reserves room for every frame; crop it to the visible artwork.
const frame = profileFrameLayout('emperor', AVATAR_SIZE);

/** Invented profile that shows new hikers what collecting every stamp leads to. */
export function EmperorProfileExample() {
  const { fontScale } = useWindowDimensions();
  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={{ width: frame.width, height: frame.height }}>
          <View style={{ position: 'absolute', left: -frame.left, top: -frame.top }}>
            <ProfileAvatar frame="emperor" image={require('@/assets/images/avatars/lynx.webp')} size={AVATAR_SIZE} />
          </View>
        </View>
        {/* Moves below the avatar once larger text no longer fits next to it. */}
        <View style={[styles.identity, { flexBasis: 118 * fontScale }]}>
          <Text style={styles.eyebrow}>BEISPIEL</Text>
          <Text style={styles.name}>Leo Luchs</Text>
          <View style={styles.title}><BadgeTitle title="Wanderkaiser" /></View>
        </View>
      </View>
      <Text style={styles.copy}>
        Mit allen 222 regulären Stempelstellen schaltest du den Kaiserrahmen und den Titel Wanderkaiser oder Wanderkaiserin für dein Profil frei.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12, padding: 20, borderRadius: 24, backgroundColor: BuddyColors.card },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  identity: { flexGrow: 1, flexShrink: 1, gap: 4 },
  eyebrow: { color: BuddyColors.eyebrow, fontSize: 11, fontWeight: '700', letterSpacing: 2 },
  name: { color: BuddyColors.titleText, fontFamily: Fonts.serif, fontSize: 20, lineHeight: 26 },
  title: { flexDirection: 'row' },
  copy: { color: BuddyColors.body, fontSize: 13, lineHeight: 20 },
});
