import { AlertCircle, Inbox } from 'lucide-react-native';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { theme } from '../theme';

interface StatusMessageProps {
  kind: 'loading' | 'error' | 'empty';
  title: string;
  detail?: string;
}

export function StatusMessage({ kind, title, detail }: StatusMessageProps) {
  const isError = kind === 'error';

  return (
    <View
      accessibilityRole={isError ? 'alert' : 'text'}
      style={[styles.card, isError && styles.cardError]}
    >
      <View style={[styles.iconWrap, isError && styles.iconWrapError]}>
        {kind === 'loading' ? (
          <ActivityIndicator size="small" color={theme.color.teal} accessibilityLabel={title} />
        ) : isError ? (
          <AlertCircle size={18} color={theme.color.danger} />
        ) : (
          <Inbox size={18} color={theme.color.teal} />
        )}
      </View>
      <View style={styles.copy}>
        <Text style={styles.title}>{title}</Text>
        {detail ? <Text style={styles.detail}>{detail}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    minHeight: 72,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceRaised,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: theme.layout.cardGap,
    marginTop: theme.layout.cardGap
  },
  cardError: {
    borderColor: 'rgba(239, 68, 68, 0.45)',
    backgroundColor: theme.color.surfaceRaised
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.tealSoft,
    alignItems: 'center',
    justifyContent: 'center'
  },
  iconWrapError: {
    backgroundColor: theme.color.dangerSoft
  },
  copy: {
    flex: 1
  },
  title: {
    color: theme.color.white,
    fontSize: 14,
    fontFamily: theme.font.bold
  },
  detail: {
    color: theme.color.muted,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 2,
    fontFamily: theme.font.regular
  }
});