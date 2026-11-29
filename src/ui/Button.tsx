import React from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { RADII, TOUCH_TARGET_MIN, TYPE, type ThemePalette } from '../theme';

export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger';

export interface CraftButtonProps {
  readonly label: string;
  readonly onPress: () => void;
  readonly palette: ThemePalette;
  readonly variant?: ButtonVariant;
  readonly compact?: boolean;
  readonly selected?: boolean;
  readonly disabled?: boolean;
  readonly reducedMotion?: boolean;
  readonly accessibilityLabel?: string;
  readonly accessibilityHint?: string;
  readonly testID?: string;
  readonly style?: StyleProp<ViewStyle>;
  readonly textStyle?: StyleProp<TextStyle>;
}

export const CraftButton: React.FC<CraftButtonProps> = ({
  label,
  onPress,
  palette,
  variant = 'secondary',
  compact = false,
  selected = false,
  disabled = false,
  reducedMotion = false,
  accessibilityLabel,
  accessibilityHint,
  testID,
  style,
  textStyle,
}) => {
  const bg =
    variant === 'primary'
      ? palette.accent
      : variant === 'danger'
        ? palette.miss
        : variant === 'quiet'
          ? selected
            ? palette.soft
            : 'transparent'
          : selected
            ? palette.soft
            : palette.paper;

  const fg =
    variant === 'primary'
      ? palette.onAccent
      : variant === 'danger'
        ? '#ffffff'
        : palette.ink;

  const borderColor =
    selected
      ? palette.accent
      : variant === 'primary' || variant === 'danger'
        ? 'transparent'
        : palette.line;

  const borderWidth = selected ? 2 : 1;

  return (
    <Pressable
      testID={testID}
      disabled={disabled}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ selected, disabled }}
      style={({ pressed }) => [
        styles.base,
        compact ? styles.compact : styles.regular,
        {
          backgroundColor: bg,
          borderColor,
          borderWidth,
          opacity: disabled ? 0.5 : pressed ? 0.88 : 1,
          transform: !reducedMotion && pressed ? [{ scale: 0.98 }] : undefined,
        },
        style,
      ]}
    >
      <Text
        style={[
          variant === 'primary' ? TYPE.buttonPrimary : TYPE.button,
          compact && styles.compactText,
          { color: fg },
          textStyle,
        ]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
      >
        {label}
      </Text>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  base: {
    minHeight: TOUCH_TARGET_MIN,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  regular: {
    minHeight: TOUCH_TARGET_MIN,
  },
  compact: {
    minHeight: TOUCH_TARGET_MIN,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  compactText: {
    fontSize: 13,
  },
});
