import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextStyle
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import {
  ArrowUpDown,
  CalendarClock,
  Check,
  Clock3,
  MapPin,
  RefreshCw,
  Send,
  ShieldCheck,
  X
} from 'lucide-react-native';
import {
  ApiErrorResponseSchema,
  ScheduledRideCancellationResponseSchema,
  ScheduledRideListResponseSchema,
  ScheduledRideRequestSchema,
  ScheduledRideResponseSchema,
  type ScheduledRideListResponse
} from '@herway/shared';
import { getFreshFirebaseIdToken } from '../src/auth/firebaseClient';
import { getApiUrl } from '../src/config/apiUrl';
import { useTheme } from '../src/context/ThemeContext';
import type { AppTheme } from '../src/theme';
import { ScreenHeader } from '../src/components/ScreenHeader';
import { SpringPressable } from '../src/components/SpringPressable';
import { VehicleShowcase } from '../src/components/VehicleShowcase';
import { hapticLight, hapticSelection, hapticSuccess } from '../src/lib/haptics';
import {
  formatHumanSchedule,
  formatLocalDateTime,
  getSchedulePresets,
  mapRideOptionToScheduleCategory,
  parseLocalDateTime,
  SCHEDULE_CATEGORIES,
  SCHEDULE_QUICK_HUBS,
  shiftLocalDateTime,
  validateScheduleAddresses,
  validateScheduleWindow,
  type ScheduledRideCategory
} from '../src/domain/scheduledRide';

const WEB_INPUT_RESET: TextStyle | undefined =
  Platform.OS === 'web'
    ? ({ outlineStyle: 'none', outlineWidth: 0 } as unknown as TextStyle)
    : undefined;

