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
import { useAuth } from '../src/firebase/useAuth';
import { theme } from '../src/theme';

void SplashScreen.preventAutoHideAsync();

const IS_WEB = Platform.OS === 'web';

export default function RootLayout() {
  const router = useRouter();
  const pathname = usePathname();
  const { user, loading, configured } = useAuth();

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
      router.replace('/');
    }
  }, [fontsLoaded, fontError, loading, configured, user, pathname, router]);

  if (!fontsLoaded && !fontError) return null;

  const waitingForAuth = configured && loading;
  const redirectingToAuth = configured && !loading && !user && pathname !== '/auth';

  return (
    <View style={IS_WEB ? styles.webBackdrop : styles.nativeRoot}>
      <View style={IS_WEB ? styles.webShell : styles.nativeRoot}>
        <StatusBar style="dark" backgroundColor={theme.color.surface} />
        {waitingForAuth || redirectingToAuth ? (
          <View style={styles.authLoader}>
            <ActivityIndicator size="small" color={theme.color.primary} />
          </View>
        ) : (
          <Stack
            screenOptions={{
              headerShown: false,
              animation: 'slide_from_right',
              gestureEnabled: true,
              contentStyle: styles.stackContent
            }}
          >
            <Stack.Screen
              name="safety"
              options={{
                presentation: 'modal',
                gestureEnabled: true
              }}
            />
          </Stack>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  nativeRoot: {
    flex: 1,
    backgroundColor: theme.color.surface
  },
  webBackdrop: {
    flex: 1,
    width: '100%',
    backgroundColor: theme.color.webBackdrop,
    alignItems: 'center'
  },
  webShell: {
    flex: 1,
    width: '100%',
    maxWidth: theme.layout.webMaxWidth,
    alignSelf: 'center',
    backgroundColor: theme.color.surface,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: theme.color.border,
    overflow: 'hidden'
  },
  stackContent: {
    backgroundColor: theme.color.surface
  },
  authLoader: {
    flex: 1,
    backgroundColor: theme.color.surface,
    alignItems: 'center',
    justifyContent: 'center'
  }
});
