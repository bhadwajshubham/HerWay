import { useEffect, useMemo, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { Download, Smartphone } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import type { AppTheme } from '../theme';
import { SpringPressable } from './SpringPressable';
import { hapticSelection, hapticSuccess } from '../lib/haptics';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function isStandaloneMode(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
  const mediaMatch = window.matchMedia?.('(display-mode: standalone)').matches === true;
  const iosStandalone =
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return mediaMatch || iosStandalone;
}

function isIosSafari(): boolean {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

export function PwaInstallPill() {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(() => isStandaloneMode());
  const [hint, setHint] = useState('');

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
      setHint('');
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (Platform.OS !== 'web' || installed) return null;

  const handlePress = async () => {
    hapticSelection();
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          hapticSuccess();
          setInstalled(true);
        }
        setDeferredPrompt(null);
        return;
      } catch {
        // Fallback to tip below
      }
    }
    setHint(
      isIosSafari()
        ? 'Tap the Share button in Safari, then choose "Add to Home Screen".'
        : 'Open your browser menu and tap "Install app" or "Add to Home Screen" (use a regular tab, not Incognito).'
    );
  };

  return (
    <View style={styles.wrap}>
      <SpringPressable
        onPress={() => void handlePress()}
        accessibilityRole="button"
        accessibilityLabel="Install HerWay App"
        style={styles.pill}
      >
        <Download size={14} color={theme.color.champagne} strokeWidth={2} />
        <Text style={styles.pillText}>
          {deferredPrompt ? 'Install HerWay App' : 'Download App (Home Screen)'}
        </Text>
      </SpringPressable>
      {hint ? (
        <View style={styles.hintRow}>
          <Smartphone size={12} color={theme.color.textSecondary} />
          <Text style={styles.hintText}>{hint}</Text>
        </View>
      ) : null}
    </View>
  );
}

function createStyles(theme: AppTheme) {
  return StyleSheet.create({
    wrap: {
      alignItems: 'center',
      gap: 6
    },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      height: 36,
      paddingHorizontal: 14,
      borderRadius: 999,
      backgroundColor: theme.color.surfaceRaised,
      borderWidth: 1,
      borderColor: theme.color.border
    },
    pillText: {
      color: theme.color.ink,
      fontSize: 12,
      fontFamily: theme.font.semibold
    },
    hintRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 10
    },
    hintText: {
      color: theme.color.textSecondary,
      fontSize: 11,
      lineHeight: 16,
      fontFamily: theme.font.regular,
      textAlign: 'center'
    }
  });
}
