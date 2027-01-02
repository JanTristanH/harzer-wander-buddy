import Feather from '@expo/vector-icons/Feather';
import React, { memo, useCallback, useMemo, useRef, useState } from 'react';
import { FlatList, Modal, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';

import { DialogBackdrop, dialogSurface } from '@/components/ui/dialog-backdrop';
import { PageButton } from '@/components/page-shell';
import { DialogCard } from '@/components/ui/motion';
import { VisitDayField } from '@/components/visit-day-field';
import { Fonts, Layout } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import type { Stampbox, VisitStamping } from '@/lib/api';
import { formatVisitDay } from '@/lib/redate-visits';
import { isSpecialStamp } from '@/lib/stamp-catalog';

export type NumberField = { stamp: Stampbox; label: string; /** Places sharing the number, e.g. after a move. */ places: Stampbox[]; visitCount: number };

const GAP = 8;
const MIN_TILE_WIDTH = 50;

/** One field per regular number, and the special stamps by name. */
export function numberFields(stamps: readonly Stampbox[], visits: readonly VisitStamping[]) {
  const counts = new Map<string, number>();
  for (const { stamp_ID } of visits) if (stamp_ID) counts.set(stamp_ID, (counts.get(stamp_ID) ?? 0) + 1);
  const regular = new Map<number, NumberField>();
  const special: NumberField[] = [];
  for (const stamp of stamps) {
    const visitCount = counts.get(stamp.ID) ?? 0;
    if (isSpecialStamp(stamp)) {
      special.push({ stamp, label: stamp.name, places: [stamp], visitCount });
      continue;
    }
    const number = Number(stamp.number);
    const field = regular.get(number);
    if (field) {
      field.places.push(stamp);
      field.visitCount += visitCount;
    } else regular.set(number, { stamp, label: String(number), places: [stamp], visitCount });
  }
  return {
    regular: [...regular].sort(([a], [b]) => a - b).map(([, field]) => field),
    special: special.sort((a, b) => a.label.localeCompare(b.label, 'de')),
  };
}

/** Five or ten columns keep the numbers easy to find; large type gets fewer. */
export function columnCount(width: number, fontScale: number) {
  const fits = Math.floor((width + GAP) / (MIN_TILE_WIDTH * Math.max(1, Math.min(fontScale, 2)) + GAP));
  return fits >= 10 ? 10 : fits >= 5 ? 5 : Math.max(2, fits);
}

type Row = { key: string; fields?: NumberField[]; special?: NumberField; toggle?: boolean };

/** The numbers of a booklet as fields: a tap sets the stamp, another one removes it. */
export function BookletNumberGrid({ stamps, visits, header, day, disabled, onDayChange, onToggle }: {
  stamps: readonly Stampbox[];
  visits: readonly VisitStamping[];
  header: React.ReactElement;
  /** Day of new stamps, null for today. */
  day: Date | null;
  disabled: boolean;
  onDayChange: (day: Date | null) => void;
  onToggle: (field: NumberField) => void;
}) {
  const colors = useTheme();
  const styles = useStyles();
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const [showSpecial, setShowSpecial] = useState(false);
  const [choosingDay, setChoosingDay] = useState(false);
  const { regular, special } = useMemo(() => numberFields(stamps, visits), [stamps, visits]);
  const columns = columnCount((width || Math.min(windowWidth, 640)) - 56, fontScale);
  const collected = special.filter((field) => field.visitCount).length;

  const rows = useMemo(() => {
    const result: Row[] = [];
    for (let i = 0; i < regular.length; i += columns) {
      const fields = regular.slice(i, i + columns);
      result.push({ key: `n${fields[0].label}`, fields });
    }
    if (special.length) result.push({ key: 'special', toggle: true });
    if (showSpecial) for (const field of special) result.push({ key: field.stamp.ID, special: field });
    return result;
  }, [columns, regular, showSpecial, special]);

  // Stable, so that a tap redraws only the field it changes.
  const latest = useRef(onToggle);
  latest.current = onToggle;
  const press = useCallback((field: NumberField) => latest.current(field), []);

  return (
    <>
      <FlatList
        ListHeaderComponent={<>
          {header}
          <View style={styles.intro}>
            <Text style={styles.hint}>Tippe auf eine Nummer, um sie zu stempeln. Tippe noch einmal, um den Stempel zu entfernen.</Text>
            <Pressable accessibilityLabel={`Datum für neue Stempel: ${day ? formatVisitDay(day) : 'Heute'}. Ändern`} accessibilityRole="button"
              onPress={() => setChoosingDay(true)} style={({ pressed }) => [styles.day, pressed && styles.pressed]}>
              <Feather color={colors.buddy.icon} name="calendar" size={18} />
              <Text style={styles.dayLabel}>Datum für neue Stempel: <Text style={styles.dayValue}>{day ? formatVisitDay(day) : 'Heute'}</Text></Text>
              <Text style={styles.link}>Ändern</Text>
            </Pressable>
          </View>
        </>}
        contentContainerStyle={styles.content}
        data={rows}
        initialNumToRender={14}
        keyExtractor={(row) => row.key}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        renderItem={({ item }) => item.fields ? (
          <View style={styles.row}>
            {item.fields.map((field) => <NumberTile key={field.label} disabled={disabled} field={field} onPress={press} />)}
            {/* Keeps the fields of an incomplete last row in their columns. */}
            {Array.from({ length: columns - item.fields.length }, (_, i) => <View key={i} style={styles.filler} />)}
          </View>
        ) : item.special ? <SpecialRow disabled={disabled} field={item.special} onPress={press} /> : (
          <Pressable accessibilityLabel={`Sonderstempel, ${collected} von ${special.length} gestempelt`} accessibilityRole="button"
            accessibilityState={{ expanded: showSpecial }} aria-expanded={showSpecial} onPress={() => setShowSpecial((shown) => !shown)}
            style={({ pressed }) => [styles.sectionHeader, pressed && styles.pressed]}>
            <View style={styles.fill}>
              <Text style={styles.sectionTitle}>Sonderstempel</Text>
              <Text style={styles.hint}>{collected} von {special.length} gestempelt. Sie zählen nicht zu den {regular.length} Nummern.</Text>
            </View>
            <Feather color={colors.buddy.icon} name={showSpecial ? 'chevron-up' : 'chevron-down'} size={22} />
          </Pressable>
        )}
        style={styles.fill}
      />
      {choosingDay ? <DayDialog body="Gilt für alle Stempel, die du ab jetzt in dieser Übersicht setzt. Vorhandene behalten ihr Datum."
        day={day} title="Datum für neue Stempel" onCancel={() => setChoosingDay(false)} onSave={(next) => { setChoosingDay(false); onDayChange(next); }} /> : null}
    </>
  );
}

type FieldProps = { field: NumberField; disabled: boolean; onPress: (field: NumberField) => void };
const sameField = (a: FieldProps, b: FieldProps) => a.disabled === b.disabled && a.onPress === b.onPress &&
  a.field.stamp === b.field.stamp && a.field.visitCount === b.field.visitCount && a.field.places.length === b.field.places.length;

function visitHint(count: number) { return count > 1 ? `, ${count} Besuche` : ''; }

const NumberTile = memo(function NumberTile({ field, disabled, onPress }: FieldProps) {
  const colors = useTheme();
  const styles = useStyles();
  const checked = field.visitCount > 0;
  return (
    <Pressable accessibilityLabel={`Nummer ${field.label}, ${field.stamp.name}${visitHint(field.visitCount)}`} accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }} aria-checked={checked} disabled={disabled} onPress={() => onPress(field)}
      style={({ pressed }) => [styles.tile, checked && styles.checked, disabled && styles.disabled, pressed && styles.pressed]}>
      <Text maxFontSizeMultiplier={2} numberOfLines={1} style={[styles.number, checked && styles.numberChecked]}>{field.label}</Text>
      <View style={styles.mark}>
        {checked ? <View style={styles.check}><Feather color={colors.buddy.onPrimary} name="check" size={11} /></View> : null}
        {field.visitCount > 1 ? <Text maxFontSizeMultiplier={1.4} style={styles.count}>{field.visitCount}×</Text> : null}
      </View>
    </Pressable>
  );
}, sameField);

