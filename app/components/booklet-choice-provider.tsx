import Feather from '@expo/vector-icons/Feather';
import { useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DialogBackdrop, dialogSurface } from '@/components/ui/dialog-backdrop';
import { PageButton } from '@/components/page-shell';
import { StampingSuccessToast } from '@/components/stamping-success-toast';
import { Fonts, Layout } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { createStampings, type StampBooklet, type Stampbox } from '@/lib/api';
import { BookletChoiceContext, type BookletChoice } from '@/lib/booklet-choice';
import { triggerHaptic } from '@/lib/haptics-preferences';
import { useOfflineVisits } from '@/lib/offline-visits';
import { useAuthorizedRequest, useStampBookletsQuery, useStampVisitsByBookletQuery } from '@/lib/queries';
import { invalidateBookletQueries } from '@/lib/query-invalidation';

type Request = { stamps: readonly Stampbox[]; resolve: (choice: BookletChoice) => void };

const quoted = (booklets: StampBooklet[]) => booklets.map((booklet) => `„${booklet.name}“`).join(' und ');

/** Asks once per stamping which booklets get the stamp. The primary booklet keeps its existing flow. */
export function BookletChoiceProvider({ children }: React.PropsWithChildren) {
  const { data: booklets } = useStampBookletsQuery();
  const offlineVisits = useOfflineVisits();
  const authorizedRequest = useAuthorizedRequest();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const [request, setRequest] = useState<Request | null>(null);
  const pending = useRef<Request | null>(null);
  const [toast, setToast] = useState({ message: '', run: 0, visible: false });
  const showToast = (message: string) => setToast(({ run }) => ({ message, run: run + 1, visible: true }));
  const hasChoice = (booklets?.length ?? 0) > 1;

  const chooseBooklets = useCallback((stamps: readonly Stampbox[]) => {
    if (!hasChoice) return Promise.resolve<BookletChoice>('primary');
    // A second tap while the sheet opens must not leave the first caller waiting.
    if (pending.current) return Promise.resolve<BookletChoice>('cancelled');
    return new Promise<BookletChoice>((resolve) => {
      pending.current = { stamps, resolve };
      setRequest(pending.current);
    });
  }, [hasChoice]);

  function finish(choice: BookletChoice) {
    pending.current?.resolve(choice);
    pending.current = null;
    setRequest(null);
  }

  // Reports success at once and corrects it only if saving fails.
  async function saveOthers(stamps: readonly Stampbox[], others: StampBooklet[], quiet: boolean) {
    if (!quiet) {
      void triggerHaptic('success');
      showToast(`In ${quoted(others)} gestempelt.`);
    }
    try {
      if (offlineVisits.canRecord) {
        for (const booklet of others) for (const stamp of stamps) await offlineVisits.record(stamp, booklet.ID);
      } else {
        const visitedAt = new Date().toISOString();
        const visits = others.flatMap((booklet) => stamps.map((stamp) => (
          { id: Crypto.randomUUID(), stampId: stamp.ID, bookletId: booklet.ID, visitedAt })));
        await authorizedRequest((token) => createStampings(token, visits));
      }
    } catch {
      void triggerHaptic('error');
      showToast(`In ${quoted(others)} konnte nicht gestempelt werden. Bitte erneut versuchen.`);
    }
    await invalidateBookletQueries(queryClient);
  }

  const value = useMemo(() => ({ hasChoice, chooseBooklets }), [hasChoice, chooseBooklets]);
  return (
    <BookletChoiceContext.Provider value={value}>
      {children}
      {request && booklets ? (
        <BookletChoiceSheet
          booklets={booklets}
          onCancel={() => finish('cancelled')}
          onConfirm={(chosen) => {
            const others = chosen.filter((booklet) => !booklet.isPrimary);
            const stampPrimary = others.length < chosen.length;
            if (others.length) void saveOthers(request.stamps, others, stampPrimary);
            finish(stampPrimary ? 'primary' : 'others');
          }}
          stamps={request.stamps}
        />
      ) : null}
      <StampingSuccessToast key={toast.run} message={toast.message} topOffset={insets.top + 10} visible={toast.visible}
        onHide={() => setToast((current) => ({ ...current, visible: false }))} />
    </BookletChoiceContext.Provider>
  );
}

