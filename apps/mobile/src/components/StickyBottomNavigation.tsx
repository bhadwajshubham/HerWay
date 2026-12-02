import { usePathname, useRouter } from 'expo-router';
import { CarFront, Clock3, Share2, ShieldCheck } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';
import { theme } from '../theme';
import { SpringPressable } from './SpringPressable';

const navigationItems = [
  {
    label: 'Ride',
    route: '/' as const,
    matches: ['/'],
    Icon: CarFront
  },
  {
    label: 'Pools',
    route: '/ride-share' as const,
    matches: ['/ride-share', '/work-circle'],
    Icon: Share2
  },
  {
    label: 'Activity',
    route: '/activity' as const,
    matches: ['/activity'],
    Icon: Clock3
  },
  {
    label: 'Safety',
    route: '/safety' as const,
    matches: ['/safety'],
    Icon: ShieldCheck
  }
] as const;

export function StickyBottomNavigation() {
  const router = useRouter();
  const pathname = usePathname();

  return (
    <View
      pointerEvents="box-none"
      style={styles.wrapper}
      accessibilityRole="toolbar"
      accessibilityLabel="Primary navigation"
    >
      <View style={styles.pill}>
        {navigationItems.map((item) => {
          const active = (item.matches as readonly string[]).includes(pathname);
          const Icon = item.Icon;
          return (
            <SpringPressable
              key={item.label}
              onPress={() => {
                if (active && pathname === item.route) return;
                if (item.route === '/') router.replace('/');
                else router.push(item.route);
              }}
              accessibilityRole="button"
              accessibilityLabel={item.label}
              accessibilityState={{ selected: active }}
              style={styles.item}
            >
              <Icon
                size={20}
                strokeWidth={active ? 2.3 : 1.8}
                color={active ? theme.color.primary : theme.color.muted}
              />
              <Text style={[styles.label, active && styles.labelActive]}>{item.label}</Text>
            </SpringPressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 14,
    alignItems: 'center'
  },
  pill: {
    width: '100%',
    maxWidth: 402,
    height: 62,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 8,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.12,
    shadowRadius: 18,
    elevation: 8
  },
  item: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    height: 52,
    position: 'relative'
  },
  label: {
    color: theme.color.muted,
    fontSize: 12,
    lineHeight: 16,
    fontFamily: theme.font.semibold,
    letterSpacing: 0.1,
    marginTop: 4
  },
  labelActive: {
    color: theme.color.primary,
    fontFamily: theme.font.bold
  }
});
