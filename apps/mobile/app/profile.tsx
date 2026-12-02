import { useState } from 'react';
import { SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  ArrowRight,
  Building2,
  CarFront,
  Check,
  Home,
  MapPin,
  Share2,
  ShieldCheck,
  Siren,
  UserRound
} from 'lucide-react-native';
import { clearFirebaseIdToken } from '../src/auth/session';
import { ScreenHeader } from '../src/components/ScreenHeader';
import { SpringPressable } from '../src/components/SpringPressable';
import { StickyBottomNavigation } from '../src/components/StickyBottomNavigation';
import { useAuth } from '../src/firebase/useAuth';
import { useIdentity } from '../src/firebase/useIdentity';
import { theme } from '../src/theme';

type ProfileTab = 'profile' | 'groups' | 'payment';

const SUB_TABS: readonly { id: ProfileTab; label: string }[] = [
  { id: 'profile', label: 'Profile' },
  { id: 'groups', label: 'Circles' },
  { id: 'payment', label: 'Payment' }
];

export default function ProfileScreen() {
  const router = useRouter();
  const { user, signOutUser } = useAuth();
  const identity = useIdentity();
  const [activeTab, setActiveTab] = useState<ProfileTab>('profile');
  const [quietRide, setQuietRide] = useState(true);
  const [signingOut, setSigningOut] = useState(false);

  const displayName = identity.ready ? identity.displayName : 'HerWay Member';
  const avatarLetter = displayName.trim().charAt(0).toUpperCase() || 'H';
  const memberCode = identity.uid ? identity.uid.slice(0, 6).toUpperCase() : 'HYD-01';
  const contactLine = user?.phoneNumber || user?.email || 'Verified HerWay Account';

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOutUser();
      await clearFirebaseIdToken();
      router.replace('/auth');
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader badge="ACCOUNT" tone="teal" />

        {/* 1. Sanctuary Member Hero Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroTopRow}>
            <View style={styles.tierBadge}>
              <ShieldCheck size={12} color={theme.color.primary} />
              <Text style={styles.tierBadgeText}>WOMEN-ONLY VERIFIED</Text>
            </View>
            <Text style={styles.memberId}>ID • #{memberCode}</Text>
          </View>

          <View style={styles.identityRow}>
            <View style={styles.avatarRing}>
              <View style={styles.avatarInner}>
                <Text style={styles.avatarText}>{avatarLetter}</Text>
              </View>
              <View style={styles.verifiedDot}>
                <Check size={10} color={theme.color.textOnAccent} strokeWidth={3} />
              </View>
            </View>

            <View style={styles.identityCopy}>
              <Text numberOfLines={1} style={styles.memberName}>
                {displayName}
              </Text>
              <Text numberOfLines={1} style={styles.memberContact}>
                {contactLine}
              </Text>
              <View style={styles.corridorRow}>
                <MapPin size={11} color={theme.color.primary} />
                <Text style={styles.corridorText}>Hyderabad Commute Corridor</Text>
              </View>
            </View>
          </View>

          <View style={styles.statsRow}>
            <View style={styles.statBox}>
              <Text style={styles.statValue}>100%</Text>
              <Text style={styles.statLabel}>Women Fleet</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={styles.statValue}>0%</Text>
              <Text style={styles.statLabel}>Commission</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={[styles.statValue, { color: theme.color.verified }]}>PIN</Text>
              <Text style={styles.statLabel}>Start Guard</Text>
            </View>
          </View>
        </View>

        {/* 2. Segmented Sub-Tabs: Profile | History | Groups | Payment */}
        <View style={styles.subTabBar} accessibilityRole="tablist">
          {SUB_TABS.map((tab) => {
            const active = tab.id === activeTab;
            return (
              <SpringPressable
                key={tab.id}
                onPress={() => setActiveTab(tab.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                style={[styles.subTabBtn, active && styles.subTabBtnActive]}
              >
                <Text style={[styles.subTabText, active && styles.subTabTextActive]}>
                  {tab.label}
                </Text>
              </SpringPressable>
            );
          })}
        </View>

        {/* 3. Sub-Tab Panels */}
        {activeTab === 'profile' ? (
          <View style={styles.panelStack}>
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Ride Preferences</Text>

              <View style={styles.prefRow}>
                <View style={styles.prefCopy}>
                  <Text style={styles.prefTitle}>Verified Women Captains Only</Text>
                  <Text style={styles.prefSub}>Enforced on every solo ride and pool</Text>
                </View>
                <View style={styles.enforcedPill}>
                  <Text style={styles.enforcedText}>Enforced</Text>
                </View>
              </View>

              <SpringPressable
                onPress={() => setQuietRide((v) => !v)}
                accessibilityRole="button"
                style={styles.prefRow}
              >
                <View style={styles.prefCopy}>
                  <Text style={styles.prefTitle}>Quiet Commute Preference</Text>
                  <Text style={styles.prefSub}>Minimal conversation unless needed</Text>
                </View>
                <View style={[styles.togglePill, quietRide && styles.togglePillActive]}>
                  <Text style={[styles.toggleText, quietRide && styles.toggleTextActive]}>
                    {quietRide ? 'Active' : 'Off'}
                  </Text>
                </View>
              </SpringPressable>
            </View>

            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Saved Places</Text>
              <SpringPressable
                onPress={() => router.push({ pathname: '/destination', params: { dropoff: 'HITEC City' } })}
                accessibilityRole="button"
                style={styles.linkRow}
              >
                <View style={styles.linkLeft}>
                  <Home size={16} color={theme.color.primary} />
                  <View>
                    <Text style={styles.linkTitle}>Mindspace / HITEC City</Text>
                    <Text style={styles.linkSub}>Quick work corridor</Text>
                  </View>
                </View>
                <ArrowRight size={15} color={theme.color.muted} />
              </SpringPressable>

              <SpringPressable
                onPress={() => router.push({ pathname: '/destination', params: { dropoff: 'Gachibowli' } })}
                accessibilityRole="button"
                style={styles.linkRow}
              >
                <View style={styles.linkLeft}>
                  <Building2 size={16} color={theme.color.blush} />
                  <View>
                    <Text style={styles.linkTitle}>Gachibowli / Financial District</Text>
                    <Text style={styles.linkSub}>IT park corridor</Text>
                  </View>
                </View>
                <ArrowRight size={15} color={theme.color.muted} />
              </SpringPressable>
            </View>

            <SpringPressable
              onPress={() => router.push('/captain')}
              accessibilityRole="button"
              style={({ pressed }) => [styles.captainCard, pressed && styles.pressed]}
            >
              <View style={styles.linkLeft}>
                <View style={styles.captainIcon}>
                  <CarFront size={18} color={theme.color.textOnAccent} />
                </View>
                <View>
                  <Text style={styles.captainTitle}>Switch to Captain Mode</Text>
                  <Text style={styles.captainSub}>Accept rides, verify 4-digit PIN, keep 100% fare</Text>
                </View>
              </View>
              <ArrowRight size={17} color={theme.color.textOnAccent} />
            </SpringPressable>

            <View style={styles.footerActions}>
              <SpringPressable
                onPress={() => router.push('/safety')}
                accessibilityRole="button"
                style={styles.footerBtn}
              >
                <Siren size={15} color={theme.color.sos} />
                <Text style={styles.footerBtnText}>Safety & SOS</Text>
              </SpringPressable>

              <SpringPressable
                onPress={() => void handleSignOut()}
                disabled={signingOut}
                accessibilityRole="button"
                style={styles.signOutBtn}
              >
                <UserRound size={15} color={theme.color.sos} />
                <Text style={styles.signOutText}>
                  {signingOut ? 'Signing out...' : 'Sign Out'}
                </Text>
              </SpringPressable>
            </View>
          </View>
        ) : null}

                {activeTab === 'groups' ? (
          <View style={styles.panelStack}>
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Commute Pools & Circles</Text>

              <SpringPressable
                onPress={() => router.push('/ride-share')}
                accessibilityRole="button"
                style={styles.linkRow}
              >
                <View style={styles.linkLeft}>
                  <Share2 size={16} color={theme.color.primary} />
                  <View>
                    <Text style={styles.linkTitle}>Daily Commute Pools</Text>
                    <Text style={styles.linkSub}>Split carpool & scooty shifts on your corridor</Text>
                  </View>
                </View>
                <ArrowRight size={15} color={theme.color.muted} />
              </SpringPressable>

              <SpringPressable
                onPress={() => router.push({ pathname: '/ride-share', params: { tab: 'circles' } })}
                accessibilityRole="button"
                style={styles.linkRow}
              >
                <View style={styles.linkLeft}>
                  <Building2 size={16} color={theme.color.blush} />
                  <View>
                    <Text style={styles.linkTitle}>Work Circle</Text>
                    <Text style={styles.linkSub}>Verified company & campus commute groups</Text>
                  </View>
                </View>
                <ArrowRight size={15} color={theme.color.muted} />
              </SpringPressable>
            </View>
          </View>
        ) : null}

        {activeTab === 'payment' ? (
          <View style={styles.panelStack}>
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Direct Payment (0% Commission)</Text>

              <View style={styles.payRow}>
                <View style={styles.payBadge}>
                  <Text style={styles.payBadgeText}>UPI</Text>
                </View>
                <View style={styles.prefCopy}>
                  <Text style={styles.prefTitle}>Direct UPI to Captain</Text>
                  <Text style={styles.prefSub}>GPay, PhonePe, Paytm • 100% fare goes to Captain</Text>
                </View>
                <Check size={16} color={theme.color.verified} />
              </View>

              <View style={styles.payRow}>
                <View style={styles.payBadge}>
                  <Text style={styles.payBadgeText}>₹</Text>
                </View>
                <View style={styles.prefCopy}>
                  <Text style={styles.prefTitle}>Cash on Arrival</Text>
                  <Text style={styles.prefSub}>Pay exact OSRM fare shown on your trip receipt</Text>
                </View>
              </View>
            </View>
          </View>
        ) : null}
      </ScrollView>

      <StickyBottomNavigation />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.surface },
  scroll: { width: '100%' },
  content: {
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: 14,
    paddingBottom: 108,
    gap: 14
  },
  heroCard: {
    borderRadius: theme.radius.xxl,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.borderAccent,
    padding: 16,
    gap: 14
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  tierBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.primarySoft
  },
  tierBadgeText: {
    color: theme.color.primary,
    fontSize: 10,
    fontFamily: theme.font.bold,
    letterSpacing: 0.6
  },
  memberId: {
    color: theme.color.muted,
    fontSize: 11,
    fontFamily: theme.font.semibold
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14
  },
  avatarRing: {
    width: 60,
    height: 60,
    borderRadius: 30,
    padding: 2,
    backgroundColor: theme.color.primary,
    alignItems: 'center',
    justifyContent: 'center'
  },
  avatarInner: {
    width: '100%',
    height: '100%',
    borderRadius: 28,
    backgroundColor: theme.color.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center'
  },
  avatarText: {
    color: theme.color.blush,
    fontSize: 22,
    fontFamily: theme.font.serif,
    fontWeight: '700'
  },
  verifiedDot: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: theme.color.verified,
    borderWidth: 2,
    borderColor: theme.color.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center'
  },
  identityCopy: { flex: 1 },
  memberName: {
    color: theme.color.white,
    fontSize: 20,
    fontFamily: theme.font.serif,
    fontWeight: '600'
  },
  memberContact: {
    color: theme.color.blushMuted,
    fontSize: 12,
    fontFamily: theme.font.regular,
    marginTop: 2
  },
  corridorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4
  },
  corridorText: {
    color: theme.color.muted,
    fontSize: 11,
    fontFamily: theme.font.semibold
  },
  statsRow: {
    flexDirection: 'row',
    gap: 8
  },
  statBox: {
    flex: 1,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.surfaceElevated,
    paddingVertical: 10,
    alignItems: 'center'
  },
  statValue: {
    color: theme.color.white,
    fontSize: 15,
    fontFamily: theme.font.bold
  },
  statLabel: {
    color: theme.color.muted,
    fontSize: 10,
    fontFamily: theme.font.semibold,
    marginTop: 2
  },
  subTabBar: {
    flexDirection: 'row',
    backgroundColor: theme.color.surfaceRaised,
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    borderColor: theme.color.border,
    padding: 4,
    gap: 4
  },
  subTabBtn: {
    flex: 1,
    minHeight: 38,
    borderRadius: theme.radius.pill,
    alignItems: 'center',
    justifyContent: 'center'
  },
  subTabBtnActive: {
    backgroundColor: theme.color.primary
  },
  subTabText: {
    color: theme.color.muted,
    fontSize: 12,
    fontFamily: theme.font.semibold
  },
  subTabTextActive: {
    color: theme.color.textOnAccent,
    fontFamily: theme.font.bold
  },
  panelStack: { gap: 12 },
  sectionCard: {
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    padding: 14,
    gap: 10
  },
  sectionTitle: {
    color: theme.color.white,
    fontSize: 14,
    fontFamily: theme.font.bold
  },
  prefRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: theme.color.surfaceElevated,
    borderRadius: theme.radius.lg,
    padding: 12
  },
  prefCopy: { flex: 1 },
  prefTitle: {
    color: theme.color.white,
    fontSize: 13,
    fontFamily: theme.font.bold
  },
  prefSub: {
    color: theme.color.muted,
    fontSize: 11,
    fontFamily: theme.font.regular,
    marginTop: 2
  },
  enforcedPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.verifiedSoft
  },
  enforcedText: {
    color: theme.color.verified,
    fontSize: 11,
    fontFamily: theme.font.bold
  },
  togglePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surface,
    borderWidth: 1,
    borderColor: theme.color.border
  },
  togglePillActive: {
    backgroundColor: theme.color.primarySoft,
    borderColor: theme.color.primary
  },
  toggleText: {
    color: theme.color.muted,
    fontSize: 11,
    fontFamily: theme.font.bold
  },
  toggleTextActive: {
    color: theme.color.primary
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: theme.color.surfaceElevated,
    borderRadius: theme.radius.lg,
    padding: 12
  },
  linkLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    flex: 1
  },
  linkTitle: {
    color: theme.color.white,
    fontSize: 13,
    fontFamily: theme.font.bold
  },
  linkSub: {
    color: theme.color.muted,
    fontSize: 11,
    fontFamily: theme.font.regular,
    marginTop: 1
  },
  captainCard: {
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.primary,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10
  },
  captainIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(11, 13, 18, 0.14)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  captainTitle: {
    color: theme.color.textOnAccent,
    fontSize: 14,
    fontFamily: theme.font.bold
  },
  captainSub: {
    color: 'rgba(11, 13, 18, 0.78)',
    fontSize: 11,
    fontFamily: theme.font.semibold,
    marginTop: 1
  },
  payRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: theme.color.surfaceElevated,
    borderRadius: theme.radius.lg,
    padding: 12
  },
  payBadge: {
    width: 40,
    height: 28,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.color.surface,
    borderWidth: 1,
    borderColor: theme.color.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  payBadgeText: {
    color: theme.color.blush,
    fontSize: 11,
    fontFamily: theme.font.bold
  },
  footerActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2
  },
  footerBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7
  },
  footerBtnText: {
    color: theme.color.white,
    fontSize: 12,
    fontFamily: theme.font.bold
  },
  signOutBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.sosSoft,
    borderWidth: 1,
    borderColor: theme.color.sosBorder,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7
  },
  signOutText: {
    color: theme.color.sosSubtext,
    fontSize: 12,
    fontFamily: theme.font.bold
  },
  pressed: { opacity: 0.86 }
});