const SpecialRow = memo(function SpecialRow({ field, disabled, onPress }: FieldProps) {
  const colors = useTheme();
  const styles = useStyles();
  const checked = field.visitCount > 0;
  return (
    <Pressable accessibilityLabel={`Sonderstempel ${field.label}${visitHint(field.visitCount)}`} accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }} aria-checked={checked} disabled={disabled} onPress={() => onPress(field)}
      style={({ pressed }) => [styles.special, checked && styles.checked, disabled && styles.disabled, pressed && styles.pressed]}>
      <View style={[styles.box, checked && styles.boxChecked]}>
        {checked ? <Feather color={colors.buddy.onPrimary} name="check" size={14} /> : null}
      </View>
      <Text style={[styles.specialName, checked && styles.numberChecked]}>{field.label}</Text>
      {field.visitCount > 1 ? <Text style={styles.count}>{field.visitCount}×</Text> : null}
    </Pressable>
  );
}, sameField);

/** Asks for the day of new stamps; null stands for today. */
export function DayDialog({ title, body, day, onCancel, onSave }: {
  title: string; body: string; day: Date | null; onCancel: () => void; onSave: (day: Date | null) => void;
}) {
  const styles = useStyles();
  const [value, setValue] = useState<Date | null>(() => day ?? new Date());
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.overlay}>
        <DialogBackdrop />
        <DialogCard accessibilityViewIsModal style={styles.dialog}>
          <ScrollView contentContainerStyle={styles.dialogContent} keyboardShouldPersistTaps="handled">
            <Text accessibilityRole="header" style={styles.dialogTitle}>{title}</Text>
            <Text style={styles.body}>{body}</Text>
            <VisitDayField value={value} onChange={setValue} />
            <View style={styles.actions}>
              <PageButton label="Abbrechen" onPress={onCancel} style={styles.action} variant="secondary" />
              <PageButton disabled={!value} label="Übernehmen" style={styles.action}
                onPress={() => onSave(value && value.toDateString() !== new Date().toDateString() ? value : null)} />
            </View>
          </ScrollView>
        </DialogCard>
      </View>
    </Modal>
  );
}

