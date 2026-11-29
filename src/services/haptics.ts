import * as Haptics from 'expo-haptics';

export type HapticKind = 'align' | 'clear' | 'perfect' | 'miss' | 'tutorialStep' | 'button';

export class HapticsService {
  private enabled = true;

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  trigger(kind: HapticKind): void {
    if (!this.enabled) {
      return;
    }
    try {
      switch (kind) {
        case 'align':
        case 'button':
          void Haptics.selectionAsync().catch(() => {});
          break;
        case 'clear':
        case 'tutorialStep':
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          break;
        case 'perfect':
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          break;
        case 'miss':
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
          break;
      }
    } catch {
      // Unsupported devices degrade silently.
    }
  }
}
