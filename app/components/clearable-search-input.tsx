import { Layout } from '@/constants/theme';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import Feather from '@expo/vector-icons/Feather';
import React, { forwardRef, useState } from 'react';
import { Platform, Pressable, TextInput, type TextInputProps, View, type TextInputInstance } from 'react-native';

type ClearableSearchInputProps = TextInputProps & {
  /** Inputs outside an existing horizontal search shell keep their natural width. */
  standalone?: boolean;
};

export const ClearableSearchInput = forwardRef<TextInputInstance, ClearableSearchInputProps>(
  function ClearableSearchInput({ standalone = false, style, value, onChangeText, editable, onFocus, onBlur, ...props }, ref) {
    const styles = useStyles();
    const { app } = useTheme();
    const input = React.useRef<TextInputInstance>(null);
    React.useImperativeHandle(ref, () => input.current!);
    const [focused, setFocused] = useState(false);
    const canClear = Boolean(value?.length) && editable !== false && Boolean(onChangeText);

    return (
      <View style={[standalone ? styles.standalone : styles.container, Platform.OS === 'web' && focused && !onFocus && styles.focused]}>
        <TextInput
          {...props}
          ref={input}
          onFocus={(event) => { setFocused(true); onFocus?.(event); }}
          onBlur={(event) => { setFocused(false); onBlur?.(event); }}
          clearButtonMode="never"
          editable={editable}
          onChangeText={onChangeText}
          style={[style, styles.input, Platform.OS === 'web' && { outlineStyle: 'solid', outlineWidth: 0, outlineColor: 'transparent' }, canClear && styles.inputWithClearButton]}
          value={value}
        />
        {canClear ? (
          <Pressable
            accessibilityLabel="Suche leeren"
            accessibilityRole="button"
            onPress={() => {
              onChangeText?.('');
              input.current?.focus();
            }}
            style={({ pressed }) => [styles.clearButton, pressed && styles.pressed]}>
            <Feather color={app.textMuted} name="x" size={18} />
          </Pressable>
        ) : null}
      </View>
    );
  }
);

const useStyles = themedStyles(({ app }) => ({
  container: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
  },
  standalone: {
    flexDirection: 'row',
  },
  focused: {
    outlineColor: app.primary,
    outlineWidth: 2,
    outlineStyle: 'solid',
    borderRadius: 4,
  },
  input: {
    flex: 1,
    minWidth: 0,
  },
  inputWithClearButton: {
    paddingRight: Layout.touchTarget,
  },
  clearButton: {
    // Centered by the row and without taking up space: `top: '50%'` landed too low in short fields.
    alignSelf: 'center',
    flexShrink: 0,
    marginLeft: -Layout.touchTarget,
    marginVertical: -Layout.touchTarget / 2,
    height: Layout.touchTarget,
    width: Layout.touchTarget,
    minHeight: Layout.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.55,
  },
}));
