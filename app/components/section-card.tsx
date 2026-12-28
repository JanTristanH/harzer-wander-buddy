import type { PropsWithChildren, ReactNode } from 'react';
import { Text, View, useWindowDimensions, type ViewProps } from 'react-native';

import { Radii, Spacing } from '@/constants/theme';
import { themedStyles } from '@/hooks/use-theme';

type SectionCardProps = PropsWithChildren<ViewProps & {
  title: string;
  action?: ReactNode;
}>;

/** Shared detail section; callers compose content and optional header actions. */
export function SectionCard({ title, action, children, style, ...props }: SectionCardProps) {
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  return (
    <View {...props} style={[styles.card, style]}>
      <View style={[styles.header, fontScale >= 1.5 && styles.headerLargeText]}>
        <Text style={styles.title}>{title}</Text>
        {action}
      </View>
      {children}
    </View>
  );
}

const useStyles = themedStyles(({ app }) => ({
  card: {
    backgroundColor: app.surface,
    borderRadius: Radii.card,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    gap: Spacing.sm,
    shadowColor: app.shadow,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 3,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerLargeText: {
    flexDirection: 'column',
    alignItems: 'flex-start',
  },
  title: {
    flexShrink: 1,
    color: app.text,
    fontSize: 16,
    lineHeight: 20,
    fontWeight: '600',
  },
}));
