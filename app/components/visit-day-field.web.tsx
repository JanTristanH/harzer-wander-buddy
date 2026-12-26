import React, { useState } from 'react';

import type { VisitDayFieldProps } from '@/components/visit-day-field';
import { useTheme } from '@/hooks/use-theme';

function toInputValue(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
}

export function VisitDayField({ value, onChange }: VisitDayFieldProps) {
  const colors = useTheme();
  const [text, setText] = useState(value ? toInputValue(value) : '');
  return (
    <input
      aria-label="Neues Datum"
      max={toInputValue(new Date())}
      min="1900-01-01"
      onChange={({ target }) => {
        setText(target.value);
        const [year, month, day] = target.value.split('-').map(Number);
        onChange(target.value && target.validity.valid ? new Date(year, month - 1, day) : null);
      }}
      style={{
        backgroundColor: colors.buddy.input, border: `1px solid ${colors.buddy.inputBorderStrong}`, borderRadius: 16,
        boxSizing: 'border-box', color: colors.buddy.titleText, font: '20px system-ui, sans-serif', minHeight: 52,
        padding: '10px 16px', width: '100%',
      }}
      type="date"
      value={text}
    />
  );
}
