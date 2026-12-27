import { useTheme } from '@/hooks/use-theme';
import type { TourCreator } from '@/lib/tour-creator';
import { Link } from 'expo-router';
import { Text, type StyleProp, type TextStyle } from 'react-native';

export function TourCreatorName({ creator, linked = true, style }: {
  creator: TourCreator;
  linked?: boolean;
  style?: StyleProp<TextStyle>;
}) {
  const colors = useTheme();
  if (!linked || !creator.href) {
    return <Text numberOfLines={1} style={style}>{creator.label}</Text>;
  }

  return (
    <Link
      accessibilityRole="link"
      href={creator.href as never}
      numberOfLines={1}
      push
      style={[style, { color: colors.buddy.icon, textDecorationLine: 'underline' }]}>
      {creator.label}
    </Link>
  );
}
