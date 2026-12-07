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
  MessageCircle,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Users,
  Wallet
} from 'lucide-react-native';
import { PoolCreateSchema, type Pool, type PoolChatMessage } from '@herway/shared';
import { getFreshFirebaseIdToken } from '../../src/auth/firebaseClient';
import { readFirebaseIdToken } from '../../src/auth/session';
import { getApiUrl } from '../../src/config/apiUrl';
import { useTheme } from '../../src/context/ThemeContext';
import type { AppTheme } from '../../src/theme';
import { AppleBottomSheet } from '../../src/components/AppleBottomSheet';
import { SlidingSegmentedControl } from '../../src/components/SlidingSegmentedControl';
import { SosShieldButton } from '../../src/components/SosShieldButton';
import { SpringPressable } from '../../src/components/SpringPressable';
import { UserAvatar } from '../../src/components/UserAvatar';
import { FadeIn } from '../../src/components/motion';
import { hapticLight, hapticSelection, hapticSuccess } from '../../src/lib/haptics';
import {
  approvePoolRequest,
  cancelPoolSeatRequest,
  closePool,
  completePool,
  createPool,
  declinePoolRequest,
  isDemoPoolId,
  leavePool,
  requestPoolSeat,
  sendPoolMessage,
  setPoolDailyStatus,
  subscribeOpenPoolsWithDailyStatus,
  subscribePoolMessages
} from '../../src/firebase/pools';
import { useIdentity } from '../../src/firebase/useIdentity';
import {
  COMMUTE_DAYS,
  computeMonthlySplitInr,
  encodeCommutePoolNote,
  parseCommutePoolMeta,
  type CommuteDay,
  type PoolVehicleMode,
  type TodayCommuteStatus
} from '../../src/domain/commutePool';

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
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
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
  const [searchFocused, setSearchFocused] = useState(false);
  const [todayByPool, setTodayByPool] = useState<Record<string, TodayCommuteStatus>>({});
  const [poolStatus, setPoolStatus] = useState('');
  const [poolStatusOk, setPoolStatusOk] = useState(false);
  const [joiningPoolId, setJoiningPoolId] = useState<string | null>(null);
  const [busyActionKey, setBusyActionKey] = useState<string | null>(null);
  const [chatPool, setChatPool] = useState<Pool | null>(null);
  const [poolMessages, setPoolMessages] = useState<PoolChatMessage[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const [sendingChat, setSendingChat] = useState(false);

  // Host a Pool state (wired to createPool)
  const [vehicleMode, setVehicleMode] = useState<PoolVehicleMode>('carpool');
  const [vehicleModel, setVehicleModel] = useState('White Swift');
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

  useEffect(() => {
    if (!chatPool) {
      setPoolMessages([]);
      return;
    }
    return subscribePoolMessages(
      chatPool.poolId,
      (msgs) => setPoolMessages(msgs),
      () => setPoolMessages([])
    );
  }, [chatPool]);

  const loadCircles = useCallback(async () => {
    setLoadingCircles(true);
    setCirclesError('');
    try {
      const token = (await getFreshFirebaseIdToken()) ?? (await readFirebaseIdToken());
      if (!token) {
        setCirclesError('Sign in to view your verified organization Circles.');
        return;
      }
      const response = await fetch(`${getApiUrl()}/api/v1/circles`, {
        headers: { authorization: `Bearer ${token}` }
      });
      if (response.status === 503) {
        setCircles([]);
        setAvailableCircles([]);
        setCirclesError(
          'B2B Circle directory requires Firebase Admin WIF sync on the API server (currently unavailable in standalone web demo).'
        );
        return;
      }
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
        setDiscoverError(
          'Verify your work or campus email (personal @gmail.com/@outlook.com emails cannot auto-match a company Circle).'
        );
      } else if (!availRes.ok) {
        setDiscoverError('Approved Circles could not be loaded right now.');
      } else {
        const parsedAvail = parseCircleList(availBody);
        if (!parsedAvail) {
          setDiscoverError('Could not read approved Circles.');
        } else {
          setAvailableCircles(parsedAvail);
          setDiscoverError(
            parsedAvail.length === 0
              ? 'Verify a work or campus email to auto-match an approved corporate Circle (personal emails do not auto-match).'
              : ''
          );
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
    setCirclesLoaded(false);
  }, [identity.uid]);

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
      const token = (await getFreshFirebaseIdToken()) ?? (await readFirebaseIdToken());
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
      setVehicleModel((prev) => (!prev || prev === 'White Swift' ? 'Activa 6G' : prev));
      setOpenSeats(1);
      setFareAmount(35);
    } else {
      setVehicleModel((prev) => (!prev || prev === 'Activa 6G' ? 'White Swift' : prev));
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
      vehicleModel,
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
      const createdPoolId = await createPool(
        {
          uid: identity.uid,
          displayName: identity.displayName,
          photoURL: identity.photoURL
        },
        parsed.data
      );
      hapticSuccess();
      setEditingRoute(false);
      setPoolStatusOk(true);
      setPoolStatus(
        isDemoPoolId(createdPoolId)
          ? 'Demo commute pool published locally.'
          : 'Commute pool published.'
      );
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
    vehicleMode,
    vehicleModel
  ]);

  const onRequestSeat = useCallback(
    async (pool: Pool) => {
      if (!identity.ready) {
        setPoolStatusOk(false);
        setPoolStatus('Sign in to request a seat in a commute pool.');
        return;
      }
      setJoiningPoolId(pool.poolId);
      setPoolStatus('');
      try {
        await requestPoolSeat(pool.poolId, {
          uid: identity.uid,
          displayName: identity.displayName,
          photoURL: identity.photoURL
        });
        hapticSuccess();
        setPoolStatusOk(true);
        setPoolStatus(`Seat request sent to ${formatShortName(pool.hostName)}.`);
      } catch (error) {
        setPoolStatusOk(false);
        setPoolStatus(error instanceof Error ? error.message : 'Could not request a seat.');
      } finally {
        setJoiningPoolId(null);
      }
    },
    [identity]
  );

  const onWithdrawRequest = useCallback(
    async (pool: Pool) => {
      if (!identity.uid) return;
      const key = `withdraw-${pool.poolId}`;
      setBusyActionKey(key);
      try {
        await cancelPoolSeatRequest(pool.poolId, identity.uid);
        hapticLight();
        setPoolStatusOk(true);
        setPoolStatus('Seat request withdrawn.');
      } catch (error) {
        setPoolStatusOk(false);
        setPoolStatus(error instanceof Error ? error.message : 'Could not withdraw request.');
      } finally {
        setBusyActionKey(null);
      }
    },
    [identity.uid]
  );

  const onHostDecision = useCallback(
    async (poolId: string, requesterUid: string, approve: boolean) => {
      if (!identity.uid) return;
      const key = `${approve ? 'approve' : 'decline'}-${poolId}-${requesterUid}`;
      setBusyActionKey(key);
      setPoolStatus('');
      try {
        if (approve) {
          await approvePoolRequest(poolId, identity.uid, requesterUid);
          hapticSuccess();
          setPoolStatusOk(true);
          setPoolStatus('Rider approved and added to pool.');
        } else {
          await declinePoolRequest(poolId, identity.uid, requesterUid);
          hapticLight();
          setPoolStatusOk(true);
          setPoolStatus('Seat request declined.');
        }
      } catch (error) {
        setPoolStatusOk(false);
        setPoolStatus(error instanceof Error ? error.message : 'Could not update seat request.');
      } finally {
        setBusyActionKey(null);
      }
    },
    [identity.uid]
  );

  const onLeaveOrManagePool = useCallback(
    async (pool: Pool, action: 'leave' | 'close' | 'complete') => {
      if (!identity.uid) return;
      const key = `${action}-${pool.poolId}`;
      setBusyActionKey(key);
      setPoolStatus('');
      try {
        if (action === 'leave') {
          await leavePool(pool.poolId, identity.uid);
          setPoolStatus('You left the pool.');
        } else if (action === 'close') {
          await closePool(pool.poolId, identity.uid);
          setPoolStatus('Pool closed.');
        } else {
          await completePool(pool.poolId, identity.uid);
          setPoolStatus('Pool marked completed.');
        }
        hapticLight();
        setPoolStatusOk(true);
      } catch (error) {
        setPoolStatusOk(false);
        setPoolStatus(error instanceof Error ? error.message : 'Could not update pool.');
      } finally {
        setBusyActionKey(null);
      }
    },
    [identity.uid]
  );

  const onSendPoolChat = useCallback(async () => {
    if (!chatPool || !identity.ready || !chatDraft.trim() || sendingChat) return;
    setSendingChat(true);
    try {
      await sendPoolMessage(
        chatPool.poolId,
        { uid: identity.uid, displayName: identity.displayName },
        chatDraft
      );
      setChatDraft('');
      hapticSelection();
    } catch (error) {
      setPoolStatusOk(false);
      setPoolStatus(error instanceof Error ? error.message : 'Could not send message.');
    } finally {
      setSendingChat(false);
    }
  }, [chatDraft, chatPool, identity.displayName, identity.ready, identity.uid, sendingChat]);

  const visiblePools = useMemo(() => {
    const q = corridorQuery.trim().toLowerCase();
    return pools.filter((pool) => {
      const meta = parseCommutePoolMeta(pool);
      if (filterMode !== 'all' && meta.vehicleMode !== filterMode) return false;
      if (!q) return true;
      const haystack =
        `${pool.origin} ${pool.destination} ${pool.hostName} ${meta.vehicleModel} ${meta.logoutWindow} ${meta.noteText}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [corridorQuery, filterMode, pools]);

  const hostDisplayName = identity.ready ? formatShortName(identity.displayName) : 'Verified Host';

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Compact Header (matches Home Bento restraint) */}
        <View style={styles.topRow}>
          <View style={styles.topCopy}>
            <Text accessibilityRole="header" style={styles.screenTitle}>
              Pools
            </Text>
            <View style={styles.headerSubRow}>
              <View style={styles.presenceDot} />
              <Text style={styles.headerSubText}>Verified Office Transit · HITEC City</Text>
            </View>
          </View>

          <View style={styles.headerActions}>
            <SosShieldButton compact />
            <SpringPressable
              haptic="light"
              onPress={() => router.push('/profile')}
              accessibilityRole="button"
              accessibilityLabel="Open profile"
            >
              <UserAvatar uri={identity.photoURL} name={identity.displayName} size={36} />
            </SpringPressable>
          </View>
        </View>

        {/* Compact Mode Switcher (Find | Host | Circles) */}
        <SlidingSegmentedControl
          value={activeTab}
          onChange={setActiveTab}
          variant="solid"
          height={46}
          pill
          style={styles.segmentTrack}
          options={[
            {
              id: 'find',
              label: 'Find',
              renderIcon: (active) => (
                <Search
                  size={14}
                  color={active ? theme.color.ctaText : theme.color.textSecondary}
                />
              )
            },
            {
              id: 'host',
              label: 'Host',
              renderIcon: (active) => (
                <CarFront
                  size={14}
                  color={active ? theme.color.ctaText : theme.color.textSecondary}
                />
              )
            },
            {
              id: 'circles',
              label: 'Circles',
              renderIcon: (active) => (
                <Building2
                  size={14}
                  color={active ? theme.color.ctaText : theme.color.textSecondary}
                />
              )
            }
          ]}
        />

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
        {/* TAB 1: FIND A POOL (Compact BlaBlaCar-Style Cards)           */}
        {/* ============================================================ */}
        {activeTab === 'find' ? (
          <>
            {/* Compact Search + Vehicle Icon Filter Strip */}
            <View style={styles.findControls}>
              <View style={styles.searchInputWrap}>
                <Search size={15} color={theme.color.muted} />
                <TextInput
                  value={corridorQuery}
                  onChangeText={setCorridorQuery}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setSearchFocused(false)}
                  placeholder="Search Mindspace, Gachibowli, Madhapur..."
                  placeholderTextColor={theme.color.muted}
                  accessibilityLabel="Filter pools by corridor"
                  style={styles.searchInput}
                />
                {corridorQuery.length > 0 ? (
                  <SpringPressable
                    haptic="selection"
                    onPress={() => setCorridorQuery('')}
                    accessibilityRole="button"
                    accessibilityLabel="Clear search"
                  >
                    <Text style={styles.clearSearchText}>Clear</Text>
                  </SpringPressable>
                ) : null}
              </View>

              {searchFocused || corridorQuery.length > 0 ? (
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
                        haptic="selection"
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
              ) : null}

              <View style={styles.filterCountRow}>
                <View style={styles.vehicleFilterChips}>
                  {(
                    [
                      { id: 'all', label: 'All', Icon: null },
                      { id: 'carpool', label: 'Car', Icon: CarFront },
                      { id: 'scooty_pool', label: 'Scooty', Icon: Bike }
                    ] as const
                  ).map((chip) => {
                    const active = filterMode === chip.id;
                    const Icon = chip.Icon;
                    return (
                      <SpringPressable
                        key={chip.id}
                        haptic="selection"
                        onPress={() => setFilterMode(chip.id)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        style={[styles.vehicleFilterPill, active && styles.vehicleFilterPillActive]}
                      >
                        {Icon ? (
                          <Icon
                            size={14}
                            color={active ? theme.color.primary : theme.color.textSecondary}
                          />
                        ) : null}
                        <Text
                          style={[
                            styles.vehicleFilterText,
                            active && styles.vehicleFilterTextActive
                          ]}
                        >
                          {chip.label}
                        </Text>
                      </SpringPressable>
                    );
                  })}
                </View>

                <Text style={styles.availableCountText}>
                  {loadingPools ? 'Syncing' : `${visiblePools.length} open`}
                </Text>
              </View>
            </View>

            {/* Live Firestore BlaBlaCar-Style Pool Cards */}
            <View style={styles.poolsList}>
              {loadingPools ? (
                <>
                  <View style={styles.skeletonCard} />
                  <View style={styles.skeletonCard} />
                </>
              ) : visiblePools.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Users size={22} color={theme.color.muted} />
                  <Text style={styles.emptyTitle}>
                    {pools.length > 0 && (corridorQuery.trim() || filterMode !== 'all')
                      ? 'No pools match your filter'
                      : 'No live pools match yet'}
                  </Text>
                  <Text style={styles.emptyBody}>
                    {pools.length > 0 && (corridorQuery.trim() || filterMode !== 'all')
                      ? 'Try clearing your search or switching back to all vehicles.'
                      : 'Publish your Hyderabad office route so verified women commuters on your corridor can request a seat.'}
                  </Text>
                  {pools.length > 0 && (corridorQuery.trim() || filterMode !== 'all') ? (
                    <SpringPressable
                      onPress={() => {
                        setCorridorQuery('');
                        setFilterMode('all');
                      }}
                      accessibilityRole="button"
                      style={styles.emptyCta}
                    >
                      <Text style={styles.emptyCtaText}>Clear filters</Text>
                    </SpringPressable>
                  ) : (
                    <SpringPressable
                      onPress={() => setActiveTab('host')}
                      accessibilityRole="button"
                      style={styles.emptyCta}
                    >
                      <Text style={styles.emptyCtaText}>Host a Pool</Text>
                    </SpringPressable>
                  )}
                </View>
              ) : (
                visiblePools.map((pool, index) => {
                  const meta = parseCommutePoolMeta(pool);
                  const isHost = Boolean(identity.uid && pool.hostUid === identity.uid);
                  const alreadyJoined = isHost || isPoolMember(pool.members, identity.uid);
                  const pendingList = pool.pendingRequests ?? [];
                  const hasPendingRequest = Boolean(
                    identity.uid && pendingList.some((req) => req.uid === identity.uid)
                  );
                  const seatsLeft = Math.max(0, pool.seatsTotal - pool.members.length);
                  const isFull = seatsLeft === 0;
                  const todayStatus = todayByPool[pool.poolId] ?? 'riding';
                  const daysLabel =
                    meta.activeDays.length === 5 ? 'Mon–Fri' : meta.activeDays.join(' · ');
                  const activeOpt =
                    TODAY_STATUS_OPTIONS.find((opt) => opt.id === todayStatus) ??
                    TODAY_STATUS_OPTIONS[0]!;
                  const nextTodayStatus = (() => {
                    const idx = TODAY_STATUS_OPTIONS.findIndex((o) => o.id === todayStatus);
                    return TODAY_STATUS_OPTIONS[(idx + 1) % TODAY_STATUS_OPTIONS.length]!;
                  })();

                  return (
                    <FadeIn key={pool.poolId} delay={index * 35}>
                      <View style={styles.matchCard}>
                        {/* 1. BlaBlaCar Top Row: Time + Route Timeline + Price Anchor */}
                        <View style={styles.cardTopGrid}>
                          <View style={styles.cardRouteCol}>
                            <View style={styles.timeBadgeRow}>
                              <Text style={styles.departureClock}>{meta.logoutWindow}</Text>
                              <View style={styles.corridorTagPill}>
                                <Text numberOfLines={1} style={styles.corridorTagText}>
                                  {daysLabel}
                                </Text>
                              </View>
                              {isHost ? (
                                <View style={styles.editPathBtn}>
                                  <Text style={styles.editPathText}>HOST</Text>
                                </View>
                              ) : isDemoPoolId(pool.poolId) ? (
                                <View style={styles.corridorTagPill}>
                                  <Text style={styles.corridorTagText}>DEMO</Text>
                                </View>
                              ) : null}
                            </View>

                            <View style={styles.miniTimeline}>
                              <View style={styles.miniStopRow}>
                                <View style={styles.miniDotOrigin} />
                                <Text numberOfLines={1} style={styles.miniStopText}>
                                  {pool.origin}
                                </Text>
                              </View>
                              <View style={styles.miniConnector} />
                              <View style={styles.miniStopRow}>
                                <View style={styles.miniDotDest} />
                                <Text numberOfLines={1} style={styles.miniStopText}>
                                  {pool.destination}
                                </Text>
                              </View>
                            </View>
                          </View>

                          <View style={styles.cardPriceCol}>
                            <Text style={styles.priceValue}>₹{pool.fareShareInr}</Text>
                            <Text style={styles.priceUnit}>per seat</Text>
                          </View>
                        </View>

                        {/* 2. Host Avatar + Vehicle Model + Visual Seat Dots */}
                        <View style={styles.driverStrip}>
                          <View style={styles.driverLeft}>
                            <View style={styles.hostAvatarWrap}>
                              <UserAvatar
                                uri={pool.hostPhotoURL}
                                name={pool.hostName}
                                size={32}
                              />
                              <View style={styles.avatarVerifiedBadge}>
                                <CheckCircle2 size={10} color={theme.color.safe} />
                              </View>
                            </View>
                            <View style={styles.driverMeta}>
                              <Text numberOfLines={1} style={styles.hostName}>
                                {formatShortName(pool.hostName)}
                              </Text>
                              <View style={styles.vehicleMiniTag}>
                                {meta.vehicleMode === 'scooty_pool' ? (
                                  <Bike size={12} color={theme.color.primary} />
                                ) : (
                                  <CarFront size={12} color={theme.color.primary} />
                                )}
                                <Text numberOfLines={1} style={styles.vehicleMiniText}>
                                  {meta.vehicleModel}
                                </Text>
                              </View>
                            </View>
                          </View>

                          {/* Visual Seat Capacity Dots */}
                          <View style={styles.seatsVisualWrap}>
                            <View style={styles.seatDotsRow}>
                              {Array.from({ length: pool.seatsTotal }).map((_, seatIdx) => {
                                const taken = seatIdx < pool.members.length;
                                return (
                                  <View
                                    key={seatIdx}
                                    style={[
                                      styles.seatDot,
                                      taken ? styles.seatDotTaken : styles.seatDotOpen
                                    ]}
                                  />
                                );
                              })}
                            </View>
                            <Text
                              style={[
                                styles.seatsStatusLabel,
                                isFull && styles.seatsStatusFull
                              ]}
                            >
                              {isFull ? 'Full' : `${seatsLeft} left`}
                            </Text>
                          </View>
                        </View>

                        {/* Host Pending Seat Requests Queue */}
                        {isHost && pendingList.length > 0 ? (
                          <View style={styles.pendingBox}>
                            <Text style={styles.pendingBoxLabel}>
                              SEAT REQUESTS ({pendingList.length})
                            </Text>
                            {pendingList.map((req) => (
                              <View key={req.uid} style={styles.pendingItem}>
                                <UserAvatar uri={req.photoURL} name={req.displayName} size={28} />
                                <View style={styles.pendingItemCopy}>
                                  <Text numberOfLines={1} style={styles.pendingItemName}>
                                    {formatShortName(req.displayName)}
                                  </Text>
                                  <Text style={styles.pendingItemSub}>Verified commuter</Text>
                                </View>
                                <SpringPressable
                                  haptic="light"
                                  disabled={busyActionKey === `decline-${pool.poolId}-${req.uid}`}
                                  onPress={() => void onHostDecision(pool.poolId, req.uid, false)}
                                  accessibilityRole="button"
                                  style={styles.declineSmallBtn}
                                >
                                  <Text style={styles.declineSmallText}>Decline</Text>
                                </SpringPressable>
                                <SpringPressable
                                  haptic="light"
                                  disabled={busyActionKey === `approve-${pool.poolId}-${req.uid}`}
                                  onPress={() => void onHostDecision(pool.poolId, req.uid, true)}
                                  accessibilityRole="button"
                                  style={styles.approveSmallBtn}
                                >
                                  <Text style={styles.approveSmallText}>Approve</Text>
                                </SpringPressable>
                              </View>
                            ))}
                          </View>
                        ) : null}

                        {/* 3. Compact Action Footer */}
                        <View style={styles.cardFooterRow}>
                          {alreadyJoined ? (
                            <>
                              <SpringPressable
                                haptic="selection"
                                onPress={() => {
                                  const prevStatus = todayStatus;
                                  setTodayByPool((prev) => ({
                                    ...prev,
                                    [pool.poolId]: nextTodayStatus.id
                                  }));
                                  if (identity.uid) {
                                    void setPoolDailyStatus(
                                      pool.poolId,
                                      identity.uid,
                                      nextTodayStatus.id
                                    ).catch((err: unknown) => {
                                      setTodayByPool((prev) => ({
                                        ...prev,
                                        [pool.poolId]: prevStatus
                                      }));
                                      setPoolStatusOk(false);
                                      setPoolStatus(
                                        err instanceof Error ? err.message : 'Could not sync status.'
                                      );
                                    });
                                  }
                                }}
                                accessibilityRole="button"
                                accessibilityLabel={`Today status: ${activeOpt.label}. Tap to cycle`}
                                style={[
                                  styles.cycleStatusPill,
                                  todayStatus === 'riding' && styles.cycleStatusRiding
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.cycleStatusText,
                                    todayStatus === 'riding' && styles.cycleStatusTextRiding
                                  ]}
                                >
                                  Today: {activeOpt.label}
                                </Text>
                              </SpringPressable>

                              <View style={styles.joinedActionsRow}>
                                <SpringPressable
                                  haptic="light"
                                  onPress={() => setChatPool(pool)}
                                  accessibilityRole="button"
                                  style={styles.poolChatBtn}
                                >
                                  <MessageCircle size={14} color={theme.color.primary} />
                                  <Text style={styles.poolChatBtnText}>Chat</Text>
                                </SpringPressable>
                                {isHost ? (
                                  <SpringPressable
                                    haptic="light"
                                    disabled={busyActionKey === `complete-${pool.poolId}`}
                                    onPress={() => void onLeaveOrManagePool(pool, 'complete')}
                                    accessibilityRole="button"
                                    style={styles.joinedPill}
                                  >
                                    <CheckCircle2 size={13} color={theme.color.safe} />
                                    <Text style={styles.joinedPillText}>Complete</Text>
                                  </SpringPressable>
                                ) : (
                                  <SpringPressable
                                    haptic="light"
                                    disabled={busyActionKey === `leave-${pool.poolId}`}
                                    onPress={() => void onLeaveOrManagePool(pool, 'leave')}
                                    accessibilityRole="button"
                                    style={styles.withdrawBtn}
                                  >
                                    <Text style={styles.withdrawBtnText}>Leave</Text>
                                  </SpringPressable>
                                )}
                              </View>
                            </>
                          ) : (
                            <>
                              <Text numberOfLines={1} style={styles.landmarkHint}>
                                {meta.noteText || 'Verified corridor pickup'}
                              </Text>

                              {hasPendingRequest ? (
                                <SpringPressable
                                  haptic="light"
                                  disabled={busyActionKey === `withdraw-${pool.poolId}`}
                                  onPress={() => void onWithdrawRequest(pool)}
                                  accessibilityRole="button"
                                  style={styles.withdrawBtn}
                                >
                                  <Text style={styles.withdrawBtnText}>Pending · Withdraw</Text>
                                </SpringPressable>
                              ) : (
                                <SpringPressable
                                  haptic="light"
                                  onPress={() => void onRequestSeat(pool)}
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
                                        ? 'Requesting...'
                                        : 'Request Seat'}
                                  </Text>
                                </SpringPressable>
                              )}
                            </>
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
                      <Text style={styles.vehicleCardTitle}>Car</Text>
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
                      <Text style={styles.vehicleCardTitle}>Scooty</Text>
                      <Text style={styles.vehicleCardSub}>Quick corridor zip</Text>
                    </View>
                    <View style={styles.vehicleSpecTag}>
                      <Text style={styles.vehicleSpecText}>1 Seat</Text>
                    </View>
                  </SpringPressable>
                </View>

                <TextInput
                  value={vehicleModel}
                  onChangeText={setVehicleModel}
                  maxLength={32}
                  placeholder={vehicleMode === 'scooty_pool' ? 'Scooty model (e.g. Activa 6G)' : 'Car model (e.g. White Swift)'}
                  placeholderTextColor={theme.color.muted}
                  accessibilityLabel="Vehicle model"
                  style={styles.vehicleModelInput}
                />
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
                  <UserAvatar
                    uri={identity.photoURL}
                    name={identity.displayName}
                    size={38}
                  />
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
                {poolStatus && !poolStatusOk ? (
                  <View accessibilityRole="alert" style={styles.statusBanner}>
                    <Text style={styles.statusBannerText}>{poolStatus}</Text>
                  </View>
                ) : null}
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

      {/* Co-Rider Pool Group Chat Sheet */}
      <AppleBottomSheet visible={Boolean(chatPool)} onClose={() => setChatPool(null)}>
        <View style={styles.poolChatHeader}>
          <View style={styles.topRow}>
            <View style={styles.topCopy}>
              <Text style={styles.poolChatTitle}>
                {chatPool ? `${chatPool.origin} → ${chatPool.destination}` : 'Pool Chat'}
              </Text>
              <Text style={styles.poolChatSub}>
                Co-riders coordination · {chatPool?.members.length ?? 0} verified members
              </Text>
            </View>
            <SpringPressable
              haptic="light"
              onPress={() => setChatPool(null)}
              accessibilityRole="button"
              accessibilityLabel="Close pool chat"
              style={styles.editPathBtn}
            >
              <Text style={styles.editPathText}>Close</Text>
            </SpringPressable>
          </View>
        </View>

        <ScrollView style={styles.poolChatThread} showsVerticalScrollIndicator={false}>
          {poolMessages.length === 0 ? (
            <Text style={styles.poolChatEmpty}>
              Coordinate pickup gate or departure updates with your verified pool members.
            </Text>
          ) : (
            poolMessages.map((msg) => {
              const mine = msg.senderUid === identity.uid;
              return (
                <View
                  key={msg.messageId}
                  style={[styles.chatBubble, mine ? styles.chatBubbleMine : styles.chatBubblePeer]}
                >
                  {!mine ? <Text style={styles.chatSender}>{msg.senderName}</Text> : null}
                  <Text
                    style={[
                      styles.chatBody,
                      mine ? styles.chatBodyMine : undefined
                    ]}
                  >
                    {msg.body}
                  </Text>
                </View>
              );
            })
          )}
        </ScrollView>

        <View style={styles.chatInputRow}>
          <TextInput
            value={chatDraft}
            onChangeText={setChatDraft}
            maxLength={300}
            returnKeyType="send"
            onSubmitEditing={() => void onSendPoolChat()}
            placeholder="Message pool co-riders..."
            placeholderTextColor={theme.color.muted}
            style={styles.chatInput}
          />
          <SpringPressable
            haptic="light"
            disabled={sendingChat || !chatDraft.trim()}
            onPress={() => void onSendPoolChat()}
            accessibilityRole="button"
            accessibilityLabel="Send pool message"
            style={[
              styles.chatSendBtn,
              (!chatDraft.trim() || sendingChat) && styles.chatSendBtnDisabled
            ]}
          >
            <Send size={16} color={theme.color.textOnAccent} />
          </SpringPressable>
        </View>
      </AppleBottomSheet>
    </SafeAreaView>
  );
}

function createStyles(theme: AppTheme) {
  return StyleSheet.create({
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
  segmentTrack: {
    borderRadius: theme.radius.pill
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
    shadowOpacity: theme.mode === 'light' ? 0.08 : 0,
    shadowRadius: 18,
    elevation: theme.mode === 'light' ? 2 : 0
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
    borderRadius: 14,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 13,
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
    minHeight: 36,
    paddingHorizontal: 13,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6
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
    backgroundColor: theme.color.ctaBg,
    alignItems: 'center',
    justifyContent: 'center'
  },
  emptyCtaText: {
    color: theme.color.ctaText,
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
    shadowOpacity: theme.mode === 'light' ? 0.08 : 0,
    shadowRadius: 18,
    elevation: theme.mode === 'light' ? 2 : 0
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
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: theme.mode === 'light' ? 0.14 : 0,
    shadowRadius: 10,
    elevation: theme.mode === 'light' ? 5 : 0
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
    shadowOpacity: theme.mode === 'light' ? 0.08 : 0,
    shadowRadius: 20,
    elevation: theme.mode === 'light' ? 3 : 0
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
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: theme.mode === 'light' ? 0.08 : 0,
    shadowRadius: 16,
    elevation: theme.mode === 'light' ? 3 : 0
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
    backgroundColor: theme.color.ctaBg,
    alignItems: 'center',
    justifyContent: 'center'
  },
  smallCtaText: {
    color: theme.color.ctaText,
    fontSize: 12,
    fontFamily: theme.font.bold
  },
  pendingBox: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceElevated,
    padding: 12,
    gap: 8
  },
  pendingBoxLabel: {
    color: theme.color.primary,
    fontSize: 10,
    fontFamily: theme.font.bold,
    letterSpacing: 0.7
  },
  pendingItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  pendingItemCopy: {
    flex: 1
  },
  pendingItemName: {
    color: theme.color.ink,
    fontSize: 13,
    fontFamily: theme.font.bold
  },
  pendingItemSub: {
    color: theme.color.textSecondary,
    fontSize: 11
  },
  declineSmallBtn: {
    paddingHorizontal: 10,
    height: 32,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center'
  },
  declineSmallText: {
    color: theme.color.textSecondary,
    fontSize: 11,
    fontFamily: theme.font.semibold
  },
  approveSmallBtn: {
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 999,
    backgroundColor: theme.color.safe,
    alignItems: 'center',
    justifyContent: 'center'
  },
  approveSmallText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontFamily: theme.font.bold
  },
  joinedActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  poolChatBtn: {
    height: 38,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceElevated,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5
  },
  poolChatBtnText: {
    color: theme.color.primary,
    fontSize: 12,
    fontFamily: theme.font.bold
  },
  withdrawBtn: {
    height: 38,
    paddingHorizontal: 13,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center'
  },
  withdrawBtnText: {
    color: theme.color.textSecondary,
    fontSize: 12,
    fontFamily: theme.font.semibold
  },
  poolChatHeader: {
    gap: 2
  },
  poolChatTitle: {
    color: theme.color.ink,
    fontSize: 16,
    fontFamily: theme.font.bold
  },
  poolChatSub: {
    color: theme.color.textSecondary,
    fontSize: 12
  },
  poolChatThread: {
    maxHeight: 220
  },
  poolChatEmpty: {
    color: theme.color.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    paddingVertical: 14
  },
  chatBubble: {
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 8,
    maxWidth: '84%'
  },
  chatBubbleMine: {
    alignSelf: 'flex-end',
    backgroundColor: theme.color.primary
  },
  chatBubblePeer: {
    alignSelf: 'flex-start',
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border
  },
  chatSender: {
    color: theme.color.primary,
    fontSize: 10,
    fontFamily: theme.font.bold,
    marginBottom: 2
  },
  chatBody: {
    color: theme.color.ink,
    fontSize: 13,
    lineHeight: 18
  },
  chatBodyMine: {
    color: theme.color.textOnAccent
  },
  chatInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  chatInput: {
    flex: 1,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceRaised,
    paddingHorizontal: 12,
    color: theme.color.ink,
    fontSize: 13
  },
  chatSendBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: theme.color.primary,
    alignItems: 'center',
    justifyContent: 'center'
  },
  chatSendBtnDisabled: {
    opacity: 0.45
  },
  headerSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2
  },
  headerSubText: {
    color: theme.color.textSecondary,
    fontSize: 12
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  findControls: {
    gap: 10
  },
  clearSearchText: {
    color: theme.color.primary,
    fontSize: 12,
    fontFamily: theme.font.semibold
  },
  filterCountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8
  },
  vehicleFilterChips: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7
  },
  availableCountText: {
    color: theme.color.textSecondary,
    fontSize: 12,
    fontFamily: theme.font.semibold,
    fontVariant: ['tabular-nums']
  },
  cardTopGrid: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12
  },
  cardRouteCol: {
    flex: 1,
    gap: 8
  },
  timeBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  departureClock: {
    color: theme.color.ink,
    fontSize: 15,
    fontFamily: theme.font.bold,
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.2
  },
  miniTimeline: {
    gap: 2
  },
  miniStopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  miniDotOrigin: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: theme.color.ink
  },
  miniDotDest: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: theme.color.terracotta
  },
  miniConnector: {
    width: 1.5,
    height: 11,
    backgroundColor: theme.color.borderDark,
    marginLeft: 2.75
  },
  miniStopText: {
    color: theme.color.ink,
    fontSize: 13,
    fontFamily: theme.font.semibold,
    flex: 1
  },
  cardPriceCol: {
    alignItems: 'flex-end'
  },
  driverStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    paddingBottom: 2,
    borderTopWidth: 1,
    borderTopColor: theme.color.borderSubtle,
    gap: 10
  },
  driverLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    flex: 1
  },
  driverMeta: {
    flex: 1,
    gap: 2
  },
  vehicleMiniTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5
  },
  vehicleMiniText: {
    color: theme.color.textSecondary,
    fontSize: 12,
    fontFamily: theme.font.semibold
  },
  seatsVisualWrap: {
    alignItems: 'flex-end',
    gap: 3
  },
  seatDotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4
  },
  seatDot: {
    width: 8,
    height: 8,
    borderRadius: 4
  },
  seatDotTaken: {
    backgroundColor: theme.color.primary
  },
  seatDotOpen: {
    borderWidth: 1.5,
    borderColor: theme.color.safe,
    backgroundColor: theme.color.safeSoft
  },
  seatsStatusLabel: {
    color: theme.color.safe,
    fontSize: 11,
    fontFamily: theme.font.bold,
    fontVariant: ['tabular-nums']
  },
  seatsStatusFull: {
    color: theme.color.muted
  },
  cycleStatusPill: {
    height: 34,
    paddingHorizontal: 11,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center'
  },
  cycleStatusRiding: {
    borderColor: theme.color.safeBorder,
    backgroundColor: theme.color.safeSoft
  },
  cycleStatusText: {
    color: theme.color.textSecondary,
    fontSize: 11,
    fontFamily: theme.font.semibold
  },
  cycleStatusTextRiding: {
    color: theme.color.safe,
    fontFamily: theme.font.bold
  },
  landmarkHint: {
    flex: 1,
    color: theme.color.textSecondary,
    fontSize: 12
  },
  vehicleModelInput: {
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceRaised,
    paddingHorizontal: 13,
    color: theme.color.ink,
    fontSize: 13,
    marginTop: 4
  },
  pressed: { opacity: 0.85 }
  });
}
