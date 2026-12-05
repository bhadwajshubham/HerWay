import { AlertCircle, Inbox } from 'lucide-react-native';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../context/ThemeContext';

interface StatusMessageProps {
  kind: 'loading' | 'error' | 'empty';
  title: string;
  detail?: string;
}

export function StatusMessage({ kind, title, detail }: StatusMessageProps) {
  const { theme } = useTheme();
  const isError = kind === 'error';

  return (
    <View
      accessibilityRole={isError ? 'alert' : 'text'}
      style={[
        styles.card,
        {
          borderRadius: theme.radius.lg,
          borderColor: isError ? theme.color.sosBorder : theme.color.border,
          backgroundColor: theme.color.surfaceRaised,
          gap: theme.layout.cardGap,
          marginTop: theme.layout.cardGap
        }
      ]}
    >
      <View
        style={[
          styles.iconWrap,
          {
            borderRadius: theme.radius.md,
            backgroundColor: isError ? theme.color.sosSoft : theme.color.safeSoft
          }
        ]}
      >
        {kind === 'loading' ? (
          <ActivityIndicator size="small" color={theme.color.safe} accessibilityLabel={title} />
        ) : isError ? (
          <AlertCircle size={18} color={theme.color.sosSubtext} />
        ) : (
          <Inbox size={18} color={theme.color.safe} />
        )}
      </View>
      <View style={styles.copy}>
        <Text style={[styles.title, { color: theme.color.ink, fontFamily: theme.font.bold }]}>
          {title}
        </Text>
        {detail ? (
          <Text
            style={[
              styles.detail,
              { color: theme.color.textSecondary, fontFamily: theme.font.regular }
            ]}
          >
            {detail}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    minHeight: 72,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12
  },
  iconWrap: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center'
  },
  copy: {
    flex: 1
  },
  title: {
    fontSize: 14
  },
  detail: {
    fontSize: 12,
    lineHeight: 18,
    marginTop: 2
  }
});
