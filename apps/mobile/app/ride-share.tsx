import { useCallback, useEffect, useMemo, useState } from 'react';
import { SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowRight,
  Bike,
  Building2,
  CarFront,
  CheckCircle2,
  Clock3,
  Lock,
  MapPin,
  Minus,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  UserRound,
  Users,
  Wallet
} from 'lucide-react-native';
import { PoolCreateSchema, type Pool } from '@herway/shared';
import { readFirebaseIdToken } from '../src/auth/session';
import { getApiUrl } from '../src/config/apiUrl';
import { theme } from '../src/theme';
import { SpringPressable } from '../src/components/SpringPressable';
import { StickyBottomNavigation } from '../src/components/StickyBottomNavigation';
import { FadeIn } from '../src/components/motion';
import { createPool, joinPool, setPoolDailyStatus, subscribeOpenPoolsWithDailyStatus } from '../src/firebase/pools';
import { useIdentity } from '../src/firebase/useIdentity';
import {
  COMMUTE_DAYS,
  computeMonthlySplitInr,
  encodeCommutePoolNote,
  parseCommutePoolMeta,
  type CommuteDay,
  type PoolVehicleMode,
  type TodayCommuteStatus
} from '../src/domain/commutePool';

const HITEC = { lat: 17.4435, lng: 78.3772 };
const DESTINATION = { lat: 17.2403, lng: 78.4294 };

const SHIFT_WINDOWS = [
  { id: '5:30–6:00 PM', time: '5:45 PM', range: '5:30 — 6:00 PM' },
  { id: '6:15–6:45 PM', time: '6:15 PM', range: '6:00 — 6:30 PM' },
  { id: '7:30–8:00 PM', time: '7:45 PM', range: '7:30 — 8:00 PM' }
] as const;

const CORRIDOR_FILTERS = ['All', 'Mindspace', 'HITEC City', 'Gachibowli', 'Madhapur'] as const;

const TODAY_STATUS_OPTIONS: readonly { id: TodayCommuteStatus; label: string }[] = [
  { id: 'riding', label: 'Riding' },
  { id: 'wfh', label: 'WFH today' },
  { id: 'delayed', label: '+15m delayed' }
];

type SegmentTab = 'find' | 'host' | 'circles';

interface CircleItem {
  circleId: string;
  name?: string;
  status?: string;
  membershipStatus?: string;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'HW';
  const first = parts[0]?.charAt(0) ?? 'H';
  const second = parts.length > 1 ? (parts[parts.length - 1]?.charAt(0) ?? '') : '';
  return (first + second).toUpperCase();
}

function formatShortName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Verified Commuter';
  if (parts.length === 1) return parts[0] ?? 'Verified Commuter';
  const lastInitial = parts[parts.length - 1]?.charAt(0).toUpperCase() ?? '';
  return `${parts[0]} ${lastInitial}.`;
}

function isPoolMember(members: readonly unknown[], uid: string): boolean {
  if (!uid) return false;
  return members.some((entry) => {
    if (typeof entry === 'string') return entry === uid;
    if (typeof entry === 'object' && entry !== null && 'uid' in entry) {
      return (entry as { uid?: unknown }).uid === uid;
    }
    return false;
  });
}

function parseCircleList(payload: unknown): CircleItem[] | null {
  const rawList = Array.isArray(payload)
    ? payload
    : typeof payload === 'object' &&
        payload !== null &&
        'circles' in payload &&
        Array.isArray((payload as { circles?: unknown }).circles)
      ? (payload as { circles: unknown[] }).circles
      : null;

  if (!rawList) return null;
  const out: CircleItem[] = [];
  for (const item of rawList) {
    if (typeof item !== 'object' || item === null) continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.circleId !== 'string' || !rec.circleId) continue;
    out.push({
      circleId: rec.circleId,
      name: typeof rec.name === 'string' ? rec.name : undefined,
      status: typeof rec.status === 'string' ? rec.status : undefined,
      membershipStatus:
        typeof rec.membershipStatus === 'string' ? rec.membershipStatus : undefined
    });
  }
  return out;
}

