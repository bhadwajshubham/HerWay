import { Tabs } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';
import { useTheme } from '../../src/context/ThemeContext';
import { StickyBottomNavigation } from '../../src/components/StickyBottomNavigation';

export default function TabsLayout() {
  const { theme } = useTheme();
  const reduced = useReducedMotion();

  return (
    <Tabs
      tabBar={() => <StickyBottomNavigation />}
      screenOptions={{
        headerShown: false,
        animation: reduced ? 'none' : 'fade',
        sceneStyle: { backgroundColor: theme.color.surface }
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Ride' }} />
      <Tabs.Screen name="ride-share" options={{ title: 'Pool' }} />
      <Tabs.Screen name="activity" options={{ title: 'Activity' }} />
    </Tabs>
  );
}