function createIdempotencyKey(): string {
  return `schedule-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export default function ScheduleRideScreen() {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const params = useLocalSearchParams<{
    pickup?: string;
    dropoff?: string;
    destination?: string;
    rideOption?: string;
  }>();

  const [pickup, setPickup] = useState(() =>
    typeof params.pickup === 'string' ? params.pickup : ''
  );
  const [dropoff, setDropoff] = useState(() => {
    if (typeof params.destination === 'string') return params.destination;
    if (typeof params.dropoff === 'string') return params.dropoff;
    return '';
  });
  const [rideCategory, setRideCategory] = useState<ScheduledRideCategory>(() =>
    mapRideOptionToScheduleCategory(
      typeof params.rideOption === 'string' ? params.rideOption : undefined
    )
  );
  const [scheduledAt, setScheduledAt] = useState(() =>
    formatLocalDateTime(new Date(Date.now() + 2 * 60 * 60 * 1000))
  );
  const [focusedField, setFocusedField] = useState<'pickup' | 'dropoff' | 'time' | null>(null);
  const [locationUseConsent, setLocationUseConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [statusTone, setStatusTone] = useState<'info' | 'error' | 'success'>('info');
  const [status, setStatus] = useState('');
  const [requestKey, setRequestKey] = useState(createIdempotencyKey);
  const [cancellationKeys, setCancellationKeys] = useState<Record<string, string>>({});
  const [requests, setRequests] = useState<ScheduledRideListResponse['requests']>([]);
  const [loadingRequests, setLoadingRequests] = useState(true);
  const [historyError, setHistoryError] = useState('');

  const presets = useMemo(() => getSchedulePresets(), []);
  const parsedIso = useMemo(() => parseLocalDateTime(scheduledAt), [scheduledAt]);
  const timeValidation = useMemo(
    () => (parsedIso ? validateScheduleWindow(parsedIso) : null),
    [parsedIso]
  );
  const humanSchedule = useMemo(
    () => (parsedIso ? formatHumanSchedule(parsedIso) : 'Enter YYYY-MM-DD HH:mm'),
    [parsedIso]
  );
  const activeCategoryMeta = useMemo(
    () => SCHEDULE_CATEGORIES.find((c) => c.id === rideCategory) ?? SCHEDULE_CATEGORIES[0]!,
    [rideCategory]
  );

  const loadRequests = useCallback(async () => {
    setLoadingRequests(true);
    setHistoryError('');
    try {
      const token = await getFreshFirebaseIdToken();
      if (!token) {
        setRequests([]);
        setHistoryError('Sign in to view or sync your saved scheduled requests.');
        return;
      }
      const response = await fetch(`${getApiUrl()}/api/v1/scheduled-rides/requests`, {
        headers: { authorization: `Bearer ${token}` }
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        if (response.status === 401) {
          throw new Error('Your session expired. Sign in again to refresh requests.');
        }
        if (response.status === 503) {
          throw new Error('Scheduled ride service is temporarily offline in this environment.');
        }
        throw new Error('Scheduled requests could not be loaded. Check your connection and retry.');
      }
      const parsed = ScheduledRideListResponseSchema.safeParse(body);
      if (!parsed.success) {
        throw new Error('Server returned an unexpected schedule list format.');
      }
      setRequests(parsed.data.requests);
    } catch (err) {
      setHistoryError(
        err instanceof Error
          ? err.message
          : 'Scheduled requests could not be loaded. Check your connection and retry.'
      );
    } finally {
      setLoadingRequests(false);
    }
  }, []);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const handleQuickHub = (hub: string) => {
    hapticSelection();
    if (focusedField === 'pickup') {
      setPickup(hub);
      return;
    }
    if (focusedField === 'dropoff') {
      setDropoff(hub);
      return;
    }
    if (pickup.trim().length === 0) {
      setPickup(hub);
    } else {
      setDropoff(hub);
    }
  };

  const handleSwapAddresses = () => {
    if (!pickup.trim() && !dropoff.trim()) return;
    hapticLight();
    const prevPickup = pickup;
    setPickup(dropoff);
    setDropoff(prevPickup);
  };

  const submitRequest = async () => {
    if (submitting) return;
    const addressError = validateScheduleAddresses(pickup, dropoff);
    if (addressError) {
      setStatusTone('error');
      setStatus(addressError);
      return;
    }

    const isoScheduledAt = parseLocalDateTime(scheduledAt);
    if (!isoScheduledAt) {
      setStatusTone('error');
      setStatus('Enter a valid local date and time, such as 2026-12-06 09:30.');
      return;
    }

    const windowCheck = validateScheduleWindow(isoScheduledAt);
    if (!windowCheck.ok) {
      setStatusTone('error');
      setStatus(windowCheck.message);
      return;
    }

    if (!locationUseConsent) {
      setStatusTone('error');
      setStatus('Confirm address use consent above before saving your scheduled request.');
      return;
    }

    const parsed = ScheduledRideRequestSchema.safeParse({
      pickup: pickup.trim(),
      dropoff: dropoff.trim(),
      rideCategory,
      scheduledAt: isoScheduledAt,
      locationUseConsent: true,
      womenCaptainOnly: true
    });
    if (!parsed.success) {
      setStatusTone('error');
      setStatus('Enter valid pickup and destination addresses (5 to 240 characters each).');
      return;
    }

    setSubmitting(true);
    setStatus('');
    try {
      const token = await getFreshFirebaseIdToken();
      if (!token) {
        setStatusTone('error');
        setStatus('Sign in before requesting a scheduled ride.');
        return;
      }
      const response = await fetch(`${getApiUrl()}/api/v1/scheduled-rides/requests`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          'idempotency-key': requestKey
        },
        body: JSON.stringify(parsed.data)
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setStatusTone('error');
        const error = ApiErrorResponseSchema.safeParse(body);
        if (
          error.success &&
          ['SCHEDULE_TOO_SOON', 'SCHEDULE_TOO_FAR'].includes(error.data.error.code)
        ) {
          setStatus('Choose a time at least 30 minutes from now and within the next 30 days.');
        } else if (error.success && error.data.error.code === 'ROUTE_DISTANCE_UNAVAILABLE') {
          setStatus(
            'Route fare service (Google Routes) is not configured or temporarily unavailable. Your request was not submitted.'
          );
        } else if (error.success && error.data.error.code === 'AUTH_UNAVAILABLE') {
          setStatus(
            'Backend verification services are unavailable right now. Your request was not submitted.'
          );
        } else if (response.status === 401) {
          setStatus('Your session expired. Sign in again to save this scheduled request.');
        } else if (response.status === 429) {
          setStatus('Too many schedule requests right now. Wait a moment and retry.');
        } else if (response.status === 503) {
          setStatus(
            'A required service is unavailable. Your request was not submitted; please retry later.'
          );
        } else {
          setStatus(
            'We could not submit the request. It is not booked; check your connection and retry.'
          );
        }
        return;
      }
      const result = ScheduledRideResponseSchema.safeParse(body);
      if (!result.success) {
        setStatusTone('error');
        setStatus(
          'The server response was incomplete. Check your scheduled requests before retrying.'
        );
        return;
      }
      hapticSuccess();
      setStatusTone('success');
      setStatus(
        `Request saved · ₹${result.data.estimatedFareInr.toFixed(2)} estimate (${result.data.distanceKm.toFixed(1)} km). This app cannot confirm or dispatch a captain yet.`
      );
      setRequestKey(createIdempotencyKey());
      await loadRequests();
    } catch {
      setStatusTone('error');
      setStatus('Network error. Your request was not confirmed; retry safely when connected.');
    } finally {
      setSubmitting(false);
    }
  };

  const executeCancelRequest = async (requestId: string) => {
    setSubmitting(true);
    setStatus('');
    const cancellationKey = cancellationKeys[requestId] ?? createIdempotencyKey();
    setCancellationKeys((current) => ({ ...current, [requestId]: cancellationKey }));
    try {
      const token = await getFreshFirebaseIdToken();
      if (!token) {
        setStatusTone('error');
        setStatus('Sign in again to cancel this request.');
        return;
      }
      const response = await fetch(
        `${getApiUrl()}/api/v1/scheduled-rides/requests/${encodeURIComponent(requestId)}/cancel`,
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${token}`,
            'idempotency-key': cancellationKey
          }
        }
      );
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setStatusTone('error');
        setStatus(
          'We could not confirm cancellation. Refresh your scheduled requests before retrying.'
        );
        return;
      }
      const result = ScheduledRideCancellationResponseSchema.safeParse(body);
      if (!result.success) {
        setStatusTone('error');
        setStatus('The cancellation response was incomplete. Refresh your scheduled requests.');
        return;
      }
      setCancellationKeys((current) => {
        const next = { ...current };
        delete next[requestId];
        return next;
      });
      hapticLight();
      setStatusTone('info');
      setStatus('Your unconfirmed scheduled ride request was cancelled.');
      await loadRequests();
    } catch {
      setStatusTone('error');
      setStatus(
        'Network error. Cancellation was not confirmed; check request status before retrying.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const confirmCancelRequest = (requestId: string) => {
    if (submitting) return;
    if (Platform.OS === 'web') {
      const confirmed =
        typeof window !== 'undefined'
          ? window.confirm('Cancel this scheduled ride request? No fee applies.')
          : true;
      if (confirmed) void executeCancelRequest(requestId);
      return;
    }
    Alert.alert('Cancel scheduled request?', 'No fee applies to unconfirmed scheduled requests.', [
      { text: 'Keep request', style: 'cancel' },
      {
        text: 'Cancel request',
        style: 'destructive',
        onPress: () => void executeCancelRequest(requestId)
      }
    ]);
  };

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <ScreenHeader badge="RESERVE AHEAD" tone="brand" />

          <View style={styles.heroRow}>
            <View
              style={[
                styles.heroIconWrap,
                {
                  backgroundColor: theme.color.surfaceElevated,
                  borderColor: theme.color.border
                }
              ]}
            >
              <CalendarClock size={22} color={theme.color.ink} />
            </View>
            <View style={styles.heroCopy}>
              <Text accessibilityRole="header" style={styles.title}>
                Schedule a ride
              </Text>
              <Text style={styles.subtitle}>
                Reserve 30 min to 30 days ahead · Women Captains only
              </Text>
            </View>
          </View>

          {/* Route Card */}
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.color.surfaceRaised,
                borderColor: theme.color.border,
                borderTopColor: theme.color.glassSpecular
              }
            ]}
          >
            <View style={styles.fieldHeadRow}>
              <Text style={styles.fieldLabel}>PICKUP ADDRESS</Text>
              {pickup.length > 0 ? (
                <SpringPressable
                  onPress={() => setPickup('')}
                  accessibilityRole="button"
                  accessibilityLabel="Clear pickup address"
                  style={styles.clearLink}
                >
                  <X size={13} color={theme.color.muted} />
                  <Text style={styles.clearLinkText}>Clear</Text>
                </SpringPressable>
              ) : null}
            </View>
            <View
              style={[
                styles.inputShell,
                {
                  borderColor:
                    focusedField === 'pickup' ? theme.color.indigo : theme.color.border,
                  backgroundColor: theme.color.surfaceElevated
                }
              ]}
            >
              <View style={[styles.dot, { backgroundColor: theme.color.safe }]} />
              <TextInput
                value={pickup}
                onChangeText={setPickup}
                onFocus={() => setFocusedField('pickup')}
                onBlur={() => setFocusedField((prev) => (prev === 'pickup' ? null : prev))}
                placeholder="Building, gate, or street in Hyderabad"
                accessibilityLabel="Pickup address"
                maxLength={240}
                autoCapitalize="words"
                style={[styles.inputInner, WEB_INPUT_RESET]}
                placeholderTextColor={theme.color.muted}
              />
            </View>

            <View style={styles.swapRow}>
              <View style={styles.swapDivider} />
              <SpringPressable
                onPress={handleSwapAddresses}
                accessibilityRole="button"
                accessibilityLabel="Swap pickup and destination addresses"
                style={[
                  styles.swapBtn,
                  {
                    backgroundColor: theme.color.surfaceElevated,
                    borderColor: theme.color.border
                  }
                ]}
              >
                <ArrowUpDown size={14} color={theme.color.textSecondary} />
                <Text style={styles.swapText}>Swap</Text>
              </SpringPressable>
              <View style={styles.swapDivider} />
            </View>

            <View style={styles.fieldHeadRow}>
              <Text style={styles.fieldLabel}>DESTINATION</Text>
              {dropoff.length > 0 ? (
                <SpringPressable
                  onPress={() => setDropoff('')}
                  accessibilityRole="button"
                  accessibilityLabel="Clear destination address"
                  style={styles.clearLink}
                >
                  <X size={13} color={theme.color.muted} />
                  <Text style={styles.clearLinkText}>Clear</Text>
                </SpringPressable>
              ) : null}
            </View>
            <View
              style={[
                styles.inputShell,
                {
                  borderColor:
                    focusedField === 'dropoff' ? theme.color.indigo : theme.color.border,
                  backgroundColor: theme.color.surfaceElevated
                }
              ]}
            >
              <View style={[styles.dot, { backgroundColor: theme.color.champagne }]} />
              <TextInput
                value={dropoff}
                onChangeText={setDropoff}
                onFocus={() => setFocusedField('dropoff')}
                onBlur={() => setFocusedField((prev) => (prev === 'dropoff' ? null : prev))}
                placeholder="Where are you heading?"
                accessibilityLabel="Destination address"
                maxLength={240}
                autoCapitalize="words"
                style={[styles.inputInner, WEB_INPUT_RESET]}
                placeholderTextColor={theme.color.muted}
              />
            </View>

            {/* Quick Hyderabad Corridors */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.hubsRow}
            >
              {SCHEDULE_QUICK_HUBS.map((hub) => (
                <SpringPressable
                  key={hub}
                  onPress={() => handleQuickHub(hub)}
                  accessibilityRole="button"
                  style={[
                    styles.hubChip,
                    {
                      backgroundColor: theme.color.surface,
                      borderColor: theme.color.border
                    }
                  ]}
                >
                  <MapPin size={11} color={theme.color.textSecondary} />
                  <Text style={styles.hubChipText}>{hub.split(',')[0]}</Text>
                </SpringPressable>
              ))}
            </ScrollView>
          </View>

          {/* Date & Time Card */}
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.color.surfaceRaised,
                borderColor: theme.color.border,
                borderTopColor: theme.color.glassSpecular
              }
            ]}
          >
            <View style={styles.fieldHeadRow}>
              <Text style={styles.fieldLabel}>PICKUP DATE & LOCAL TIME</Text>
              <View style={styles.windowBadge}>
                <Clock3
                  size={12}
                  color={timeValidation?.ok ? theme.color.safe : theme.color.warning}
                />
                <Text
                  style={[
                    styles.windowBadgeText,
                    {
                      color: timeValidation?.ok ? theme.color.safe : theme.color.warning
                    }
                  ]}
                >
                  {timeValidation?.ok
                    ? 'Ready'
                    : parsedIso
                      ? timeValidation?.reason === 'too_far'
                        ? '> 30 days'
                        : '< 30 min'
                      : 'Check format'}
                </Text>
              </View>
            </View>

            <Text style={styles.humanTimePreview}>{humanSchedule}</Text>

            <View
              style={[
                styles.inputShell,
                {
                  borderColor: focusedField === 'time' ? theme.color.indigo : theme.color.border,
                  backgroundColor: theme.color.surfaceElevated
                }
              ]}
            >
              <TextInput
                value={scheduledAt}
                onChangeText={setScheduledAt}
                onFocus={() => setFocusedField('time')}
                onBlur={() => setFocusedField((prev) => (prev === 'time' ? null : prev))}
                placeholder="YYYY-MM-DD HH:mm"
                accessibilityLabel="Pickup date and time"
                autoCapitalize="none"
                style={[styles.inputInner, styles.tabularText, WEB_INPUT_RESET]}
                placeholderTextColor={theme.color.muted}
              />
            </View>

            {timeValidation && !timeValidation.ok ? (
              <Text style={styles.inlineWarn}>{timeValidation.message}</Text>
            ) : null}

            {/* Quick Presets */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.presetsRow}
            >
              {presets.map((preset) => {
                const active = scheduledAt.trim() === preset.value;
                return (
                  <SpringPressable
                    key={preset.id}
                    haptic="selection"
                    onPress={() => setScheduledAt(preset.value)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={[
                      styles.presetChip,
                      {
                        backgroundColor: active ? theme.color.ctaBg : theme.color.surfaceElevated,
                        borderColor: active ? theme.color.ctaBg : theme.color.border
                      }
                    ]}
                  >
                    <Text
                      style={[
                        styles.presetText,
                        { color: active ? theme.color.ctaText : theme.color.ink }
                      ]}
                    >
                      {preset.label}
                    </Text>
                  </SpringPressable>
                );
              })}
            </ScrollView>

            {/* Fine-tune steppers so mobile users never have to type dates manually */}
            <View style={styles.stepperRow}>
              {[
                { label: '-30 min', delta: -30 },
                { label: '+30 min', delta: 30 },
                { label: '+1 day', delta: 24 * 60 }
              ].map((step) => (
                <SpringPressable
                  key={step.label}
                  haptic="selection"
                  onPress={() => setScheduledAt((cur) => shiftLocalDateTime(cur, step.delta))}
                  accessibilityRole="button"
                  style={[
                    styles.stepChip,
                    {
                      backgroundColor: theme.color.surface,
                      borderColor: theme.color.border
                    }
                  ]}
                >
                  <Text style={styles.stepChipText}>{step.label}</Text>
                </SpringPressable>
              ))}
            </View>
          </View>

          {/* Vehicle Tier Selector + Car Preview */}
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.color.surfaceRaised,
                borderColor: theme.color.border,
                borderTopColor: theme.color.glassSpecular
              }
            ]}
          >
            <Text style={styles.fieldLabel}>PREFERRED VEHICLE TIER</Text>
            <View style={styles.categoryPreviewRow}>
              <VehicleShowcase
                variant="thumbnail"
                optionId={activeCategoryMeta.visualOptionId}
                active
              />
              <View style={styles.categorySummaryCopy}>
                <Text style={styles.categoryTitle}>{activeCategoryMeta.label}</Text>
                <Text style={styles.categorySub}>
                  {activeCategoryMeta.sublabel} · ₹11/km transparent estimate
                </Text>
              </View>
            </View>

            <View style={styles.categoryPillsRow}>
              {SCHEDULE_CATEGORIES.map((item) => {
                const active = item.id === rideCategory;
                return (
                  <SpringPressable
                    key={item.id}
                    haptic="selection"
                    onPress={() => setRideCategory(item.id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={[
                      styles.catPill,
                      {
                        backgroundColor: active ? theme.color.ctaBg : theme.color.surfaceElevated,
                        borderColor: active ? theme.color.ctaBg : theme.color.border
                      }
                    ]}
                  >
                    <Text
                      style={[
                        styles.catPillText,
                        { color: active ? theme.color.ctaText : theme.color.textSecondary }
                      ]}
                    >
                      {item.label}
                    </Text>
                  </SpringPressable>
                );
              })}
            </View>
          </View>

          {/* Women Captain Safety Guarantee */}
          <View
            style={[
              styles.policyCard,
              {
                backgroundColor: theme.color.surfaceRaised,
                borderColor: theme.color.safeBorder
              }
            ]}
          >
            <ShieldCheck size={20} color={theme.color.safe} />
            <View style={styles.policyCopy}>
              <Text style={styles.policyTitle}>Women captain only · Non-negotiable</Text>
              <Text style={styles.policyDetail}>
                This request will never auto-relax to non-verified drivers. This release stores your
                schedule intent without dispatching or charging until operator confirmation launches.
              </Text>
            </View>
          </View>

          <SpringPressable
            onPress={() => {
              hapticSelection();
              setLocationUseConsent((value) => !value);
            }}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: locationUseConsent }}
            style={styles.consentRow}
          >
            <View
              style={[
                styles.checkbox,
                {
                  borderColor: locationUseConsent ? theme.color.ctaBg : theme.color.muted,
                  backgroundColor: locationUseConsent ? theme.color.ctaBg : 'transparent'
                }
              ]}
            >
              {locationUseConsent ? <Check size={14} color={theme.color.ctaText} /> : null}
            </View>
            <Text style={styles.consentText}>
              I agree to save these addresses to estimate road distance at ₹11/km (does not enable
              background live GPS tracking).
            </Text>
          </SpringPressable>

          <SpringPressable
            onPress={() => void submitRequest()}
            disabled={submitting}
            accessibilityRole="button"
            style={[
              styles.submitBtn,
              { backgroundColor: theme.color.ctaBg },
              submitting && styles.submitBtnDisabled
            ]}
          >
            {submitting ? (
              <ActivityIndicator color={theme.color.ctaText} />
            ) : (
              <Send size={17} color={theme.color.ctaText} />
            )}
            <Text style={[styles.submitBtnText, { color: theme.color.ctaText }]}>
              {submitting ? 'Saving request...' : 'Save scheduled request'}
            </Text>
          </SpringPressable>

          {status ? (
            <View
              style={[
                styles.statusBox,
                {
                  backgroundColor:
                    statusTone === 'success'
                      ? theme.color.safeSoft
                      : statusTone === 'error'
                        ? theme.color.sosSoft
                        : theme.color.surfaceRaised,
                  borderColor:
                    statusTone === 'success'
                      ? theme.color.safeBorder
                      : statusTone === 'error'
                        ? theme.color.sosBorder
                        : theme.color.border
                }
              ]}
            >
              <Text
                accessibilityRole="alert"
                style={[
                  styles.statusAlert,
                  {
                    color:
                      statusTone === 'success'
                        ? theme.color.safe
                        : statusTone === 'error'
                          ? theme.color.sosSubtext
                          : theme.color.ink
                  }
                ]}
              >
                {status}
              </Text>
            </View>
          ) : null}

          {/* History Section */}
          <View style={styles.historySection}>
            <View style={styles.historyHeaderRow}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>
                Your scheduled requests
              </Text>
              <SpringPressable
                onPress={() => void loadRequests()}
                disabled={loadingRequests}
                accessibilityRole="button"
                accessibilityLabel="Refresh scheduled requests"
                style={[
                  styles.refreshBtn,
                  {
                    backgroundColor: theme.color.surfaceRaised,
                    borderColor: theme.color.border
                  }
                ]}
              >
                <RefreshCw size={13} color={theme.color.textSecondary} />
                <Text style={styles.refreshBtnText}>Refresh</Text>
              </SpringPressable>
            </View>

            {loadingRequests ? (
              <ActivityIndicator
                accessibilityLabel="Loading scheduled requests"
                color={theme.color.ink}
                style={styles.historyLoader}
              />
            ) : historyError ? (
              <View
                style={[
                  styles.emptyBox,
                  {
                    backgroundColor: theme.color.surfaceRaised,
                    borderColor: theme.color.border
                  }
                ]}
              >
                <Text accessibilityRole="alert" style={styles.historyErrorText}>
                  {historyError}
                </Text>
                <SpringPressable
                  onPress={() => void loadRequests()}
                  accessibilityRole="button"
                  style={[styles.retryPill, { backgroundColor: theme.color.ctaBg }]}
                >
                  <Text style={[styles.retryText, { color: theme.color.ctaText }]}>Retry</Text>
                </SpringPressable>
              </View>
            ) : requests.length === 0 ? (
              <View
                style={[
                  styles.emptyBox,
                  {
                    backgroundColor: theme.color.surfaceRaised,
                    borderColor: theme.color.border
                  }
                ]}
              >
                <Text style={styles.emptyHistory}>
                  No saved scheduled requests yet. Pick a route and time above to save one.
                </Text>
              </View>
            ) : (
              requests.map((rideRequest) => (
                <View key={rideRequest.requestId} style={styles.requestCard}>
                  <Text style={styles.reqPickup}>{rideRequest.pickup}</Text>
                  <Text style={styles.reqDropoff}>to {rideRequest.dropoff}</Text>
                  <Text style={styles.reqMeta}>
                    {new Date(rideRequest.scheduledAt).toLocaleString()} · ₹
                    {rideRequest.estimatedFareInr.toFixed(2)} estimate
                  </Text>
                  <View style={styles.reqFooter}>
                    <View
                      style={[
                        styles.reqBadgePill,
                        {
                          backgroundColor:
                            rideRequest.status === 'CANCELLED'
                              ? theme.color.surfaceElevated
                              : theme.color.safeSoft
                        }
                      ]}
                    >
                      <Text
                        style={[
                          styles.reqBadge,
                          {
                            color:
                              rideRequest.status === 'CANCELLED'
                                ? theme.color.muted
                                : theme.color.safe
                          }
                        ]}
                      >
                        {rideRequest.status === 'CANCELLED' ? 'CANCELLED' : 'SAVED · UNCONFIRMED'}
                      </Text>
                    </View>
                    {rideRequest.status === 'AWAITING_OPERATOR_CONFIRMATION' ? (
                      <SpringPressable
                        onPress={() => confirmCancelRequest(rideRequest.requestId)}
                        disabled={submitting}
                        accessibilityRole="button"
                        style={styles.cancelReqBtn}
                      >
                        <Text style={styles.cancelReqText}>Cancel request</Text>
                      </SpringPressable>
                    ) : null}
                  </View>
                </View>
              ))
            )}
          </View>

          <View style={styles.disclaimerRow}>
            <MapPin size={14} color={theme.color.muted} />
            <Text style={styles.disclaimerText}>
              No captain is contacted, live GPS starts, or payment is charged until live scheduling
              launches.
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function createStyles(theme: AppTheme) {
  return StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: theme.color.surface
    },
    flex: {
      flex: 1
    },
    scroll: {
      flex: 1,
      width: '100%'
    },
    content: {
      width: '100%',
      paddingHorizontal: 18,
      paddingTop: 14,
      paddingBottom: 44
    },
    heroRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      marginTop: 18,
      marginBottom: 16
    },
    heroIconWrap: {
      width: 46,
      height: 46,
      borderRadius: 15,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0
    },
    heroCopy: {
      flex: 1,
      minWidth: 0
    },
    title: {
      color: theme.color.ink,
      fontSize: 26,
      lineHeight: 31,
      letterSpacing: -0.5,
      fontFamily: theme.font.bold
    },
    subtitle: {
      color: theme.color.textSecondary,
      fontSize: 13,
      lineHeight: 18,
      fontFamily: theme.font.regular,
      marginTop: 2
    },
    card: {
      borderRadius: 20,
      borderWidth: 1,
      padding: 15,
      marginBottom: 12
    },
    fieldHeadRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 6
    },
    fieldLabel: {
      color: theme.color.muted,
      fontSize: 10.5,
      fontFamily: theme.font.bold,
      letterSpacing: 0.7
    },
    clearLink: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      paddingVertical: 2,
      paddingHorizontal: 4
    },
    clearLinkText: {
      color: theme.color.muted,
      fontSize: 11.5,
      fontFamily: theme.font.semibold
    },
    inputShell: {
      minHeight: 48,
      borderRadius: 14,
      borderWidth: 1.5,
      paddingHorizontal: 12,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10
    },
    dot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      flexShrink: 0
    },
    inputInner: {
      flex: 1,
      minWidth: 0,
      color: theme.color.ink,
      fontSize: 14,
      fontFamily: theme.font.regular,
      paddingVertical: 10
    },
    tabularText: {
      fontVariant: ['tabular-nums']
    },
    swapRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginVertical: 10
    },
    swapDivider: {
      flex: 1,
      height: 1,
      backgroundColor: theme.color.borderSubtle
    },
    swapBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      borderRadius: 999,
      borderWidth: 1,
      paddingHorizontal: 11,
      paddingVertical: 5
    },
    swapText: {
      color: theme.color.textSecondary,
      fontSize: 11.5,
      fontFamily: theme.font.semibold
    },
    hubsRow: {
      gap: 7,
      marginTop: 12
    },
    hubChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      borderRadius: 999,
      borderWidth: 1,
      paddingHorizontal: 10,
      paddingVertical: 6
    },
    hubChipText: {
      color: theme.color.textSecondary,
      fontSize: 11.5,
      fontFamily: theme.font.semibold
    },
    windowBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4
    },
    windowBadgeText: {
      fontSize: 11,
      fontFamily: theme.font.bold
    },
    humanTimePreview: {
      color: theme.color.ink,
      fontSize: 15,
      fontFamily: theme.font.bold,
      letterSpacing: -0.2,
      marginBottom: 8
    },
    inlineWarn: {
      color: theme.color.warning,
      fontSize: 12,
      fontFamily: theme.font.semibold,
      marginTop: 6
    },
    presetsRow: {
      gap: 7,
      marginTop: 11
    },
    presetChip: {
      minHeight: 34,
      paddingHorizontal: 12,
      borderRadius: 999,
      borderWidth: 1,
      justifyContent: 'center'
    },
    presetText: {
      fontSize: 12,
      fontFamily: theme.font.semibold
    },
    stepperRow: {
      flexDirection: 'row',
      gap: 8,
      marginTop: 10
    },
    stepChip: {
      flex: 1,
      minHeight: 36,
      borderRadius: 11,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center'
    },
    stepChipText: {
      color: theme.color.textSecondary,
      fontSize: 12,
      fontFamily: theme.font.semibold
    },
    categoryPreviewRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      marginTop: 8,
      marginBottom: 12
    },
    categorySummaryCopy: {
      flex: 1,
      minWidth: 0
    },
    categoryTitle: {
      color: theme.color.ink,
      fontSize: 15,
      fontFamily: theme.font.bold
    },
    categorySub: {
      color: theme.color.textSecondary,
      fontSize: 12,
      fontFamily: theme.font.regular,
      marginTop: 2
    },
    categoryPillsRow: {
      flexDirection: 'row',
      gap: 8
    },
    catPill: {
      flex: 1,
      minHeight: 38,
      borderRadius: 12,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 6
    },
    catPillText: {
      fontSize: 12,
      fontFamily: theme.font.semibold
    },
    policyCard: {
      borderRadius: 18,
      borderWidth: 1,
      padding: 14,
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 11,
      marginBottom: 12
    },
    policyCopy: {
      flex: 1,
      minWidth: 0
    },
    policyTitle: {
      color: theme.color.ink,
      fontSize: 13.5,
      fontFamily: theme.font.bold
    },
    policyDetail: {
      color: theme.color.textSecondary,
      fontSize: 12,
      lineHeight: 17.5,
      fontFamily: theme.font.regular,
      marginTop: 3
    },
    consentRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 11,
      minHeight: 48,
      marginBottom: 14
    },
    checkbox: {
      width: 22,
      height: 22,
      borderRadius: 7,
      borderWidth: 1.5,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0
    },
    consentText: {
      flex: 1,
      color: theme.color.textSecondary,
      fontSize: 12,
      lineHeight: 17.5,
      fontFamily: theme.font.regular
    },
    submitBtn: {
      minHeight: 52,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
      flexDirection: 'row',
      gap: 8
    },
    submitBtnDisabled: {
      opacity: 0.65
    },
    submitBtnText: {
      fontSize: 15,
      fontFamily: theme.font.bold
    },
    statusBox: {
      marginTop: 12,
      borderRadius: 14,
      borderWidth: 1,
      padding: 12
    },
    statusAlert: {
      fontSize: 12.5,
      lineHeight: 18,
      fontFamily: theme.font.semibold
    },
    historySection: {
      marginTop: 22
    },
    historyHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 8
    },
    sectionTitle: {
      color: theme.color.ink,
      fontSize: 16,
      fontFamily: theme.font.bold
    },
    refreshBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      borderRadius: 999,
      borderWidth: 1,
      paddingHorizontal: 10,
      paddingVertical: 5
    },
    refreshBtnText: {
      color: theme.color.textSecondary,
      fontSize: 11.5,
      fontFamily: theme.font.semibold
    },
    historyLoader: {
      marginTop: 14
    },
    emptyBox: {
      borderRadius: 16,
      borderWidth: 1,
      padding: 14,
      gap: 10
    },
    historyErrorText: {
      color: theme.color.textSecondary,
      fontSize: 12.5,
      lineHeight: 18,
      fontFamily: theme.font.regular
    },
    retryPill: {
      alignSelf: 'flex-start',
      borderRadius: 999,
      paddingHorizontal: 14,
      paddingVertical: 7
    },
    retryText: {
      fontSize: 12,
      fontFamily: theme.font.bold
    },
    emptyHistory: {
      color: theme.color.muted,
      fontSize: 12.5,
      lineHeight: 18,
      fontFamily: theme.font.regular
    },
    requestCard: {
      marginTop: 10,
      borderRadius: 18,
      backgroundColor: theme.color.surfaceRaised,
      borderWidth: 1,
      borderColor: theme.color.border,
      padding: 14
    },
    reqPickup: {
      color: theme.color.ink,
      fontSize: 14,
      fontFamily: theme.font.bold
    },
    reqDropoff: {
      color: theme.color.textSecondary,
      fontSize: 12.5,
      fontFamily: theme.font.regular,
      marginTop: 2
    },
    reqMeta: {
      color: theme.color.ink,
      fontSize: 12,
      fontFamily: theme.font.semibold,
      marginTop: 8
    },
    reqFooter: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 10
    },
    reqBadgePill: {
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 4
    },
    reqBadge: {
      fontSize: 10.5,
      fontFamily: theme.font.bold,
      letterSpacing: 0.4
    },
    cancelReqBtn: {
      minHeight: 36,
      paddingHorizontal: 10,
      justifyContent: 'center'
    },
    cancelReqText: {
      color: theme.color.sosSubtext,
      fontSize: 12,
      fontFamily: theme.font.bold
    },
    disclaimerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      marginTop: 18
    },
    disclaimerText: {
      color: theme.color.muted,
      fontSize: 11,
      lineHeight: 16,
      fontFamily: theme.font.regular,
      flex: 1
    }
  });
}
