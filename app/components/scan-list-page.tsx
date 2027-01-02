import React, { type PropsWithChildren } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';

import { BuddyBackdrop, PageButton } from '@/components/page-shell';
import { SafeAreaView } from '@/components/safe-area';
import { Layout } from '@/constants/theme';
import { themedStyles } from '@/hooks/use-theme';

/** Full page over the booklet scanner: a title with a way out, a list and one main action below it. */
export function ScanListPage({ title, closeLabel, onClose, action, onAction, disabled, children }: PropsWithChildren<{
  title: string; closeLabel: string; onClose: () => void; action: string; onAction: () => void; disabled?: boolean;
}>) {
  const styles = useStyles();
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.screen}>
        <BuddyBackdrop />
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.title}>{title}</Text>
          <Pressable accessibilityRole="button" hitSlop={8} onPress={onClose} style={styles.close}>
            <Text style={styles.link}>{closeLabel}</Text>
          </Pressable>
        </View>
        {children}
        <View style={styles.footer}>
          <PageButton disabled={disabled} label={action} onPress={onAction} />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const column = { width: '100%', maxWidth: 520, alignSelf: 'center' } as const;
const useStyles = themedStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.buddy.gradient[0] },
  header: { ...column, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, paddingTop: 12 },
  title: { flex: 1, color: colors.buddy.titleText, fontSize: 24, fontWeight: '700' },
  close: { minHeight: Layout.touchTarget, justifyContent: 'center' },
  link: { color: colors.buddy.link, fontSize: 15, fontWeight: '700' },
  footer: { ...column, paddingHorizontal: 20, paddingVertical: 12 },
}));