const useStyles = themedStyles((colors) => ({
  fill: { flex: 1 },
  content: { paddingHorizontal: 28, paddingTop: 8, paddingBottom: 16, gap: GAP },
  intro: { gap: 10, paddingBottom: 6 },
  hint: { color: colors.buddy.hint, fontSize: 13, lineHeight: 18 },
  day: {
    minHeight: Layout.touchTarget, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8,
    borderRadius: 16, backgroundColor: colors.buddy.card,
  },
  dayLabel: { flex: 1, color: colors.buddy.body, fontSize: 14, lineHeight: 20 },
  dayValue: { color: colors.buddy.titleText, fontWeight: '700' },
  link: { color: colors.buddy.link, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  row: { flexDirection: 'row', gap: GAP },
  filler: { flex: 1 },
  tile: {
    flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 1, paddingVertical: 4,
    borderWidth: 2, borderColor: colors.buddy.border, borderRadius: 14, backgroundColor: colors.buddy.card,
  },
  checked: { borderColor: colors.buddy.accent, backgroundColor: colors.buddy.selected },
  number: { color: colors.buddy.body, fontSize: 17, lineHeight: 22, fontWeight: '500' },
  numberChecked: { color: colors.buddy.titleText, fontWeight: '700' },
  // Always takes its space, so the number stays in place when the check appears.
  mark: { minHeight: 16, flexDirection: 'row', alignItems: 'center', gap: 3 },
  check: { width: 16, height: 16, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: colors.buddy.accent },
  count: { color: colors.buddy.titleText, fontSize: 12, lineHeight: 16, fontWeight: '700' },
  sectionHeader: { minHeight: Layout.touchTarget, flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16, paddingVertical: 8 },
  sectionTitle: { color: colors.buddy.titleText, fontSize: 16, lineHeight: 20, fontWeight: '700' },
  special: {
    minHeight: Layout.touchTarget, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10,
    borderWidth: 2, borderColor: colors.buddy.border, borderRadius: 16, backgroundColor: colors.buddy.card,
  },
  specialName: { flex: 1, color: colors.buddy.body, fontSize: 15, lineHeight: 20 },
  box: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.buddy.inputBorderStrong, borderRadius: 7 },
  boxChecked: { borderColor: colors.buddy.accent, backgroundColor: colors.buddy.accent },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  dialog: { width: '100%', maxWidth: 420, maxHeight: '100%', borderRadius: 22, ...dialogSurface(colors, colors.buddy.gradient[0]) },
  dialogContent: { padding: 24, gap: 16 },
  dialogTitle: { color: colors.buddy.titleText, fontFamily: Fonts.serif, fontSize: 28, lineHeight: 34 },
  body: { color: colors.buddy.body, fontSize: 15, lineHeight: 23 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  action: { flexGrow: 1 },
  disabled: { opacity: 0.48 },
  pressed: { opacity: 0.88 },
}));