function createIdempotencyKey(): string {
  return `circle-member-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export default function RideShareScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const identity = useIdentity();

  const [activeTab, setActiveTab] = useState<SegmentTab>(() => {
    if (params.tab === 'circles' || params.tab === 'host') return params.tab;
    return 'find';
  });

  // Find / Browse state (live Firestore ridePools)
  const [pools, setPools] = useState<Pool[]>([]);
  const [loadingPools, setLoadingPools] = useState(true);
  const [filterMode, setFilterMode] = useState<'all' | PoolVehicleMode>('all');
  const [corridorQuery, setCorridorQuery] = useState('');
  const [showCorridorSearch, setShowCorridorSearch] = useState(false);
  const [todayByPool, setTodayByPool] = useState<Record<string, TodayCommuteStatus>>({});
  const [poolStatus, setPoolStatus] = useState('');
  const [poolStatusOk, setPoolStatusOk] = useState(false);
  const [joiningPoolId, setJoiningPoolId] = useState<string | null>(null);

  // Host a Pool state (wired to createPool)
  const [vehicleMode, setVehicleMode] = useState<PoolVehicleMode>('carpool');
  const [origin, setOrigin] = useState('Ayyappa Society, Madhapur');
  const [originLandmark, setOriginLandmark] = useState('Gate 3, Near Meridian Bakery');
  const [destination, setDestination] = useState('Mindspace IT Park');
  const [editingRoute, setEditingRoute] = useState(false);
  const [shiftIndex, setShiftIndex] = useState(1);
  const [activeDays, setActiveDays] = useState<CommuteDay[]>(['Mon', 'Wed', 'Fri']);
  const [includeInbound, setIncludeInbound] = useState(true);
  const [openSeats, setOpenSeats] = useState(2);
  const [fareAmount, setFareAmount] = useState(60);
  const [busyHost, setBusyHost] = useState(false);

  // Circles state (wired to /api/v1/circles)
  const [circles, setCircles] = useState<CircleItem[]>([]);
  const [availableCircles, setAvailableCircles] = useState<CircleItem[]>([]);
  const [loadingCircles, setLoadingCircles] = useState(false);
  const [circlesLoaded, setCirclesLoaded] = useState(false);
  const [circlesError, setCirclesError] = useState('');
  const [discoverError, setDiscoverError] = useState('');
  const [requestingCircleId, setRequestingCircleId] = useState<string | null>(null);
  const [membershipKeys, setMembershipKeys] = useState<Record<string, string>>({});

  useEffect(() => {
    if (params.tab === 'circles' || params.tab === 'host' || params.tab === 'find') {
      setActiveTab(params.tab);
    } else if (params.tab === 'pools') {
      setActiveTab('find');
    }
  }, [params.tab]);

  useEffect(() => {
    setLoadingPools(true);
    return subscribeOpenPoolsWithDailyStatus(
      (next, dailyMap) => {
        setPools(next);
        if (identity.uid) {
          const mine: Record<string, TodayCommuteStatus> = {};
          for (const [poolId, byUser] of Object.entries(dailyMap)) {
            const val = byUser[identity.uid];
            if (val) mine[poolId] = val;
          }
          setTodayByPool((prev) => ({ ...prev, ...mine }));
        }
        setLoadingPools(false);
      },
      (error) => {
        setPoolStatusOk(false);
        setPoolStatus(error.message);
        setLoadingPools(false);
      }
    );
  }, [identity.uid]);

  const loadCircles = useCallback(async () => {
    setLoadingCircles(true);
    setCirclesError('');
    try {
      const token = await readFirebaseIdToken();
      if (!token) {
        setCirclesError('Sign in to view your verified organization Circles.');
        return;
      }
      const response = await fetch(`${getApiUrl()}/api/v1/circles`, {
        headers: { authorization: `Bearer ${token}` }
      });
      if (!response.ok) throw new Error('Circle list could not be loaded.');
      const parsed = parseCircleList(await response.json());
      if (parsed === null) throw new Error('Invalid Circle response.');
      setCircles(parsed);

      const availRes = await fetch(`${getApiUrl()}/api/v1/circles/available`, {
        headers: { authorization: `Bearer ${token}` }
      });
      const availBody: unknown = await availRes.json().catch(() => null);
      if (availRes.status === 403) {
        setAvailableCircles([]);
        setDiscoverError('Verify your company email to discover an approved Circle.');
      } else if (!availRes.ok) {
        setDiscoverError('Approved Circles could not be loaded right now.');
      } else {
        const parsedAvail = parseCircleList(availBody);
        if (!parsedAvail) {
          setDiscoverError('Could not read approved Circles.');
        } else {
          setAvailableCircles(parsedAvail);
          setDiscoverError('');
        }
      }
    } catch {
      setCirclesError('Could not load Circles. Check your connection and retry.');
    } finally {
      setLoadingCircles(false);
      setCirclesLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'circles' && !circlesLoaded) {
      void loadCircles();
    }
  }, [activeTab, circlesLoaded, loadCircles]);

  const requestMembership = async (circleId: string) => {
    setRequestingCircleId(circleId);
    setDiscoverError('');
    const key = membershipKeys[circleId] ?? createIdempotencyKey();
    setMembershipKeys((prev) => ({ ...prev, [circleId]: key }));
    try {
      const token = await readFirebaseIdToken();
      if (!token) {
        setDiscoverError('Sign in to request Circle membership.');
        return;
      }
      const response = await fetch(
        `${getApiUrl()}/api/v1/circles/${encodeURIComponent(circleId)}/membership-requests`,
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${token}`,
            'content-type': 'application/json',
            'idempotency-key': key
          },
          body: JSON.stringify({})
        }
      );
      if (!response.ok) {
        setDiscoverError(
          response.status === 409
            ? 'A membership request already exists or your access is already approved.'
            : 'Membership request could not be completed. Retry when connected.'
        );
        return;
      }
      setMembershipKeys((prev) => {
        const next = { ...prev };
        delete next[circleId];
        return next;
      });
      await loadCircles();
    } catch {
      setDiscoverError('Network error. Request was not confirmed; retry when connected.');
    } finally {
      setRequestingCircleId(null);
    }
  };

  const handleSelectVehicleMode = (mode: PoolVehicleMode) => {
    setVehicleMode(mode);
    if (mode === 'scooty_pool') {
      setOpenSeats(1);
      setFareAmount(35);
    } else {
      setOpenSeats(2);
      setFareAmount(60);
    }
  };

  const toggleDay = (day: CommuteDay) => {
    setActiveDays((prev) => {
      if (prev.includes(day)) {
        return prev.length > 1 ? prev.filter((item) => item !== day) : prev;
      }
      return [...prev, day];
    });
  };

  const adjustSeats = (delta: number) => {
    if (vehicleMode === 'scooty_pool') return;
    setOpenSeats((prev) => Math.min(3, Math.max(1, prev + delta)));
  };

  const adjustFare = (delta: number) => {
    setFareAmount((prev) => Math.min(300, Math.max(15, prev + delta)));
  };

  const activeShift = SHIFT_WINDOWS[shiftIndex] ?? SHIFT_WINDOWS[1];
  const baseMonthly = computeMonthlySplitInr(fareAmount, activeDays.length);
  const monthlyOffset = baseMonthly * (includeInbound ? 2 : 1) * openSeats;

  const onHost = useCallback(async () => {
    if (busyHost || !identity.ready) {
      setPoolStatusOk(false);
      setPoolStatus('Sign in to publish your daily commute pool.');
      return;
    }

    const seatsTotal = vehicleMode === 'scooty_pool' ? 2 : openSeats + 1;
    const noteParts = [
      originLandmark.trim(),
      includeInbound ? 'Includes 9:00 AM morning inbound' : ''
    ].filter(Boolean);

    const encodedNote = encodeCommutePoolNote({
      vehicleMode,
      logoutWindow: activeShift.id,
      activeDays,
      fareShareInr: fareAmount,
      noteText: noteParts.join(' • ')
    });

    const parsed = PoolCreateSchema.safeParse({
      origin: origin.trim(),
      destination: destination.trim(),
      originPoint: HITEC,
      destinationPoint: DESTINATION,
      departureAt: Date.now() + 30 * 60 * 1000,
      seatsTotal,
      fareShareInr: fareAmount,
      note: encodedNote
    });

    if (!parsed.success) {
      setPoolStatusOk(false);
      setPoolStatus(parsed.error.issues[0]?.message ?? 'Check your corridor route details.');
      return;
    }

    setBusyHost(true);
    setPoolStatus('');
    try {
      await createPool({ uid: identity.uid, displayName: identity.displayName }, parsed.data);
      setEditingRoute(false);
      setPoolStatusOk(true);
      setPoolStatus('Commute pool published to Firestore.');
      setActiveTab('find');
    } catch (error) {
      setPoolStatusOk(false);
      setPoolStatus(error instanceof Error ? error.message : 'Could not publish the pool.');
    } finally {
      setBusyHost(false);
    }
  }, [
    activeDays,
    activeShift.id,
    busyHost,
    destination,
    fareAmount,
    identity,
    includeInbound,
    openSeats,
    origin,
    originLandmark,
    vehicleMode
  ]);

  const onJoin = useCallback(
    async (pool: Pool) => {
      if (!identity.ready) {
        setPoolStatusOk(false);
        setPoolStatus('Sign in to request a seat in a commute pool.');
        return;
      }
      setJoiningPoolId(pool.poolId);
      setPoolStatus('');
      try {
        await joinPool(pool.poolId, { uid: identity.uid, displayName: identity.displayName });
        setPoolStatusOk(true);
        setPoolStatus(`Seat confirmed with ${formatShortName(pool.hostName)}.`);
      } catch (error) {
        setPoolStatusOk(false);
        setPoolStatus(error instanceof Error ? error.message : 'Could not join the pool.');
      } finally {
        setJoiningPoolId(null);
      }
    },
    [identity]
  );

  const visiblePools = useMemo(() => {
    const q = corridorQuery.trim().toLowerCase();
    return pools.filter((pool) => {
      const meta = parseCommutePoolMeta(pool);
      if (filterMode !== 'all' && meta.vehicleMode !== filterMode) return false;
      if (!q) return true;
      const haystack = `${pool.origin} ${pool.destination} ${pool.hostName} ${meta.noteText}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [corridorQuery, filterMode, pools]);

  const avatarLetter = identity.ready
    ? identity.displayName.trim().charAt(0).toUpperCase() || 'H'
    : '';
  const hostDisplayName = identity.ready ? formatShortName(identity.displayName) : 'Verified Host';

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Top Sanctuary Presence Bar */}
        <View style={styles.topRow}>
          <View style={styles.topCopy}>
            <View style={styles.presenceRow}>
              <Text style={styles.presenceLabel}>SANCTUARY PRESENCE</Text>
              <View style={styles.presenceDot} />
            </View>
            <View style={styles.headerTitleRow}>
              <Text style={styles.screenTitle}>Pools</Text>
              <View style={styles.verifiedChip}>
                <ShieldCheck size={11} color={theme.color.safe} />
                <Text style={styles.verifiedChipText}>Verified</Text>
              </View>
            </View>
          </View>

          <SpringPressable
            onPress={() => router.push('/profile')}
            accessibilityRole="button"
            accessibilityLabel="Open profile"
            style={styles.avatarBtn}
          >
            {avatarLetter ? (
              <Text style={styles.avatarLetter}>{avatarLetter}</Text>
            ) : (
              <UserRound size={17} color={theme.color.blush} />
            )}
          </SpringPressable>
        </View>

        {/* Editorial Header (matches Find a Pool HTML) */}
        {activeTab === 'find' ? (
          <View style={styles.editorialHeader}>
            <View style={styles.editorialEyebrowRow}>
              <View style={styles.amberMiniDot} />
              <Text style={styles.editorialEyebrow}>EXCLUSIVE VERIFIED TRANSIT</Text>
            </View>
            <Text accessibilityRole="header" style={styles.editorialTitle}>
              Daily Commute Pool
            </Text>
            <Text style={styles.editorialSub}>
              Quiet, trusted women-only office corridors curated for mindful daily travel.
            </Text>
          </View>
        ) : null}

        {/* Mode Switcher Pill (Find a Pool | Host a Pool | Circles) */}
        <View style={styles.segmentBar} accessibilityRole="tablist">
          <SpringPressable
            onPress={() => setActiveTab('find')}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'find' }}
            style={[styles.segmentBtn, activeTab === 'find' && styles.segmentBtnActive]}
          >
            <Search
              size={14}
              color={activeTab === 'find' ? theme.color.textOnAccent : theme.color.muted}
            />
            <Text style={[styles.segmentText, activeTab === 'find' && styles.segmentTextActive]}>
              Find a Pool
            </Text>
          </SpringPressable>

          <SpringPressable
            onPress={() => setActiveTab('host')}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'host' }}
            style={[styles.segmentBtn, activeTab === 'host' && styles.segmentBtnActive]}
          >
            <CarFront
              size={14}
              color={activeTab === 'host' ? theme.color.textOnAccent : theme.color.muted}
            />
            <Text style={[styles.segmentText, activeTab === 'host' && styles.segmentTextActive]}>
              Host a Pool
            </Text>
          </SpringPressable>

          <SpringPressable
            onPress={() => setActiveTab('circles')}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'circles' }}
            style={[styles.segmentBtn, activeTab === 'circles' && styles.segmentBtnActive]}
          >
            <Building2
              size={14}
              color={activeTab === 'circles' ? theme.color.textOnAccent : theme.color.muted}
            />
            <Text style={[styles.segmentText, activeTab === 'circles' && styles.segmentTextActive]}>
              Circles
            </Text>
          </SpringPressable>
        </View>

        {poolStatus && activeTab !== 'circles' ? (
          <View
            accessibilityRole="alert"
            style={[styles.statusBanner, poolStatusOk && styles.statusBannerSafe]}
          >
            <Text style={[styles.statusBannerText, poolStatusOk && styles.statusTextSafe]}>
              {poolStatus}
            </Text>
          </View>
        ) : null}

        {/* ============================================================ */}
        {/* TAB 1: FIND A POOL (Exact HTML Port + Live Firestore Pools)  */}
        {/* ============================================================ */}
        {activeTab === 'find' ? (
          <>
            {/* Compact Route Corridor Bar */}
            <View style={styles.corridorCard}>
              <View style={styles.routeRailRow}>
                <View style={styles.railCol}>
                  <View style={styles.ringAmber}>
                    <View style={styles.dotOrigin} />
                  </View>
                  <View style={styles.railLine} />
                  <View style={styles.ringSafe}>
                    <View style={styles.dotDest} />
                  </View>
                </View>

                <View style={styles.railTextCol}>
                  <View>
                    <Text style={styles.corridorMicroLabel}>ORIGIN</Text>
                    <Text numberOfLines={1} style={styles.corridorStop}>
                      {corridorQuery.trim() ? `Filter: ${corridorQuery.trim()}` : origin}
                    </Text>
                  </View>
                  <View>
                    <Text style={styles.corridorMicroLabel}>DESTINATION</Text>
                    <Text numberOfLines={1} style={styles.corridorStop}>
                      {destination}
                    </Text>
                  </View>
                </View>
              </View>

              <View style={styles.corridorFooterRow}>
                <SpringPressable
                  onPress={() => setShowCorridorSearch((v) => !v)}
                  accessibilityRole="button"
                  accessibilityLabel="Filter commute corridor"
                  style={styles.windowSummaryPill}
                >
                  <Clock3 size={13} color={theme.color.primary} />
                  <Text style={styles.windowSummaryText}>
                    {activeShift.id} • {activeDays.length === 5 ? 'Mon–Fri' : activeDays.join(', ')}
                  </Text>
                  <SlidersHorizontal size={12} color={theme.color.muted} />
                </SpringPressable>
                <Text style={styles.corridorBadgeText}>3.8 KM CORRIDOR</Text>
              </View>

              {showCorridorSearch ? (
                <View style={styles.corridorSearchArea}>
                  <View style={styles.searchInputWrap}>
                    <Search size={15} color={theme.color.primary} />
                    <TextInput
                      value={corridorQuery}
                      onChangeText={setCorridorQuery}
                      placeholder="Filter by Madhapur, Mindspace, Gachibowli..."
                      placeholderTextColor={theme.color.muted}
                      accessibilityLabel="Filter pools by corridor"
                      style={styles.searchInput}
                    />
                  </View>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.quickFilterRow}
                  >
                    {CORRIDOR_FILTERS.map((label) => {
                      const val = label === 'All' ? '' : label;
                      const active = corridorQuery.toLowerCase() === val.toLowerCase();
                      return (
                        <SpringPressable
                          key={label}
                          onPress={() => setCorridorQuery(val)}
                          accessibilityRole="button"
                          style={[styles.quickFilterChip, active && styles.quickFilterChipActive]}
                        >
                          <Text
                            style={[
                              styles.quickFilterText,
                              active && styles.quickFilterTextActive
                            ]}
                          >
                            {label}
                          </Text>
                        </SpringPressable>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : null}
            </View>

            {/* Vehicle Filter Pills */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.vehicleFilterRow}
            >
              {(
                [
                  { id: 'all', label: 'All Pools' },
                  { id: 'carpool', label: 'Carpool (4W)' },
                  { id: 'scooty_pool', label: 'Scooty-pool (2W)' }
                ] as const
              ).map((chip) => {
                const active = filterMode === chip.id;
                return (
                  <SpringPressable
                    key={chip.id}
                    onPress={() => setFilterMode(chip.id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={[styles.vehicleFilterPill, active && styles.vehicleFilterPillActive]}
                  >
                    <Text
                      style={[styles.vehicleFilterText, active && styles.vehicleFilterTextActive]}
                    >
                      {chip.label}
                    </Text>
                  </SpringPressable>
                );
              })}
            </ScrollView>

            {/* Matched Pools Nearby Header */}
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>Matched Pools Nearby</Text>
              <View style={styles.availablePill}>
                <Text style={styles.availablePillText}>
                  {loadingPools ? 'Syncing' : `${visiblePools.length} available`}
                </Text>
              </View>
            </View>

            {/* Live Firestore Pool Cards */}
            <View style={styles.poolsList}>
              {loadingPools ? (
                <>
                  <View style={styles.skeletonCard} />
                  <View style={styles.skeletonCard} />
                </>
              ) : visiblePools.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Users size={22} color={theme.color.muted} />
                  <Text style={styles.emptyTitle}>No live pools match yet</Text>
                  <Text style={styles.emptyBody}>
                    Publish your Hyderabad office route so verified women commuters on your
                    corridor can request a seat.
                  </Text>
                  <SpringPressable
                    onPress={() => setActiveTab('host')}
                    accessibilityRole="button"
                    style={styles.emptyCta}
                  >
                    <Text style={styles.emptyCtaText}>Host a Pool</Text>
                  </SpringPressable>
                </View>
              ) : (
                visiblePools.map((pool, index) => {
                  const meta = parseCommutePoolMeta(pool);
                  const isHost = Boolean(identity.uid && pool.hostUid === identity.uid);
                  const alreadyJoined = isHost || isPoolMember(pool.members, identity.uid);
                  const seatsLeft = Math.max(0, pool.seatsTotal - pool.members.length);
                  const isFull = seatsLeft === 0;
                  const todayStatus = todayByPool[pool.poolId] ?? 'riding';
                  const daysLabel =
                    meta.activeDays.length === 5 ? 'Mon–Fri' : meta.activeDays.join(', ');

                  return (
                    <FadeIn key={pool.poolId} delay={index * 35}>
                      <View style={styles.matchCard}>
                        {/* Host Identity Row */}
                        <View style={styles.hostRow}>
                          <View style={styles.hostAvatarWrap}>
                            <View style={styles.hostAvatar}>
                              <Text style={styles.hostAvatarText}>{getInitials(pool.hostName)}</Text>
                            </View>
                            <View style={styles.avatarVerifiedBadge}>
                              <CheckCircle2 size={12} color={theme.color.safe} />
                            </View>
                          </View>

                          <View style={styles.hostCopy}>
                            <View style={styles.hostNameRow}>
                              <Text numberOfLines={1} style={styles.hostName}>
                                {formatShortName(pool.hostName)}
                              </Text>
                              <View style={styles.corridorTagPill}>
                                <Text numberOfLines={1} style={styles.corridorTagText}>
                                  {daysLabel}
                                </Text>
                              </View>
                            </View>
                            <Text numberOfLines={1} style={styles.hostCorridor}>
                              {pool.origin} → {pool.destination}
                            </Text>
                          </View>
                        </View>

                        {/* Inset Vehicle + Shift Window + Seats Bar */}
                        <View style={styles.vehicleInsetBar}>
                          <View style={styles.vehicleInsetLeft}>
                            {meta.vehicleMode === 'scooty_pool' ? (
                              <Bike size={16} color={theme.color.blush} />
                            ) : (
                              <CarFront size={16} color={theme.color.blush} />
                            )}
                            <Text numberOfLines={1} style={styles.vehicleLabel}>
                              {meta.vehicleMode === 'scooty_pool'
                                ? 'Scooty-pool (2W)'
                                : 'Carpool (4W)'}
                            </Text>
                          </View>

                          <View style={styles.vehicleInsetRight}>
                            <Text style={styles.shiftTimeText}>{meta.logoutWindow}</Text>
                            <Text style={styles.seatsLeftText}>
                              • {seatsLeft} {seatsLeft === 1 ? 'seat' : 'seats'} left
                            </Text>
                          </View>
                        </View>

                        {meta.noteText ? (
                          <Text numberOfLines={2} style={styles.poolNoteText}>
                            {meta.noteText}
                          </Text>
                        ) : null}

                        {/* Daily Commute Coordination (for active members/hosts) */}
                        {alreadyJoined ? (
                          <View style={styles.todayRow}>
                            <Text style={styles.todayLabel}>Today:</Text>
                            {TODAY_STATUS_OPTIONS.map((opt) => {
                              const active = todayStatus === opt.id;
                              return (
                                <SpringPressable
                                  key={opt.id}
                                  onPress={() => {
                                    setTodayByPool((prev) => ({ ...prev, [pool.poolId]: opt.id }));
                                    if (identity.uid) {
                                      void setPoolDailyStatus(pool.poolId, identity.uid, opt.id).catch(
                                        (err: unknown) => {
                                          setPoolStatusOk(false);
                                          setPoolStatus(
                                            err instanceof Error ? err.message : 'Could not sync status.'
                                          );
                                        }
                                      );
                                    }
                                  }}
                                  accessibilityRole="button"
                                  style={[styles.todayChip, active && styles.todayChipActive]}
                                >
                                  <Text
                                    style={[
                                      styles.todayChipText,
                                      active && styles.todayChipTextActive
                                    ]}
                                  >
                                    {opt.label}
                                  </Text>
                                </SpringPressable>
                              );
                            })}
                          </View>
                        ) : null}

                        {/* Divided Price + Live Request Seat Action */}
                        <View style={styles.cardFooterRow}>
                          <View>
                            <View style={styles.priceLine}>
                              <Text style={styles.priceValue}>₹{pool.fareShareInr}</Text>
                              <Text style={styles.priceUnit}>/ ride</Text>
                            </View>
                            <Text style={styles.monthlySub}>
                              Est. ₹{meta.monthlyEstimateInr.toLocaleString('en-IN')}/month
                            </Text>
                          </View>

                          {alreadyJoined ? (
                            <View style={styles.joinedPill}>
                              <CheckCircle2 size={14} color={theme.color.safe} />
                              <Text style={styles.joinedPillText}>
                                {isHost ? 'Hosting' : 'Joined'}
                              </Text>
                            </View>
                          ) : (
                            <SpringPressable
                              onPress={() => void onJoin(pool)}
                              disabled={isFull || joiningPoolId === pool.poolId}
                              accessibilityRole="button"
                              style={({ pressed }) => [
                                styles.requestSeatBtn,
                                isFull && styles.requestSeatBtnDisabled,
                                pressed && !isFull && styles.pressed
                              ]}
                            >
                              <Text
                                style={[
                                  styles.requestSeatText,
                                  isFull && styles.requestSeatTextDisabled
                                ]}
                              >
                                {isFull
                                  ? 'Pool Full'
                                  : joiningPoolId === pool.poolId
                                    ? 'Confirming...'
                                    : 'Request Seat'}
                              </Text>
                            </SpringPressable>
                          )}
                        </View>
                      </View>
                    </FadeIn>
                  );
                })
              )}
            </View>

            {/* Quiet Pill Trust Footer */}
            <View style={styles.trustFooterPill}>
              <ShieldCheck size={14} color={theme.color.safe} />
              <Text style={styles.trustFooterText}>
                100% Verified Women • Live Tracking &amp; SOS
              </Text>
            </View>
          </>
        ) : null}

        {/* ============================================================ */}
        {/* TAB 2: HOST A POOL (Wired to createPool in Firestore)        */}
        {/* ============================================================ */}
        {activeTab === 'host' ? (
          <FadeIn delay={20}>
            <View style={styles.hostFlowStack}>
              <View style={styles.hostPitchBlock}>
                <View style={styles.demandRow}>
                  <Text style={styles.corridorEyebrow}>MINDSPACE CYBER CORRIDOR</Text>
                  <View style={styles.demandDot} />
                  <Text style={styles.demandText}>HIGH DEMAND</Text>
                </View>
                <Text style={styles.hostHeadline}>
                  Share your corridor journey in quiet comfort
                </Text>
                <Text style={styles.hostSubcopy}>
                  Offer a seat to verified women colleagues. Safe, punctual, and curated.
                </Text>
              </View>

              <View style={styles.glassCard}>
                <View style={styles.cardHeaderLine}>
                  <Text style={styles.cardEyebrow}>DAILY CORRIDOR ROUTE</Text>
                  <SpringPressable
                    onPress={() => setEditingRoute((v) => !v)}
                    accessibilityRole="button"
                    style={styles.editPathBtn}
                  >
                    <Text style={styles.editPathText}>
                      {editingRoute ? 'Done' : 'Edit Path'}
                    </Text>
                  </SpringPressable>
                </View>

                {editingRoute ? (
                  <View style={styles.editRouteFields}>
                    <Text style={styles.editLabel}>HOME / SOCIETY PICKUP</Text>
                    <TextInput
                      value={origin}
                      onChangeText={setOrigin}
                      placeholder="e.g. Ayyappa Society, Madhapur"
                      placeholderTextColor={theme.color.muted}
                      accessibilityLabel="Origin"
                      style={styles.editInput}
                    />
                    <Text style={styles.editLabel}>PICKUP LANDMARK</Text>
                    <TextInput
                      value={originLandmark}
                      onChangeText={setOriginLandmark}
                      placeholder="e.g. Gate 3, Near Meridian Bakery"
                      placeholderTextColor={theme.color.muted}
                      accessibilityLabel="Pickup landmark"
                      style={styles.editInput}
                    />
                    <Text style={styles.editLabel}>OFFICE CAMPUS DROP-OFF</Text>
                    <TextInput
                      value={destination}
                      onChangeText={setDestination}
                      placeholder="e.g. Mindspace IT Park"
                      placeholderTextColor={theme.color.muted}
                      accessibilityLabel="Destination"
                      style={styles.editInput}
                    />
                  </View>
                ) : (
                  <View style={styles.timelineWrap}>
                    <View style={styles.timelineStop}>
                      <View style={styles.stopRingAmber}>
                        <View style={styles.stopDotAmber} />
                      </View>
                      <View style={styles.stopCopy}>
                        <Text style={styles.stopEyebrow}>
                          {includeInbound ? 'MORNING PICKUP • 9:00 AM' : 'CORRIDOR ORIGIN'}
                        </Text>
                        <Text numberOfLines={1} style={styles.stopTitle}>
                          {origin}
                        </Text>
                        <Text numberOfLines={1} style={styles.stopSubtitle}>
                          {originLandmark || 'Verified Hyderabad corridor stop'}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.timelineConnector}>
                      <View style={styles.corridorPillBadge}>
                        <MapPin size={12} color={theme.color.warning} />
                        <Text style={styles.corridorPillText}>
                          HITEC Corridor • ~4.2 km (18 min)
                        </Text>
                      </View>
                    </View>

                    <View style={styles.timelineStop}>
                      <View style={styles.stopRingSafe}>
                        <View style={styles.stopDotSafe} />
                      </View>
                      <View style={styles.stopCopy}>
                        <Text style={styles.stopEyebrow}>OFFICE CAMPUS DROP-OFF</Text>
                        <Text numberOfLines={1} style={styles.stopTitle}>
                          {destination}
                        </Text>
                        <Text numberOfLines={1} style={styles.stopSubtitle}>
                          Main Tower Lobby • Tech Corridor
                        </Text>
                      </View>
                    </View>
                  </View>
                )}
              </View>

              <View style={styles.vehicleSection}>
                <View style={styles.vehicleSectionHeader}>
                  <Text style={styles.cardEyebrow}>COMMUTE VEHICLE</Text>
                  <View style={styles.verifiedVehicleTag}>
                    <CheckCircle2 size={12} color={theme.color.safe} />
                    <Text style={styles.verifiedVehicleText}>Women-Only Verified</Text>
                  </View>
                </View>

                <View style={styles.vehicleGrid}>
                  <SpringPressable
                    onPress={() => handleSelectVehicleMode('carpool')}
                    accessibilityRole="button"
                    accessibilityState={{ selected: vehicleMode === 'carpool' }}
                    style={[
                      styles.vehicleCard,
                      vehicleMode === 'carpool'
                        ? styles.vehicleCardActive
                        : styles.vehicleCardInactive
                    ]}
                  >
                    <View style={styles.vehicleCardTop}>
                      <View
                        style={[
                          styles.vehicleIconCircle,
                          vehicleMode === 'carpool' && styles.vehicleIconCircleActive
                        ]}
                      >
                        <CarFront
                          size={18}
                          color={
                            vehicleMode === 'carpool'
                              ? theme.color.primary
                              : theme.color.muted
                          }
                        />
                      </View>
                      {vehicleMode === 'carpool' ? (
                        <CheckCircle2 size={18} color={theme.color.primary} />
                      ) : (
                        <View style={styles.radioEmpty} />
                      )}
                    </View>
                    <View>
                      <Text style={styles.vehicleCardTitle}>Carpool (4W)</Text>
                      <Text style={styles.vehicleCardSub}>Up to 3 open seats</Text>
                    </View>
                    <View style={styles.vehicleSpecTag}>
                      <Text style={styles.vehicleSpecText}>Comfort AC</Text>
                    </View>
                  </SpringPressable>

                  <SpringPressable
                    onPress={() => handleSelectVehicleMode('scooty_pool')}
                    accessibilityRole="button"
                    accessibilityState={{ selected: vehicleMode === 'scooty_pool' }}
                    style={[
                      styles.vehicleCard,
                      vehicleMode === 'scooty_pool'
                        ? styles.vehicleCardActive
                        : styles.vehicleCardInactive
                    ]}
                  >
                    <View style={styles.vehicleCardTop}>
                      <View
                        style={[
                          styles.vehicleIconCircle,
                          vehicleMode === 'scooty_pool' && styles.vehicleIconCircleActive
                        ]}
                      >
                        <Bike
                          size={18}
                          color={
                            vehicleMode === 'scooty_pool'
                              ? theme.color.primary
                              : theme.color.muted
                          }
                        />
                      </View>
                      {vehicleMode === 'scooty_pool' ? (
                        <CheckCircle2 size={18} color={theme.color.primary} />
                      ) : (
                        <View style={styles.radioEmpty} />
                      )}
                    </View>
                    <View>
                      <Text style={styles.vehicleCardTitle}>Scooty-pool (2W)</Text>
                      <Text style={styles.vehicleCardSub}>Quick corridor zip</Text>
                    </View>
                    <View style={styles.vehicleSpecTag}>
                      <Text style={styles.vehicleSpecText}>1 Seat</Text>
                    </View>
                  </SpringPressable>
                </View>
              </View>

              <View style={styles.glassCard}>
                <View style={styles.cardHeaderLine}>
                  <Text style={styles.cardEyebrow}>DEPARTURE &amp; SCHEDULE</Text>
                  <Text style={styles.flexLabel}>Tap time to switch</Text>
                </View>

                <SpringPressable
                  onPress={() => setShiftIndex((i) => (i + 1) % SHIFT_WINDOWS.length)}
                  accessibilityRole="button"
                  accessibilityLabel="Change office departure time"
                  style={styles.departureRow}
                >
                  <View style={styles.departureLeft}>
                    <View style={styles.clockCircle}>
                      <Clock3 size={19} color={theme.color.primary} />
                    </View>
                    <View>
                      <Text style={styles.stopEyebrow}>OFFICE DEPARTURE</Text>
                      <Text style={styles.departureTime}>{activeShift.time}</Text>
                    </View>
                  </View>

                  <View style={styles.departureRight}>
                    <View style={styles.windowBadge}>
                      <Text style={styles.windowBadgeText}>±15 min window</Text>
                    </View>
                    <Text style={styles.rangeText}>{activeShift.range}</Text>
                  </View>
                </SpringPressable>

                <View style={styles.daysBlock}>
                  <View style={styles.daysHeaderRow}>
                    <Text style={styles.daysTitle}>Hybrid Office Days</Text>
                    <Text style={styles.daysCount}>
                      {activeDays.length} {activeDays.length === 1 ? 'day' : 'days'} selected
                    </Text>
                  </View>

                  <View style={styles.daysGrid}>
                    {COMMUTE_DAYS.map((day) => {
                      const isOn = activeDays.includes(day);
                      return (
                        <SpringPressable
                          key={day}
                          onPress={() => toggleDay(day)}
                          accessibilityRole="button"
                          accessibilityState={{ selected: isOn }}
                          style={[styles.dayTile, isOn && styles.dayTileActive]}
                        >
                          <Text style={[styles.dayLetter, isOn && styles.dayLetterActive]}>
                            {day.charAt(0)}
                          </Text>
                          <Text style={[styles.dayShort, isOn && styles.dayShortActive]}>
                            {day}
                          </Text>
                        </SpringPressable>
                      );
                    })}
                  </View>
                </View>

                <SpringPressable
                  onPress={() => setIncludeInbound((v) => !v)}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: includeInbound }}
                  style={styles.inboundRow}
                >
                  <View style={styles.inboundCopy}>
                    <Text style={styles.inboundTitle}>Include Morning Inbound</Text>
                    <Text style={styles.inboundSub}>Pick up at 9:00 AM from {origin}</Text>
                  </View>
                  <View style={[styles.switchTrack, includeInbound && styles.switchTrackOn]}>
                    <View style={[styles.switchThumb, includeInbound && styles.switchThumbOn]} />
                  </View>
                </SpringPressable>
              </View>

              <View style={styles.glassCard}>
                <View style={styles.cardHeaderLine}>
                  <Text style={styles.cardEyebrow}>SEATS &amp; FAIR SHARE</Text>
                  <Text style={styles.mutedTiny}>Cost-sharing split</Text>
                </View>

                <View style={styles.stepperGrid}>
                  <View style={styles.stepperTile}>
                    <Text style={styles.stepperLabel}>OPEN SEATS</Text>
                    <View style={styles.stepperControls}>
                      <SpringPressable
                        onPress={() => adjustSeats(-1)}
                        disabled={vehicleMode === 'scooty_pool' || openSeats <= 1}
                        accessibilityRole="button"
                        accessibilityLabel="Decrease seats"
                        style={[
                          styles.stepCircleBtn,
                          (vehicleMode === 'scooty_pool' || openSeats <= 1) &&
                            styles.stepDisabled
                        ]}
                      >
                        <Minus size={14} color={theme.color.textSecondary} />
                      </SpringPressable>

                      <View style={styles.stepValueRow}>
                        <Text style={styles.stepValue}>{openSeats}</Text>
                        <Text style={styles.stepUnit}>
                          {vehicleMode === 'scooty_pool' ? 'seat' : 'open'}
                        </Text>
                      </View>

                      <SpringPressable
                        onPress={() => adjustSeats(1)}
                        disabled={vehicleMode === 'scooty_pool' || openSeats >= 3}
                        accessibilityRole="button"
                        accessibilityLabel="Increase seats"
                        style={[
                          styles.stepCircleBtn,
                          (vehicleMode === 'scooty_pool' || openSeats >= 3) &&
                            styles.stepDisabled
                        ]}
                      >
                        <Plus size={14} color={theme.color.primary} />
                      </SpringPressable>
                    </View>
                  </View>

                  <View style={styles.stepperTile}>
                    <Text style={styles.stepperLabel}>FAIR SPLIT</Text>
                    <View style={styles.stepperControls}>
                      <SpringPressable
                        onPress={() => adjustFare(-5)}
                        disabled={fareAmount <= 15}
                        accessibilityRole="button"
                        accessibilityLabel="Decrease fair split"
                        style={[styles.stepCircleBtn, fareAmount <= 15 && styles.stepDisabled]}
                      >
                        <Minus size={14} color={theme.color.textSecondary} />
                      </SpringPressable>

                      <View style={styles.stepValueRow}>
                        <Text style={styles.fareStepValue}>₹{fareAmount}</Text>
                      </View>

                      <SpringPressable
                        onPress={() => adjustFare(5)}
                        disabled={fareAmount >= 300}
                        accessibilityRole="button"
                        accessibilityLabel="Increase fair split"
                        style={[styles.stepCircleBtn, fareAmount >= 300 && styles.stepDisabled]}
                      >
                        <Plus size={14} color={theme.color.primary} />
                      </SpringPressable>
                    </View>
                  </View>
                </View>

                <View style={styles.offsetPill}>
                  <View style={styles.offsetLeft}>
                    <Wallet size={15} color={theme.color.safe} />
                    <Text style={styles.offsetText}>
                      Est. ₹{monthlyOffset.toLocaleString('en-IN')} monthly offset
                    </Text>
                  </View>
                  <Text style={styles.offsetHint}>Fuel &amp; parking</Text>
                </View>
              </View>

              <View style={styles.credentialCard}>
                <View style={styles.credentialLeft}>
                  <View style={styles.credentialAvatar}>
                    <Text style={styles.hostAvatarText}>{avatarLetter || 'H'}</Text>
                  </View>
                  <View>
                    <Text style={styles.credentialName}>{hostDisplayName}</Text>
                    <Text style={styles.credentialSub}>Hyderabad Corridor Host</Text>
                  </View>
                </View>

                <View style={styles.credentialRight}>
                  <View style={styles.verifiedChip}>
                    <ShieldCheck size={11} color={theme.color.safe} />
                    <Text style={styles.verifiedChipText}>Women-Only</Text>
                  </View>
                  <Text style={styles.mutedTiny}>ID verified</Text>
                </View>
              </View>

              <View style={styles.publishBlock}>
                <SpringPressable
                  onPress={() => void onHost()}
                  disabled={busyHost}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.publishBtn,
                    (pressed || busyHost) && styles.pressed
                  ]}
                >
                  <CarFront size={18} color={theme.color.textOnAccent} />
                  <Text style={styles.publishBtnText}>
                    {busyHost ? 'Publishing Pool...' : 'Publish Commute Pool'}
                  </Text>
                </SpringPressable>

                <View style={styles.discretionRow}>
                  <Lock size={12} color={theme.color.muted} />
                  <Text style={styles.discretionText}>
                    Full discretion: You review &amp; approve each commuter request individually.
                  </Text>
                </View>
              </View>
            </View>
          </FadeIn>
        ) : null}

        {/* ============================================================ */}
        {/* TAB 3: VERIFIED CIRCLES (Wired to /api/v1/circles)           */}
        {/* ============================================================ */}
        {activeTab === 'circles' ? (
          <View style={styles.circlesStack}>
            <View style={styles.glassCard}>
              <View style={styles.circleCardHeader}>
                <View style={styles.circleIconWrap}>
                  <Building2 size={18} color={theme.color.safe} />
                </View>
                <View style={styles.circleHeaderCopy}>
                  <Text style={styles.circleCardTitle}>Your verified Circles</Text>
                  <Text style={styles.circleCardSub}>
                    Employer and campus details stay private until verified.
                  </Text>
                </View>
              </View>

              {loadingCircles ? (
                <View style={styles.skeletonStackSmall}>
                  <View style={styles.skeletonLine} />
                  <View style={styles.skeletonLine} />
                </View>
              ) : circlesError ? (
                <View style={styles.errorStack}>
                  <Text accessibilityRole="alert" style={styles.warningText}>
                    {circlesError}
                  </Text>
                  <SpringPressable
                    onPress={() => void loadCircles()}
                    accessibilityRole="button"
                    style={styles.retryBtn}
                  >
                    <RefreshCw size={14} color={theme.color.primary} />
                    <Text style={styles.retryText}>Retry</Text>
                  </SpringPressable>
                </View>
              ) : circles.length === 0 ? (
                <Text style={styles.emptyInline}>
                  You have not joined a workplace or campus Circle yet.
                </Text>
              ) : (
                circles.map((circle) => (
                  <View key={circle.circleId} style={styles.rowDivider}>
                    <Text style={styles.orgName}>{circle.name ?? 'Organization'}</Text>
                    <View style={styles.circleStatusRow}>
                      <ShieldCheck size={14} color={theme.color.safe} />
                      <Text style={styles.circleStatusLabel}>
                        Request {circle.status ?? 'pending'} • membership{' '}
                        {circle.membershipStatus ?? 'pending'}
                      </Text>
                    </View>
                  </View>
                ))
              )}
            </View>

            <View style={styles.glassCard}>
              <Text style={styles.circleCardTitle}>Approved Circles for your email</Text>
              <Text style={styles.circleCardSub}>
                No coworker directory is ever exposed publicly before approval.
              </Text>

              {discoverError ? (
                <Text accessibilityRole="alert" style={styles.warningText}>
                  {discoverError}
                </Text>
              ) : null}

              {!loadingCircles && !discoverError && availableCircles.length === 0 ? (
                <Text style={styles.emptyInline}>
                  No approved Circle matches your email domain yet.
                </Text>
              ) : (
                availableCircles.map((circle) => (
                  <View key={circle.circleId} style={styles.discoverRow}>
                    <View style={styles.discoverCopy}>
                      <Text style={styles.orgName}>{circle.name ?? 'Organization'}</Text>
                      {circle.membershipStatus === 'approved' ? (
                        <Text style={styles.approvedMeta}>Access approved</Text>
                      ) : circle.membershipStatus === 'pending' ? (
                        <Text style={styles.pendingMeta}>Membership pending review</Text>
                      ) : null}
                    </View>
                    {circle.membershipStatus === 'not_requested' ||
                    circle.membershipStatus === 'rejected' ? (
                      <SpringPressable
                        onPress={() => void requestMembership(circle.circleId)}
                        disabled={requestingCircleId === circle.circleId}
                        accessibilityRole="button"
                        style={({ pressed }) => [styles.smallCta, pressed && styles.pressed]}
                      >
                        <Text style={styles.smallCtaText}>
                          {requestingCircleId === circle.circleId ? 'Sending...' : 'Request access'}
                        </Text>
                      </SpringPressable>
                    ) : null}
                  </View>
                ))
              )}
            </View>

            <SpringPressable
              onPress={() => router.push('/work-circle-invite')}
              accessibilityRole="button"
              style={({ pressed }) => [styles.publishBtn, pressed && styles.pressed]}
            >
              <Users size={17} color={theme.color.textOnAccent} />
              <Text style={styles.publishBtnText}>Request organization access</Text>
              <ArrowRight size={16} color={theme.color.textOnAccent} />
            </SpringPressable>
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
    width: '100%',
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: 14,
    paddingBottom: 112,
    gap: 16
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12
  },
  topCopy: { flex: 1 },
  presenceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  presenceLabel: {
    color: theme.color.muted,
    fontSize: 10,
    fontFamily: theme.font.bold,
    letterSpacing: 1
  },
  presenceDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: theme.color.safe
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2
  },
  screenTitle: {
    color: theme.color.white,
    fontSize: 20,
    fontFamily: theme.font.bold,
    letterSpacing: -0.3
  },
  verifiedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.safeSoft
  },
  verifiedChipText: {
    color: theme.color.safe,
    fontSize: 10,
    fontFamily: theme.font.bold
  },
  avatarBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: theme.color.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center'
  },
  avatarLetter: {
    color: theme.color.blush,
    fontSize: 15,
    fontFamily: theme.font.bold
  },
  editorialHeader: {
    gap: 6,
    paddingTop: 2
  },
  editorialEyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7
  },
  amberMiniDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: theme.color.primary
  },
  editorialEyebrow: {
    color: theme.color.blushMuted,
    fontSize: 10,
    fontFamily: theme.font.bold,
    letterSpacing: 1.4
  },
  editorialTitle: {
    color: theme.color.white,
    fontSize: 28,
    lineHeight: 34,
    fontFamily: theme.font.bold,
    letterSpacing: -0.6
  },
  editorialSub: {
    color: theme.color.textSecondary,
    fontSize: 13,
    lineHeight: 20,
    fontFamily: theme.font.regular
  },
  segmentBar: {
    flexDirection: 'row',
    backgroundColor: theme.color.surfaceRaised,
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    borderColor: theme.color.border,
    padding: 4,
    gap: 4
  },
  segmentBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: theme.radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 6
  },
  segmentBtnActive: {
    backgroundColor: theme.color.primary,
    shadowColor: theme.color.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 12,
    elevation: 2
  },
  segmentText: {
    color: theme.color.muted,
    fontSize: 12,
    fontFamily: theme.font.semibold
  },
  segmentTextActive: {
    color: theme.color.textOnAccent,
    fontFamily: theme.font.bold
  },
  statusBanner: {
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.sosSoft,
    padding: theme.spacing.md
  },
  statusBannerSafe: { backgroundColor: theme.color.safeSoft },
  statusBannerText: {
    color: theme.color.sosSubtext,
    fontSize: 12,
    fontFamily: theme.font.semibold,
    textAlign: 'center'
  },
  statusTextSafe: { color: theme.color.safe },

  /* ---- FIND A POOL STYLES ---- */
  corridorCard: {
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    padding: 18,
    gap: 14,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 2
  },
  routeRailRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 12
  },
  railCol: {
    width: 18,
    alignItems: 'center',
    paddingVertical: 4
  },
  ringAmber: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: theme.color.primarySoft,
    alignItems: 'center',
    justifyContent: 'center'
  },
  dotOrigin: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: theme.color.primary
  },
  railLine: {
    flex: 1,
    width: 1.5,
    backgroundColor: theme.color.border,
    marginVertical: 4
  },
  ringSafe: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: theme.color.safeSoft,
    alignItems: 'center',
    justifyContent: 'center'
  },
  dotDest: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: theme.color.safe
  },
  railTextCol: { flex: 1, gap: 12 },
  corridorMicroLabel: {
    color: theme.color.muted,
    fontSize: 10,
    fontFamily: theme.font.bold,
    letterSpacing: 0.9
  },
  corridorStop: {
    color: theme.color.white,
    fontSize: 14,
    fontFamily: theme.font.semibold,
    marginTop: 2
  },
  corridorFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: theme.color.borderSubtle
  },
  windowSummaryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.color.border,
    paddingHorizontal: 12,
    paddingVertical: 7
  },
  windowSummaryText: {
    color: theme.color.blush,
    fontSize: 11,
    fontFamily: theme.font.semibold
  },
  corridorBadgeText: {
    color: theme.color.muted,
    fontSize: 10,
    fontFamily: theme.font.bold,
    letterSpacing: 0.8
  },
  corridorSearchArea: {
    gap: 8,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: theme.color.borderSubtle
  },
  searchInputWrap: {
    height: 44,
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.surfaceElevated,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    gap: 8
  },
  searchInput: {
    flex: 1,
    color: theme.color.white,
    fontSize: 13,
    fontFamily: theme.font.regular
  },
  quickFilterRow: { gap: 6 },
  quickFilterChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surfaceElevated
  },
  quickFilterChipActive: { backgroundColor: theme.color.primarySoft },
  quickFilterText: {
    color: theme.color.textSecondary,
    fontSize: 11,
    fontFamily: theme.font.semibold
  },
  quickFilterTextActive: {
    color: theme.color.primary,
    fontFamily: theme.font.bold
  },
  vehicleFilterRow: { gap: 9 },
  vehicleFilterPill: {
    minHeight: 38,
    paddingHorizontal: 16,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  vehicleFilterPillActive: {
    backgroundColor: theme.color.primarySoft,
    borderColor: theme.color.primaryBorder
  },
  vehicleFilterText: {
    color: theme.color.textSecondary,
    fontSize: 12,
    fontFamily: theme.font.semibold
  },
  vehicleFilterTextActive: {
    color: theme.color.primary,
    fontFamily: theme.font.bold
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  sectionTitle: {
    color: theme.color.white,
    fontSize: 17,
    fontFamily: theme.font.bold,
    letterSpacing: -0.2
  },
  availablePill: {
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.primarySoft,
    borderWidth: 1,
    borderColor: theme.color.primaryBorder
  },
  availablePillText: {
    color: theme.color.primary,
    fontSize: 11,
    fontFamily: theme.font.bold,
    fontVariant: ['tabular-nums']
  },
  poolsList: { gap: 14 },
  skeletonCard: {
    height: 178,
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.surfaceRaised
  },
  emptyCard: {
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    padding: 22,
    alignItems: 'center',
    gap: 8
  },
  emptyTitle: {
    color: theme.color.white,
    fontSize: 16,
    fontFamily: theme.font.bold
  },
  emptyBody: {
    color: theme.color.muted,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    fontFamily: theme.font.regular
  },
  emptyCta: {
    marginTop: 6,
    minHeight: 44,
    paddingHorizontal: 22,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.primary,
    alignItems: 'center',
    justifyContent: 'center'
  },
  emptyCtaText: {
    color: theme.color.textOnAccent,
    fontSize: 13,
    fontFamily: theme.font.bold
  },
  matchCard: {
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    padding: 18,
    gap: 14,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 2
  },
  hostRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  hostAvatarWrap: {
    position: 'relative',
    width: 46,
    height: 46
  },
  hostAvatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: theme.color.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.color.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  avatarVerifiedBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: theme.color.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center'
  },
  hostAvatarText: {
    color: theme.color.blush,
    fontSize: 15,
    fontFamily: theme.font.bold
  },
  hostCopy: { flex: 1, gap: 3 },
  hostNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  hostName: {
    color: theme.color.white,
    fontSize: 15,
    fontFamily: theme.font.bold,
    flexShrink: 1
  },
  corridorTagPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.color.borderSubtle
  },
  corridorTagText: {
    color: theme.color.muted,
    fontSize: 10,
    fontFamily: theme.font.semibold
  },
  hostCorridor: {
    color: theme.color.muted,
    fontSize: 12,
    fontFamily: theme.font.regular
  },
  vehicleInsetBar: {
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.color.borderSubtle,
    paddingHorizontal: 13,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8
  },
  vehicleInsetLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1
  },
  vehicleLabel: {
    color: theme.color.white,
    fontSize: 13,
    fontFamily: theme.font.semibold
  },
  vehicleInsetRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  shiftTimeText: {
    color: theme.color.primary,
    fontSize: 12,
    fontFamily: theme.font.bold,
    fontVariant: ['tabular-nums']
  },
  seatsLeftText: {
    color: theme.color.textSecondary,
    fontSize: 11,
    fontFamily: theme.font.semibold,
    fontVariant: ['tabular-nums']
  },
  poolNoteText: {
    color: theme.color.muted,
    fontSize: 12,
    lineHeight: 17,
    fontFamily: theme.font.regular
  },
  todayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6
  },
  todayLabel: {
    color: theme.color.muted,
    fontSize: 11,
    fontFamily: theme.font.bold,
    marginRight: 2
  },
  todayChip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surfaceElevated
  },
  todayChipActive: { backgroundColor: theme.color.safeSoft },
  todayChipText: {
    color: theme.color.muted,
    fontSize: 11,
    fontFamily: theme.font.semibold
  },
  todayChipTextActive: {
    color: theme.color.safe,
    fontFamily: theme.font.bold
  },
  cardFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: theme.color.borderSubtle
  },
  priceLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4
  },
  priceValue: {
    color: theme.color.white,
    fontSize: 19,
    fontFamily: theme.font.bold,
    fontVariant: ['tabular-nums']
  },
  priceUnit: {
    color: theme.color.muted,
    fontSize: 12,
    fontFamily: theme.font.regular
  },
  monthlySub: {
    color: theme.color.muted,
    fontSize: 11,
    fontFamily: theme.font.regular,
    fontVariant: ['tabular-nums'],
    marginTop: 2
  },
  requestSeatBtn: {
    minHeight: 42,
    paddingHorizontal: 18,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: theme.color.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 10,
    elevation: 5
  },
  requestSeatBtnDisabled: {
    backgroundColor: theme.color.surfaceElevated,
    shadowOpacity: 0
  },
  requestSeatText: {
    color: theme.color.textOnAccent,
    fontSize: 13,
    fontFamily: theme.font.bold
  },
  requestSeatTextDisabled: { color: theme.color.muted },
  joinedPill: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.safeSoft,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  joinedPillText: {
    color: theme.color.safe,
    fontSize: 12,
    fontFamily: theme.font.bold
  },
  trustFooterPill: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.borderSubtle,
    marginTop: 2
  },
  trustFooterText: {
    color: theme.color.textSecondary,
    fontSize: 11,
    fontFamily: theme.font.semibold
  },

  /* ---- HOST TAB STYLES ---- */
  hostFlowStack: { gap: 16 },
  hostPitchBlock: { paddingHorizontal: 2, gap: 6 },
  demandRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  corridorEyebrow: {
    color: theme.color.primary,
    fontSize: 10,
    fontFamily: theme.font.bold,
    letterSpacing: 1.4
  },
  demandDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: theme.color.safe
  },
  demandText: {
    color: theme.color.safe,
    fontSize: 10,
    fontFamily: theme.font.bold,
    letterSpacing: 1
  },
  hostHeadline: {
    color: theme.color.white,
    fontSize: 24,
    lineHeight: 31,
    fontFamily: theme.font.bold,
    letterSpacing: -0.5
  },
  hostSubcopy: {
    color: theme.color.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    fontFamily: theme.font.regular
  },
  glassCard: {
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    padding: 18,
    gap: 14,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.08,
    shadowRadius: 20,
    elevation: 3
  },
  cardHeaderLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: theme.color.borderSubtle
  },
  cardEyebrow: {
    color: theme.color.muted,
    fontSize: 10,
    fontFamily: theme.font.bold,
    letterSpacing: 1.3
  },
  editPathBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.primarySoft
  },
  editPathText: {
    color: theme.color.primary,
    fontSize: 11,
    fontFamily: theme.font.bold
  },
  editRouteFields: { gap: 8 },
  editLabel: {
    color: theme.color.muted,
    fontSize: 10,
    fontFamily: theme.font.bold,
    letterSpacing: 0.6,
    marginTop: 4
  },
  editInput: {
    minHeight: 44,
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.surfaceElevated,
    paddingHorizontal: 12,
    color: theme.color.white,
    fontSize: 14,
    fontFamily: theme.font.semibold
  },
  timelineWrap: { gap: 2 },
  timelineStop: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  stopRingAmber: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: theme.color.primarySoft,
    borderWidth: 1,
    borderColor: theme.color.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2
  },
  stopDotAmber: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.color.primary
  },
  stopRingSafe: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: theme.color.safeSoft,
    borderWidth: 1,
    borderColor: theme.color.safeBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2
  },
  stopDotSafe: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.color.safe
  },
  stopCopy: { flex: 1 },
  stopEyebrow: {
    color: theme.color.muted,
    fontSize: 10,
    fontFamily: theme.font.semibold,
    letterSpacing: 0.7
  },
  stopTitle: {
    color: theme.color.white,
    fontSize: 15,
    fontFamily: theme.font.bold,
    marginTop: 2
  },
  stopSubtitle: {
    color: theme.color.textSecondary,
    fontSize: 12,
    fontFamily: theme.font.regular,
    marginTop: 1
  },
  timelineConnector: {
    marginLeft: 13,
    paddingLeft: 20,
    paddingVertical: 10,
    borderLeftWidth: 1.5,
    borderLeftColor: theme.color.border,
    borderStyle: 'dashed'
  },
  corridorPillBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surfaceElevated
  },
  corridorPillText: {
    color: theme.color.blushMuted,
    fontSize: 11,
    fontFamily: theme.font.semibold
  },
  vehicleSection: { gap: 10 },
  vehicleSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2
  },
  verifiedVehicleTag: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  verifiedVehicleText: {
    color: theme.color.safe,
    fontSize: 11,
    fontFamily: theme.font.semibold
  },
  vehicleGrid: { flexDirection: 'row', gap: 12 },
  vehicleCard: {
    flex: 1,
    borderRadius: theme.radius.xl,
    padding: 14,
    gap: 10,
    borderWidth: 1
  },
  vehicleCardActive: {
    backgroundColor: theme.color.surfaceElevated,
    borderColor: theme.color.primaryBorder
  },
  vehicleCardInactive: {
    backgroundColor: theme.color.surfaceRaised,
    borderColor: theme.color.borderSubtle,
    opacity: 0.65
  },
  vehicleCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  vehicleIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: theme.color.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center'
  },
  vehicleIconCircleActive: { backgroundColor: theme.color.primarySoft },
  radioEmpty: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: theme.color.muted
  },
  vehicleCardTitle: {
    color: theme.color.white,
    fontSize: 13,
    fontFamily: theme.font.bold
  },
  vehicleCardSub: {
    color: theme.color.textSecondary,
    fontSize: 11,
    fontFamily: theme.font.regular,
    marginTop: 1
  },
  vehicleSpecTag: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surfaceRaised
  },
  vehicleSpecText: {
    color: theme.color.blush,
    fontSize: 10,
    fontFamily: theme.font.semibold
  },
  flexLabel: {
    color: theme.color.warning,
    fontSize: 11,
    fontFamily: theme.font.semibold
  },
  departureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10
  },
  departureLeft: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  clockCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.color.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center'
  },
  departureTime: {
    color: theme.color.white,
    fontSize: 20,
    fontFamily: theme.font.bold,
    fontVariant: ['tabular-nums'],
    marginTop: 1
  },
  departureRight: { alignItems: 'flex-end', gap: 4 },
  windowBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surfaceElevated
  },
  windowBadgeText: {
    color: theme.color.blush,
    fontSize: 10,
    fontFamily: theme.font.semibold
  },
  rangeText: {
    color: theme.color.muted,
    fontSize: 11,
    fontFamily: theme.font.regular,
    fontVariant: ['tabular-nums']
  },
  daysBlock: {
    gap: 10,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: theme.color.borderSubtle
  },
  daysHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  daysTitle: {
    color: theme.color.textSecondary,
    fontSize: 12,
    fontFamily: theme.font.semibold
  },
  daysCount: {
    color: theme.color.muted,
    fontSize: 11,
    fontFamily: theme.font.regular
  },
  daysGrid: { flexDirection: 'row', gap: 8 },
  dayTile: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.color.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2
  },
  dayTileActive: {
    backgroundColor: theme.color.primarySoft,
    borderColor: theme.color.primaryBorder
  },
  dayLetter: {
    color: theme.color.muted,
    fontSize: 14,
    fontFamily: theme.font.bold
  },
  dayLetterActive: { color: theme.color.warning },
  dayShort: {
    color: theme.color.muted,
    fontSize: 9,
    fontFamily: theme.font.semibold,
    textTransform: 'uppercase'
  },
  dayShortActive: { color: theme.color.blush },
  inboundRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: theme.color.borderSubtle
  },
  inboundCopy: { flex: 1 },
  inboundTitle: {
    color: theme.color.white,
    fontSize: 13,
    fontFamily: theme.font.semibold
  },
  inboundSub: {
    color: theme.color.muted,
    fontSize: 11,
    fontFamily: theme.font.regular,
    marginTop: 2
  },
  switchTrack: {
    width: 44,
    height: 24,
    borderRadius: 12,
    backgroundColor: theme.color.surfaceElevated,
    justifyContent: 'center',
    paddingHorizontal: 2
  },
  switchTrackOn: { backgroundColor: theme.color.primary },
  switchThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: theme.color.muted,
    alignSelf: 'flex-start'
  },
  switchThumbOn: {
    backgroundColor: theme.color.surface,
    alignSelf: 'flex-end'
  },
  mutedTiny: {
    color: theme.color.muted,
    fontSize: 10,
    fontFamily: theme.font.regular
  },
  stepperGrid: { flexDirection: 'row', gap: 12 },
  stepperTile: {
    flex: 1,
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.surfaceElevated,
    padding: 12,
    gap: 10
  },
  stepperLabel: {
    color: theme.color.muted,
    fontSize: 10,
    fontFamily: theme.font.bold,
    letterSpacing: 0.8
  },
  stepperControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  stepCircleBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: theme.color.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center'
  },
  stepDisabled: { opacity: 0.35 },
  stepValueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 3 },
  stepValue: {
    color: theme.color.white,
    fontSize: 20,
    fontFamily: theme.font.bold,
    fontVariant: ['tabular-nums']
  },
  stepUnit: {
    color: theme.color.muted,
    fontSize: 11,
    fontFamily: theme.font.regular
  },
  fareStepValue: {
    color: theme.color.primary,
    fontSize: 20,
    fontFamily: theme.font.bold,
    fontVariant: ['tabular-nums']
  },
  offsetPill: {
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.safeSoft,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8
  },
  offsetLeft: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  offsetText: {
    color: theme.color.safe,
    fontSize: 12,
    fontFamily: theme.font.bold,
    fontVariant: ['tabular-nums']
  },
  offsetHint: {
    color: theme.color.muted,
    fontSize: 10,
    fontFamily: theme.font.regular
  },
  credentialCard: {
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.surfaceRaised,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10
  },
  credentialLeft: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  credentialAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.color.primarySoft,
    alignItems: 'center',
    justifyContent: 'center'
  },
  credentialName: {
    color: theme.color.white,
    fontSize: 14,
    fontFamily: theme.font.bold
  },
  credentialSub: {
    color: theme.color.muted,
    fontSize: 11,
    fontFamily: theme.font.regular,
    marginTop: 1
  },
  credentialRight: { alignItems: 'flex-end', gap: 4 },
  publishBlock: { gap: 10, paddingTop: 2 },
  publishBtn: {
    minHeight: 52,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    shadowColor: theme.color.primary,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 3
  },
  publishBtnText: {
    color: theme.color.textOnAccent,
    fontSize: 15,
    fontFamily: theme.font.bold
  },
  discretionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6
  },
  discretionText: {
    color: theme.color.muted,
    fontSize: 11,
    fontFamily: theme.font.regular
  },

  /* ---- CIRCLES TAB STYLES ---- */
  circlesStack: { gap: 14 },
  circleCardHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  circleIconWrap: {
    width: 40,
    height: 40,
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.safeSoft,
    alignItems: 'center',
    justifyContent: 'center'
  },
  circleHeaderCopy: { flex: 1 },
  circleCardTitle: {
    color: theme.color.white,
    fontSize: 15,
    fontFamily: theme.font.bold
  },
  circleCardSub: {
    color: theme.color.muted,
    fontSize: 12,
    lineHeight: 17,
    fontFamily: theme.font.regular,
    marginTop: 2
  },
  skeletonStackSmall: { gap: 8 },
  skeletonLine: {
    height: 42,
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.surfaceElevated
  },
  errorStack: { gap: 4 },
  warningText: {
    color: theme.color.warning,
    fontSize: 12,
    lineHeight: 18,
    fontFamily: theme.font.semibold
  },
  retryBtn: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 7
  },
  retryText: {
    color: theme.color.primary,
    fontSize: 13,
    fontFamily: theme.font.bold
  },
  emptyInline: {
    color: theme.color.muted,
    fontSize: 13,
    lineHeight: 19,
    fontFamily: theme.font.regular
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: theme.color.borderSubtle,
    paddingTop: 12
  },
  orgName: {
    color: theme.color.white,
    fontSize: 14,
    fontFamily: theme.font.bold
  },
  circleStatusRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 5 },
  circleStatusLabel: {
    color: theme.color.safe,
    fontSize: 12,
    fontFamily: theme.font.semibold,
    flex: 1
  },
  discoverRow: {
    borderTopWidth: 1,
    borderTopColor: theme.color.borderSubtle,
    paddingTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  discoverCopy: { flex: 1 },
  approvedMeta: {
    color: theme.color.safe,
    fontSize: 11,
    fontFamily: theme.font.semibold,
    marginTop: 3
  },
  pendingMeta: {
    color: theme.color.warning,
    fontSize: 11,
    fontFamily: theme.font.semibold,
    marginTop: 3
  },
  smallCta: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.primary,
    alignItems: 'center',
    justifyContent: 'center'
  },
  smallCtaText: {
    color: theme.color.textOnAccent,
    fontSize: 12,
    fontFamily: theme.font.bold
  },
  pressed: { opacity: 0.85 }
});
