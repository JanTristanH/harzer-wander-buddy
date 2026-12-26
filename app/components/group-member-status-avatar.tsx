import { themedStyles, useTheme } from '@/hooks/use-theme';
import Feather from '@expo/vector-icons/Feather';
import React from 'react';
import { View } from 'react-native';

import { FriendAvatar } from '@/components/friends-list';

export function GroupMemberStatusAvatar({
  accessible = true,
  accessibilityName,
  image,
  index,
  name,
  size = 32,
  testID,
  visited,
}: {
  accessible?: boolean;
  accessibilityName?: string;
  image?: string;
  index: number;
  name: string;
  size?: number;
  testID?: string;
  visited: boolean;
}) {
  const colors = useTheme();
  const styles = useStyles();
  return (
    <View
      accessibilityLabel={
        accessible ? `${accessibilityName ?? name}: ${visited ? 'besucht' : 'unbesucht'}` : undefined
      }
      accessible={accessible}
      style={{ height: size, width: size }}
      testID={testID}>
      <FriendAvatar
        image={image}
        index={index}
        name={name}
        radius={size / 2}
        size={size}
        testID={testID ? `${testID}-image` : undefined}
      />
      <View
        style={[
          styles.statusBadge,
          visited ? styles.statusBadgeVisited : styles.statusBadgeOpen,
        ]}>
        <Feather
          color={visited ? colors.ink('#f5f3ee') : colors.ink('#7a6a4a')}
          name={visited ? 'check' : 'x'}
          size={12}
        />
      </View>
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  statusBadge: {
    alignItems: 'center',
    borderColor: colors.line('#ffffff'),
    borderRadius: 9,
    borderWidth: 1.5,
    bottom: -2,
    height: 18,
    justifyContent: 'center',
    position: 'absolute',
    right: -2,
    width: 18,
  },
  statusBadgeVisited: {
    backgroundColor: colors.fill('#2e6b4b'),
  },
  statusBadgeOpen: {
    backgroundColor: colors.fill('#ddd2bd'),
  },
}));
