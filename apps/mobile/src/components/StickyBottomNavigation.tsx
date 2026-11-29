import { usePathname, useRouter } from 'expo-router';
import { Home, MapPin, MessagesSquare, Siren, UserRound } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';
import { theme } from '../theme';
import { SpringPressable } from './SpringPressable';

const navigationItems = [
  { label: 'Home', route: '/', Icon: Home },
  { label: 'Trip', route: '/trip-live', Icon: MapPin },
  { label: 'Circle', route: '/community', Icon: MessagesSquare },
  { label: 'Safety', route: '/safety', Icon: Siren },
  { label: 'Profile', route: '/profile', Icon: UserRound }
] as const;

export function StickyBottomNavigation() {
  const router = useRouter();
  const pathname = usePathname();

  return (
    <View
      pointerEvents="box-none"
      style={styles.bar}
      accessibilityRole="toolbar"
      accessibilityLabel="Primary navigation"
    >
      {navigationItems.map((item) => {
        const active = pathname === item.route;
        const Icon = item.Icon;
        return (
          <SpringPressable
            key={item.label}
            onPress={() => {
              if (active) return;
              if (item.route === '/') router.replace('/');
              else router.push(item.route);
            }}
            accessibilityRole="button"
            accessibilityLabel={item.label}
            accessibilityState={{ selected: active }}
            style={[styles.item, active && styles.itemActive]}
          >
            <Icon size={20} color={active ? theme.color.teal : theme.color.muted} />
            <Text style={[styles.label, active && styles.labelActive]}>{item.label}</Text>
          </SpringPressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 16,
    right: 16,
    maxWidth: 720,
    alignSelf: 'center',
    bottom: 14,
    height: 74,
    borderRadius: theme.radius.xxl,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 8,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.35,
    shadowRadius: 18,
    elevation: 12
  },
  item: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 64,
    height: 56,
    borderRadius: theme.radius.lg,
    backgroundColor: 'transparent'
  },
  itemActive: {
    backgroundColor: theme.color.tealSoft,
    borderWidth: 1,
    borderColor: 'rgba(45, 212, 191, 0.3)'
  },
  label: {
    color: theme.color.muted,
    fontSize: 11,
    fontFamily: theme.font.semibold,
    marginTop: 4
  },
  labelActive: {
    color: theme.color.teal,
    fontFamily: theme.font.bold
  }
});