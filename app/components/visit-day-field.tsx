import DateTimePicker from '@react-native-community/datetimepicker';
import React, { useState } from 'react';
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
  const [isOpen, setIsOpen] = useState(false);
  const day = value ?? new Date();
  if (Platform.OS === 'ios') {
    return (
      <DateTimePicker display="spinner" locale="de-DE" maximumDate={new Date()} mode="date"
        onChange={(_, date) => { if (date) onChange(date); }}
        textColor={BuddyColors.titleText} themeVariant="light" value={day} />
    );
  }
  return (
    <>
      <PageButton accessibilityLabel={`Neues Datum: ${formatVisitDay(day)}`} icon="calendar" label={formatVisitDay(day)}
        onPress={() => setIsOpen(true)} variant="secondary" />
      {isOpen ? (
        <DateTimePicker display="default" maximumDate={new Date()} mode="date" value={day}
          onChange={(event, date) => {
            setIsOpen(false);
            if (event.type === 'set' && date) onChange(date);
          }} />
      ) : null}
    </>
  );
}
