import { BuddyColors } from '@/constants/theme';
import type { TourCreator } from '@/lib/tour-creator';
import { Link } from 'expo-router';
import { Text, type StyleProp, type TextStyle } from 'react-native';

export function TourCreatorName({ creator, linked = true, style }: {
  creator: TourCreator;
  linked?: boolean;
  style?: StyleProp<TextStyle>;
}) {
  if (!linked || !creator.href) {
    return <Text numberOfLines={1} style={style}>{creator.label}</Text>;
  }

  return (
    <Link
      accessibilityRole="link"
      href={creator.href as never}
      numberOfLines={1}
      push
      style={[style, { color: BuddyColors.icon, textDecorationLine: 'underline' }]}>
      {creator.label}
    </Link>
  );
}
