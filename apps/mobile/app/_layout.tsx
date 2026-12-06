import {
  Inter_400Regular,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts
} from '@expo-google-fonts/inter';
import * as SplashScreen from 'expo-splash-screen';
import { Stack, usePathname, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useReducedMotion } from 'react-native-reanimated';
import { useAuth } from '../src/firebase/useAuth';
import { getStoredUserRole } from '../src/auth/userRole';
import { ThemeProvider, useTheme } from '../src/context/ThemeContext';
import { SafetySheetProvider } from '../src/context/SafetySheetContext';
import { ConciergeSheetProvider } from '../src/context/ConciergeSheetContext';

void SplashScreen.preventAutoHideAsync();

const IS_WEB = Platform.OS === 'web';

function AppShell() {
  const router = useRouter();
  const pathname = usePathname();
  const reduced = useReducedMotion();
  const { user, loading, configured } = useAuth();
  const { theme, resolvedMode } = useTheme();

  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_600SemiBold,
    Inter_700Bold
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      void SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  useEffect(() => {
    if (!fontsLoaded && !fontError) return;
    if (loading || !configured) return;

    const onAuthRoute = pathname === '/auth';
    if (!user && !onAuthRoute) {
      router.replace('/auth');
    } else if (user && onAuthRoute) {
      router.replace(getStoredUserRole(user.uid) === 'captain' ? '/captain' : '/');
    }
  }, [fontsLoaded, fontError, loading, configured, user, pathname, router]);

  if (!fontsLoaded && !fontError) return null;

  const waitingForAuth = configured && loading;
  const redirectingToAuth = configured && !loading && !user && pathname !== '/auth';

  return (
    <View
      style={[
        IS_WEB ? styles.webBackdrop : styles.nativeRoot,
        { backgroundColor: IS_WEB ? theme.color.webBackdrop : theme.color.surface }
      ]}
    >
      <View
        style={[
          IS_WEB ? styles.webShell : styles.nativeRoot,
          {
            backgroundColor: theme.color.surface,
            borderColor: theme.color.borderSubtle
          }
        ]}
      >
        <StatusBar
          style={resolvedMode === 'dark' ? 'light' : 'dark'}
          backgroundColor={theme.color.surface}
        />
        {waitingForAuth || redirectingToAuth ? (
          <View style={[styles.authLoader, { backgroundColor: theme.color.surface }]}>
            <ActivityIndicator size="small" color={theme.color.primary} />
          </View>
        ) : (
          <Stack
            screenOptions={{
              headerShown: false,
              animation: reduced ? 'fade' : 'default',
              animationMatchesGesture: true,
              gestureEnabled: true,
              contentStyle: { backgroundColor: theme.color.surface }
            }}
          >
            <Stack.Screen
              name="(tabs)"
              options={{
                animation: 'none'
              }}
            />
            <Stack.Screen
              name="safety"
              options={{
                presentation: 'formSheet',
                sheetAllowedDetents: 'fitToContents',
                sheetGrabberVisible: true,
                gestureEnabled: true
              }}
            />
          </Stack>
        )}
      </View>
    </View>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={styles.nativeRoot}>
      <ThemeProvider>
        <SafetySheetProvider>
          <ConciergeSheetProvider>
            <AppShell />
          </ConciergeSheetProvider>
        </SafetySheetProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  nativeRoot: {
    flex: 1
  },
  webBackdrop: {
    flex: 1,
    width: '100%',
    alignItems: 'center'
  },
  webShell: {
    flex: 1,
    width: '100%',
    maxWidth: 430,
    alignSelf: 'center',
    borderLeftWidth: 1,
    borderRightWidth: 1,
    overflow: 'hidden'
  },
  authLoader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center'
  }
});
