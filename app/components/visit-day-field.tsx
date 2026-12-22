import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import React from 'react';
import { Platform } from 'react-native';

import { PageButton } from '@/components/page-shell';
import { BuddyColors } from '@/constants/theme';
import { formatVisitDay } from '@/lib/redate-visits';

export type VisitDayFieldProps = {
  value: Date | null;
  /** `null` while the entered date is incomplete or outside the allowed range. */
  onChange: (day: Date | null) => void;
};

export function VisitDayField({ value, onChange }: VisitDayFieldProps) {
  const day = value ?? new Date();
  if (Platform.OS === 'ios') {
    return (
      <DateTimePicker display="spinner" locale="de-DE" maximumDate={new Date()} mode="date"
        onChange={(_, date) => { if (date) onChange(date); }}
        textColor={BuddyColors.titleText} themeVariant="light" value={day} />
    );
  }
  // The dialog is opened imperatively: the component would reopen it with the old day on every re-render.
  return (
    <PageButton accessibilityLabel={`Neues Datum: ${formatVisitDay(day)}`} icon="calendar" label={formatVisitDay(day)}
      onPress={() => DateTimePickerAndroid.open({
        maximumDate: new Date(), mode: 'date', value: day,
        onChange: (event, date) => { if (event.type === 'set' && date) onChange(date); },
      })} variant="secondary" />
  );
}
