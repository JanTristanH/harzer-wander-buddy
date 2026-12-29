import React, { useState } from 'react';
import { Modal, ScrollView, Text, View } from 'react-native';

import { DialogBackdrop, dialogSurface } from '@/components/ui/dialog-backdrop';
import { PageButton } from '@/components/page-shell';
import { DialogCard } from '@/components/ui/motion';
import { VisitDayField } from '@/components/visit-day-field';
import { Fonts } from '@/constants/theme';
import { themedStyles } from '@/hooks/use-theme';
import { formatVisitDay, redateVisits, type RedatePlan } from '@/lib/redate-visits';

type Props = {
  plan: RedatePlan;
  disabled: boolean;
  onCancel: () => void;
  onSave: (day: Date) => void;
};

/** Asks for one new day for all visits of the plan and names everything that stays unchanged. */
export function RedateVisitsDialog({ plan, disabled, onCancel, onSave }: Props) {
  const styles = useStyles();
  const times = plan.visits.map((visit) => Date.parse(visit.visitedAt));
  const first = formatVisitDay(new Date(Math.min(...times)));
  const last = formatVisitDay(new Date(Math.max(...times)));
  const [day, setDay] = useState<Date | null>(() => new Date(Math.min(Math.max(...times), Date.now())));
  const count = plan.visits.length;
  const { unvisitedCount, repeatedCount } = plan;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.overlay}>
        <DialogBackdrop />
        <DialogCard accessibilityViewIsModal style={styles.card}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <Text accessibilityRole="header" style={styles.title}>Besuchsdatum ändern</Text>
            <Text style={styles.body}>
              {count === 1 ? '1 Besuch bekommt' : `${count} Besuche bekommen`} das gewählte Datum. Die Uhrzeit bleibt erhalten.
            </Text>
            <Text style={styles.body}>Bisher: {first === last ? first : `${first} bis ${last}`}</Text>
            <VisitDayField value={day} onChange={setDay} />
            {repeatedCount > 0 ? (
              <Text style={styles.hint}>
                {repeatedCount === 1 ? '1 Stelle mit mehreren Besuchen bleibt' : `${repeatedCount} Stellen mit mehreren Besuchen bleiben`} unverändert.
              </Text>
            ) : null}
            {unvisitedCount > 0 ? (
              <Text style={styles.hint}>
                {unvisitedCount === 1 ? '1 Stelle ohne Besuch bleibt' : `${unvisitedCount} Stellen ohne Besuch bleiben`} ungestempelt.
              </Text>
            ) : null}
            <View style={styles.actions}>
              <PageButton label="Abbrechen" onPress={onCancel} style={styles.action} variant="secondary" />
              <PageButton disabled={disabled || !day || redateVisits(plan.visits, day).length === 0} label="Übernehmen"
                onPress={() => { if (day) onSave(day); }} style={styles.action} />
            </View>
          </ScrollView>
        </DialogCard>
      </View>
    </Modal>
  );
}

const useStyles = themedStyles((colors) => ({
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 420, maxHeight: '100%', borderRadius: 22, ...dialogSurface(colors, colors.buddy.gradient[0]) },
  content: { padding: 24, gap: 16 },
  title: { color: colors.buddy.titleText, fontFamily: Fonts.serif, fontSize: 28, lineHeight: 34 },
  body: { color: colors.buddy.body, fontSize: 15, lineHeight: 23 },
  hint: { color: colors.buddy.hint, fontSize: 13, lineHeight: 20 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  action: { flexGrow: 1 },
}));
