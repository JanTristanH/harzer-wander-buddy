import React, { useState } from 'react';

import type { VisitDayFieldProps } from '@/components/visit-day-field';
import { BuddyColors } from '@/constants/theme';

const MIN_DAY = '1900-01-01';

function toInputValue(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
}

export function VisitDayField({ value, onChange }: VisitDayFieldProps) {
  const [text, setText] = useState(value ? toInputValue(value) : '');
  const today = toInputValue(new Date());
  return (
    <input
      aria-label="Neues Datum"
      max={today}
      min={MIN_DAY}
      onChange={({ target }) => {
        setText(target.value);
        const [year, month, day] = target.value.split('-').map(Number);
        onChange(target.value >= MIN_DAY && target.value <= today ? new Date(year, month - 1, day) : null);
      }}
      style={{
        backgroundColor: BuddyColors.input, border: `1px solid ${BuddyColors.inputBorderStrong}`, borderRadius: 16,
        boxSizing: 'border-box', color: BuddyColors.titleText, font: '20px system-ui, sans-serif', minHeight: 52,
        padding: '10px 16px', width: '100%',
      }}
      type="date"
      value={text}
    />
  );
}
