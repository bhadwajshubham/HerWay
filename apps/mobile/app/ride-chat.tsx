import { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { MessageCircle, Send, ShieldCheck, Siren } from 'lucide-react-native';
import type { RideChatMessage } from '@herway/shared';
import { ScreenHeader } from '../src/components/ScreenHeader';
import { SpringPressable } from '../src/components/SpringPressable';
import { getActiveRideId } from '../src/firebase/activeRide';
import {
  sendRideMessage,
  subscribeRide,
  subscribeRideMessages,
  type RideWithPin
} from '../src/firebase/rides';
import { useIdentity } from '../src/firebase/useIdentity';
import { theme } from '../src/theme';

const QUICK_REPLIES = [
  'I am at the main gate',
  'Please wait 2 mins',
  'Calling you now'
] as const;

export default function RideChatScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ rideId?: string }>();
  const identity = useIdentity();
  const scrollRef = useRef<ScrollView | null>(null);

  const [resolvedRideId, setResolvedRideId] = useState(params.rideId ?? '');
  const [ride, setRide] = useState<RideWithPin | null>(null);
  const [messages, setMessages] = useState<RideChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    if (params.rideId) {
      setResolvedRideId(params.rideId);
      return;
    }
    void getActiveRideId().then((storedId) => {
      if (!active) return;
      if (storedId) {
        setResolvedRideId(storedId);
      } else {
        setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [params.rideId]);

  useEffect(() => {
    if (!resolvedRideId) return;
    return subscribeRide(
      resolvedRideId,
      (next) => setRide(next),
      (err) => setError(err.message)
    );
  }, [resolvedRideId]);

  useEffect(() => {
    if (!resolvedRideId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    return subscribeRideMessages(
      resolvedRideId,
      (next) => {
        setMessages(next);
        setLoading(false);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      }
    );
  }, [resolvedRideId]);

  useEffect(() => {
    if (messages.length > 0) {
      scrollRef.current?.scrollToEnd({ animated: true });
    }
  }, [messages.length]);

  const handleSend = async (textOverride?: string) => {
    const body = (textOverride ?? draft).trim();
    if (!body || !resolvedRideId || !identity.ready || sending) return;
    setSending(true);
    setError('');
    try {
      await sendRideMessage(
        resolvedRideId,
        { uid: identity.uid, displayName: identity.displayName },
        body
      );
      if (!textOverride) setDraft('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send message. Retry.');
    } finally {
      setSending(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Top Header + Persistent SOS */}
        <View style={styles.headerWrap}>
          <ScreenHeader badge="RIDE CHAT" tone="safe" />
          <View style={styles.contextRow}>
            <View style={styles.contextCopy}>
              <Text numberOfLines={1} style={styles.title}>
                {ride?.captain ? ride.captain.displayName : 'Captain chat'}
              </Text>
              <Text numberOfLines={1} style={styles.subtitle}>
                {ride
                  ? `${ride.pickup} → ${ride.dropoff}`
                  : 'Private messages tied to your active trip'}
              </Text>
            </View>
            <SpringPressable
              onPress={() => router.push('/safety')}
              accessibilityRole="button"
              accessibilityLabel="Open Safety SOS"
              style={styles.sosChip}
            >
              <Siren size={14} color={theme.color.textOnSos} />
              <Text style={styles.sosChipText}>SOS</Text>
            </SpringPressable>
          </View>
        </View>

        {/* Messages Thread */}
        <ScrollView
          ref={scrollRef}
          style={styles.thread}
          contentContainerStyle={styles.threadContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {loading ? (
            <View style={styles.skeletonStack}>
              <View style={[styles.skeletonBubble, styles.skeletonLeft]} />
              <View style={[styles.skeletonBubble, styles.skeletonRight]} />
              <View style={[styles.skeletonBubble, styles.skeletonLeft]} />
            </View>
          ) : !resolvedRideId ? (
            <View style={styles.emptyCard}>
              <MessageCircle size={24} color={theme.color.muted} />
              <Text style={styles.emptyTitle}>No active ride chat</Text>
              <Text style={styles.emptyBody}>
                Once you book a women-only ride, coordinate pickup gate and landmarks here without
                exposing your personal phone number.
              </Text>
              <SpringPressable
                onPress={() => router.push('/destination')}
                accessibilityRole="button"
                style={styles.emptyCta}
              >
                <Text style={styles.emptyCtaText}>Book a ride</Text>
              </SpringPressable>
            </View>
          ) : messages.length === 0 ? (
            <View style={styles.emptyCard}>
              <ShieldCheck size={24} color={theme.color.safe} />
              <Text style={styles.emptyTitle}>Private trip chat ready</Text>
              <Text style={styles.emptyBody}>
                Send a quick note about your pickup gate or landmark. Your phone number stays
                private.
              </Text>
            </View>
          ) : (
            messages.map((msg) => {
              const mine = msg.senderUid === identity.uid;
              return (
                <View
                  key={msg.messageId}
                  style={[styles.bubbleRow, mine ? styles.bubbleRowMine : styles.bubbleRowOther]}
                >
                  <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleOther]}>
                    {!mine ? <Text style={styles.senderName}>{msg.senderName}</Text> : null}
                    <Text style={[styles.bubbleText, mine && styles.bubbleTextMine]}>
                      {msg.body}
                    </Text>
                  </View>
                </View>
              );
            })
          )}

          {error ? (
            <View accessibilityRole="alert" style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}
        </ScrollView>

        {/* Quick Replies + Composer */}
        {resolvedRideId ? (
          <View style={styles.composerArea}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.quickRow}
            >
              {QUICK_REPLIES.map((reply) => (
                <SpringPressable
                  key={reply}
                  onPress={() => void handleSend(reply)}
                  disabled={sending}
                  accessibilityRole="button"
                  style={styles.quickChip}
                >
                  <Text style={styles.quickChipText}>{reply}</Text>
                </SpringPressable>
              ))}
            </ScrollView>

            <View style={styles.inputRow}>
              <TextInput
                value={draft}
                onChangeText={setDraft}
                maxLength={240}
                placeholder="Message captain about pickup..."
                placeholderTextColor={theme.color.muted}
                accessibilityLabel="Chat message"
                style={styles.input}
                onSubmitEditing={() => void handleSend()}
                returnKeyType="send"
              />
              <SpringPressable
                onPress={() => void handleSend()}
                disabled={sending || !draft.trim()}
                accessibilityRole="button"
                accessibilityLabel="Send message"
                style={[
                  styles.sendBtn,
                  (sending || !draft.trim()) && styles.sendBtnDisabled
                ]}
              >
                <Send
                  size={17}
                  color={draft.trim() ? theme.color.textOnAccent : theme.color.muted}
                />
              </SpringPressable>
            </View>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.surface },
  flex: { flex: 1 },
  headerWrap: {
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: theme.spacing.lg,
    paddingBottom: theme.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: theme.color.border
  },
  contextRow: {
    marginTop: theme.spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.md
  },
  contextCopy: { flex: 1 },
  title: {
    color: theme.color.white,
    fontSize: 22,
    fontFamily: theme.font.serif,
    fontWeight: '700'
  },
  subtitle: {
    color: theme.color.muted,
    fontSize: 12,
    fontFamily: theme.font.regular,
    marginTop: 2
  },
  sosChip: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.sos,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5
  },
  sosChipText: {
    color: theme.color.textOnSos,
    fontSize: 11,
    fontFamily: theme.font.bold,
    letterSpacing: 0.5
  },
  thread: { flex: 1 },
  threadContent: {
    paddingHorizontal: theme.layout.screenPadding,
    paddingVertical: theme.spacing.lg,
    gap: theme.spacing.sm,
    flexGrow: 1
  },
  skeletonStack: { gap: theme.spacing.md },
  skeletonBubble: {
    height: 48,
    width: '72%',
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border
  },
  skeletonLeft: { alignSelf: 'flex-start' },
  skeletonRight: { alignSelf: 'flex-end' },
  emptyCard: {
    marginTop: theme.spacing.xl,
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    padding: theme.spacing.xl,
    alignItems: 'center',
    gap: theme.spacing.sm
  },
  emptyTitle: {
    color: theme.color.white,
    fontSize: 16,
    fontFamily: theme.font.bold,
    marginTop: theme.spacing.xs
  },
  emptyBody: {
    color: theme.color.muted,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    fontFamily: theme.font.regular
  },
  emptyCta: {
    marginTop: theme.spacing.sm,
    minHeight: 44,
    paddingHorizontal: theme.spacing.xl,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.primary,
    alignItems: 'center',
    justifyContent: 'center'
  },
  emptyCtaText: {
    color: theme.color.textOnAccent,
    fontSize: 14,
    fontFamily: theme.font.bold
  },
  bubbleRow: { flexDirection: 'row', width: '100%' },
  bubbleRowMine: { justifyContent: 'flex-end' },
  bubbleRowOther: { justifyContent: 'flex-start' },
  bubble: {
    maxWidth: '82%',
    borderRadius: theme.radius.lg,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 10
  },
  bubbleMine: {
    backgroundColor: theme.color.primary
  },
  bubbleOther: {
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border
  },
  senderName: {
    color: theme.color.blush,
    fontSize: 10,
    fontFamily: theme.font.bold,
    marginBottom: 3
  },
  bubbleText: {
    color: theme.color.white,
    fontSize: 14,
    lineHeight: 20,
    fontFamily: theme.font.regular
  },
  bubbleTextMine: {
    color: theme.color.textOnAccent,
    fontFamily: theme.font.semibold
  },
  errorBox: {
    marginTop: theme.spacing.md,
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.sosSoft,
    borderWidth: 1,
    borderColor: theme.color.sosBorder,
    padding: theme.spacing.md
  },
  errorText: {
    color: theme.color.sosSubtext,
    fontSize: 12,
    fontFamily: theme.font.semibold
  },
  composerArea: {
    borderTopWidth: 1,
    borderTopColor: theme.color.border,
    backgroundColor: theme.color.surfaceRaised,
    paddingTop: theme.spacing.sm,
    paddingBottom: theme.spacing.md,
    gap: theme.spacing.sm
  },
  quickRow: {
    paddingHorizontal: theme.layout.screenPadding,
    gap: theme.spacing.sm
  },
  quickChip: {
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 7,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.color.border
  },
  quickChipText: {
    color: theme.color.textSecondary,
    fontSize: 12,
    fontFamily: theme.font.semibold
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: theme.layout.screenPadding,
    gap: theme.spacing.sm
  },
  input: {
    flex: 1,
    minHeight: theme.touchTarget,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.color.border,
    paddingHorizontal: theme.spacing.md,
    color: theme.color.white,
    fontSize: 14,
    fontFamily: theme.font.regular
  },
  sendBtn: {
    width: theme.touchTarget,
    height: theme.touchTarget,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.primary,
    alignItems: 'center',
    justifyContent: 'center'
  },
  sendBtnDisabled: {
    backgroundColor: theme.color.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.color.border
  }
});
