import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { RADII, SPACING, type ThemePalette } from '../theme';

export interface ModalShellProps {
  readonly visible: boolean;
  readonly palette: ThemePalette;
  readonly onRequestClose: () => void;
  readonly dismissOnBackdrop?: boolean;
  readonly children: React.ReactNode;
}

export const ModalShell: React.FC<ModalShellProps> = ({
  visible,
  palette,
  onRequestClose,
  dismissOnBackdrop = false,
  children,
}) => {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onRequestClose}
    >
      <View style={[styles.backdrop, { backgroundColor: palette.scrim }]}>
        {dismissOnBackdrop ? (
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={onRequestClose}
            accessibilityLabel="Close dialog"
            accessibilityRole="button"
          />
        ) : null}
        <View
          accessibilityViewIsModal
          style={[
            styles.card,
            {
              backgroundColor: palette.paper,
              borderColor: palette.line,
            },
          ]}
        >
          <ScrollView
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
            bounces={false}
          >
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.lg,
  },
  card: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '90%',
    borderRadius: RADII.xl,
    borderWidth: 1,
    elevation: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.24,
    shadowRadius: 24,
    overflow: 'hidden',
  },
  content: {
    padding: 22,
    gap: 12,
  },
});