export function BookletChoiceSheet({ booklets, stamps, onCancel, onConfirm }: {
  booklets: StampBooklet[];
  stamps: readonly Stampbox[];
  onCancel: () => void;
  onConfirm: (booklets: StampBooklet[]) => void;
}) {
  const colors = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const [chosenIds, setChosenIds] = useState(() => booklets.filter((booklet) => booklet.isPrimary).map((booklet) => booklet.ID));
  const single = stamps.length === 1 ? stamps[0] : undefined;
  const { data: visits } = useStampVisitsByBookletQuery(single?.ID);
  const chosen = booklets.filter((booklet) => chosenIds.includes(booklet.ID));

  function hint(booklet: StampBooklet) {
    const visitedAt = visits?.[booklet.ID];
    const status = !single ? `${booklet.visitedCount} von ${booklet.totalCount} Stempeln`
      : !visits ? '' : visitedAt ? `zuletzt gestempelt am ${new Date(visitedAt).toLocaleDateString('de-DE')}` : 'hier noch offen';
    return [booklet.isPrimary ? 'Primärheft' : '', status].filter(Boolean).join(' · ');
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.overlay}>
        <DialogBackdrop />
        <Pressable accessible={false} onPress={onCancel} style={StyleSheet.absoluteFill} />
        <View accessibilityViewIsModal style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <Text accessibilityRole="header" style={styles.title}>In welche Hefte?</Text>
          <Text style={styles.hint}>{single ? single.name : `${stamps.length} Stempelstellen`}</Text>
          <ScrollView contentContainerStyle={styles.list} style={styles.scroll}>
            {booklets.map((booklet) => {
              const checked = chosenIds.includes(booklet.ID);
              const detail = hint(booklet);
              return (
                <Pressable
                  key={booklet.ID}
                  accessibilityLabel={[booklet.name, detail].filter(Boolean).join(', ')}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked }}
                  aria-checked={checked}
                  onPress={() => setChosenIds((ids) => checked ? ids.filter((id) => id !== booklet.ID) : [...ids, booklet.ID])}
                  style={[styles.row, checked && styles.rowChecked]}>
                  <View style={[styles.box, checked && styles.boxChecked]}>
                    {checked ? <Feather color={colors.buddy.onPrimary} name="check" size={14} /> : null}
                  </View>
                  <View style={styles.rowBody}>
                    <Text style={styles.name}>{booklet.name}</Text>
                    {detail ? <Text style={styles.hint}>{detail}</Text> : null}
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
          <PageButton disabled={!chosen.length} label={chosen.length > 1 ? `In ${chosen.length} Hefte stempeln` : 'Stempeln'}
            onPress={() => onConfirm(chosen)} />
          <PageButton label="Abbrechen" onPress={onCancel} variant="secondary" />
        </View>
      </View>
    </Modal>
  );
}

const useStyles = themedStyles((colors) => ({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    width: '100%', maxWidth: 560, maxHeight: '85%', alignSelf: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 22,
    borderTopLeftRadius: 24, borderTopRightRadius: 24, ...dialogSurface(colors, colors.buddy.gradient[0]), borderBottomWidth: 0,
  },
  title: { color: colors.buddy.titleText, fontFamily: Fonts.serif, fontSize: 24, lineHeight: 30 },
  scroll: { flexGrow: 0 },
  list: { gap: 8 },
  row: {
    minHeight: Layout.touchTarget, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14,
    borderWidth: 1, borderColor: colors.buddy.border, borderRadius: 18, backgroundColor: colors.buddy.card,
  },
  rowChecked: { backgroundColor: colors.buddy.selected, borderColor: colors.buddy.accent },
  rowBody: { flex: 1, gap: 2 },
  box: {
    width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderWidth: 2,
    borderColor: colors.buddy.inputBorderStrong, borderRadius: 7,
  },
  boxChecked: { borderColor: colors.buddy.accent, backgroundColor: colors.buddy.accent },
  name: { color: colors.buddy.titleText, fontSize: 16, lineHeight: 20, fontWeight: '700' },
  hint: { color: colors.buddy.hint, fontSize: 13, lineHeight: 18 },
}));
