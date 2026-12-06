import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextStyle
} from 'react-native';
import { Building2, Send, ShieldCheck } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { CircleCreateRequestSchema } from '@herway/shared';
import { getFreshFirebaseIdToken } from '../src/auth/firebaseClient';
import { getApiUrl } from '../src/config/apiUrl';
import { useTheme } from '../src/context/ThemeContext';
import type { AppTheme } from '../src/theme';
import { ScreenHeader } from '../src/components/ScreenHeader';
import { SpringPressable } from '../src/components/SpringPressable';

const WEB_INPUT_RESET: TextStyle | undefined =
  Platform.OS === 'web'
    ? ({ outlineStyle: 'none', outlineWidth: 0 } as unknown as TextStyle)
    : undefined;

const PUBLIC_CONSUMER_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'yahoo.com',
  'icloud.com',
  'aol.com',
  'proton.me',
  'protonmail.com'
]);

function normalizeOrgDomainInput(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/^https?:\/\//, '');
  const hostPart = cleaned.split('/')[0] ?? '';
  const atIndex = hostPart.lastIndexOf('@');
  const domainOnly = atIndex >= 0 ? hostPart.slice(atIndex + 1) : hostPart;
  return domainOnly.replace(/^\.+|\.+$/g, '');
}

function idempotencyKey(): string {
  return `circle-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export default function WorkCircleInviteScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [name, setName] = useState('');
  const [domain, setDomain] = useState('');
  const [status, setStatus] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [requestKey, setRequestKey] = useState(idempotencyKey());

  const submit = async () => {
    const normalizedDomain = normalizeOrgDomainInput(domain);
    if (PUBLIC_CONSUMER_DOMAINS.has(normalizedDomain) || normalizedDomain.startsWith('mail.')) {
      setStatus(
        'Enter your official company or campus domain (for example, company.com) rather than a personal email provider.'
      );
      return;
    }
    const parsed = CircleCreateRequestSchema.safeParse({
      name: name.trim(),
      organizationDomain: normalizedDomain
    });
    if (!parsed.success) {
      setStatus('Enter an organization name and a valid email domain, such as company.com.');
      return;
    }
    setDomain(normalizedDomain);
    setSubmitting(true);
    setStatus('');
    try {
      const token = await getFreshFirebaseIdToken();
      if (!token) {
        setStatus('Sign in before requesting organization access.');
        return;
      }
      const response = await fetch(`${getApiUrl()}/api/v1/circles`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          'idempotency-key': requestKey
        },
        body: JSON.stringify(parsed.data)
      });
      if (!response.ok) {
        const errBody = (await response.json().catch(() => null)) as
          | { error?: { message?: string } }
          | null;
        setStatus(
          response.status === 409
            ? 'This request is already being processed. Retry in a moment.'
            : response.status === 503
              ? 'Backend Circle directory is currently offline in this demo deployment.'
              : errBody?.error?.message ||
                'We could not submit the request. Check your connection and retry.'
        );
        return;
      }
      setRequestKey(idempotencyKey());
      router.replace('/work-circle');
    } catch {
      setStatus('Network error. Your request was not confirmed; retry safely.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader badge="ORGANIZATION" tone="teal" />

        <View style={styles.iconBadge}>
          <Building2 size={24} color={theme.color.teal} />
        </View>

        <Text accessibilityRole="header" style={styles.title}>
          Request organization access
        </Text>
        <Text style={styles.subtitle}>
          Submit your workplace or campus for review. HerWay will not show coworkers or coordinate
          rides until membership verification is implemented and approved.
        </Text>

        <Text style={[styles.fieldLabel, styles.firstFieldLabel]}>ORGANIZATION NAME</Text>
        <TextInput
          value={name}
          onChangeText={(value) => {
            setName(value);
            setRequestKey(idempotencyKey());
          }}
          placeholder="Company or campus"
          placeholderTextColor={theme.color.muted}
          accessibilityLabel="Organization name"
          maxLength={120}
          style={[styles.input, WEB_INPUT_RESET]}
        />

        <Text style={[styles.fieldLabel, styles.nextFieldLabel]}>ORGANIZATION EMAIL DOMAIN</Text>
        <TextInput
          value={domain}
          onChangeText={(value) => {
            setDomain(value);
            setRequestKey(idempotencyKey());
          }}
          placeholder="example.org"
          placeholderTextColor={theme.color.muted}
          accessibilityLabel="Organization email domain"
          autoCapitalize="none"
          keyboardType="email-address"
          maxLength={254}
          style={[styles.input, WEB_INPUT_RESET]}
        />

        <View style={styles.infoCard}>
          <ShieldCheck size={19} color={theme.color.teal} />
          <Text style={styles.infoText}>
            A request is not proof of employment or campus membership. Your organization must be
            reviewed before member access is approved.
          </Text>
        </View>

        <SpringPressable
          onPress={() => void submit()}
          disabled={submitting}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.primaryCta,
            submitting && styles.primaryCtaDisabled,
            pressed && !submitting && styles.pressed
          ]}
        >
          {submitting ? (
            <ActivityIndicator color={theme.color.textOnAccent} />
          ) : (
            <Send size={17} color={theme.color.textOnAccent} />
          )}
          <Text style={styles.primaryCtaText}>
            {submitting ? 'Submitting...' : 'Submit for review'}
          </Text>
        </SpringPressable>

        {status ? (
          <Text accessibilityRole="alert" style={styles.statusText}>
            {status}
          </Text>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles(theme: AppTheme) {
  return StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: theme.color.surface
  },
  scroll: {
    width: '100%'
  },
  content: {
    width: '100%',
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: 16,
    paddingBottom: 112
  },
  iconBadge: {
    width: 48,
    height: 48,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.safeSoft,
    borderWidth: 1,
    borderColor: theme.color.safeBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 20
  },
  title: {
    color: theme.color.white,
    fontSize: 28,
    lineHeight: 34,
    fontFamily: theme.font.bold,
    marginTop: 14
  },
  subtitle: {
    color: theme.color.muted,
    fontSize: 14,
    lineHeight: 20,
    fontFamily: theme.font.regular,
    marginTop: 6
  },
  fieldLabel: {
    color: theme.color.muted,
    fontSize: 11,
    fontFamily: theme.font.bold,
    letterSpacing: 0.5,
    marginBottom: 8
  },
  firstFieldLabel: {
    marginTop: 20
  },
  nextFieldLabel: {
    marginTop: 16
  },
  input: {
    minHeight: 54,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceRaised,
    color: theme.color.white,
    paddingHorizontal: 14,
    fontSize: 15,
    fontFamily: theme.font.semibold
  },
  infoCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginTop: 16,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    padding: 14
  },
  infoText: {
    flex: 1,
    color: theme.color.muted,
    fontSize: 12,
    lineHeight: 18,
    fontFamily: theme.font.regular
  },
  primaryCta: {
    minHeight: 54,
    marginTop: 18,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.teal,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9
  },
  primaryCtaDisabled: {
    opacity: 0.65
  },
  primaryCtaText: {
    color: theme.color.textOnAccent,
    fontSize: 15,
    fontFamily: theme.font.bold
  },
  statusText: {
    color: theme.color.orange,
    fontSize: 13,
    lineHeight: 19,
    fontFamily: theme.font.semibold,
    marginTop: 12
  },
  pressed: {
    opacity: 0.88
  }
  });
}