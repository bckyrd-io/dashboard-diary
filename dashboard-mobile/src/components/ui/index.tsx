import React, { useMemo } from 'react';
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import { AlertCircle, Info, ChevronLeft } from 'lucide-react-native';
import { Theme } from '../../constants/Theme';
import { useBrand } from '../../context/BrandContext';

// ── Card ────────────────────────────────────────────────────────────────────
export function Card({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: any;
}) {
  const { version } = useBrand();
  const styles = useMemo(makeStyles, [version]);
  return (
    <View style={[styles.card, style]}>
      {children}
    </View>
  );
}

// ── Button ───────────────────────────────────────────────────────────────────
type ButtonVariant = 'default' | 'outline' | 'destructive' | 'ghost';

export function Button({
  children,
  onPress,
  variant = 'default',
  loading = false,
  disabled = false,
  style,
}: {
  children: React.ReactNode;
  onPress?: () => void;
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  style?: any;
}) {
  const { version } = useBrand();
  const styles = useMemo(makeStyles, [version]);
  const variantStyles: Record<ButtonVariant, any> = {
    default: { backgroundColor: Theme.primary },
    outline: { backgroundColor: Theme.background, borderWidth: 1, borderColor: Theme.border },
    destructive: { backgroundColor: Theme.destructive },
    ghost: { backgroundColor: 'transparent' },
  };

  const textStyles: Record<ButtonVariant, any> = {
    default: { color: '#ffffff', fontWeight: '600' },
    outline: { color: Theme.foreground, fontWeight: '600' },
    destructive: { color: '#ffffff', fontWeight: '600' },
    ghost: { color: Theme.gray700, fontWeight: '600' },
  };

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled || loading}
      style={[
        styles.button,
        variantStyles[variant],
        disabled && { opacity: 0.5 },
        style,
      ]}
    >
      {loading && (
        <ActivityIndicator
          color={variant === 'outline' ? Theme.primary : '#fff'}
          size="small"
          style={{ marginRight: 8 }}
        />
      )}
      {typeof children === 'string' ? (
        <Text style={[styles.buttonText, textStyles[variant]]}>{children}</Text>
      ) : (
        children
      )}
    </TouchableOpacity>
  );
}

// ── Input ────────────────────────────────────────────────────────────────────
export function Input({
  style,
  ...props
}: any) {
  const { version } = useBrand();
  const styles = useMemo(makeStyles, [version]);
  return (
    <TextInput
      placeholderTextColor={Theme.mutedForeground}
      style={[styles.input, style]}
      {...props}
    />
  );
}

// ── Badge ─────────────────────────────────────────────────────────────────────
type BadgeVariant = 'default' | 'outline' | 'success' | 'warning' | 'destructive';

export function Badge({
  label,
  variant = 'default',
}: {
  label: string;
  variant?: BadgeVariant;
}) {
  const { version } = useBrand();
  const styles = useMemo(makeStyles, [version]);
  const variants: Record<BadgeVariant, { bg: string; text: string }> = {
    default: { bg: Theme.primary, text: '#ffffff' },
    outline: { bg: Theme.background, text: Theme.gray700 },
    success: { bg: Theme.successLight, text: Theme.success },
    warning: { bg: Theme.warningLight, text: Theme.warning },
    destructive: { bg: Theme.errorLight, text: Theme.destructive },
  };

  const { bg, text } = variants[variant];

  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Text style={[styles.badgeText, { color: text }]}>{label}</Text>
    </View>
  );
}

// ── Status Badge (smart color for activity statuses) ──────────────────────────
export function StatusBadge({ status }: { status: string }) {
  const variantMap: Record<string, BadgeVariant> = {
    Completed: 'success',
    'In Progress': 'warning',
    Assigned: 'outline',
    Revenue: 'success',
    Expense: 'destructive',
    Neutral: 'default',
  };
  return <Badge label={status} variant={variantMap[status] ?? 'default'} />;
}

// ── Screen Header ────────────────────────────────────────────────────────────
export function ScreenHeader({
  title,
  action,
  back,
}: {
  title: string;
  action?: React.ReactNode;
  back?: () => void;
}) {
  const { version } = useBrand();
  const styles = useMemo(makeStyles, [version]);
  return (
    <View style={styles.screenHeader}>
      {back ? (
        <TouchableOpacity onPress={back} style={styles.screenBackBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <ChevronLeft size={26} color={Theme.foreground} />
        </TouchableOpacity>
      ) : null}
      <View style={[styles.screenHeaderContent, back ? { marginLeft: 8, alignItems: 'flex-start' } : {}]}>
        <Text style={styles.screenTitle}>{title}</Text>
      </View>
      {action}
    </View>
  );
}

// ── Empty State ──────────────────────────────────────────────────────────────
export function EmptyState({
  icon: Icon = Info,
  message,
}: {
  icon?: typeof Info;
  message: string;
}) {
  const { version } = useBrand();
  const styles = useMemo(makeStyles, [version]);
  return (
    <View style={styles.emptyState}>
      <Icon size={28} color={Theme.mutedForeground} />
      <Text style={styles.emptyStateText}>{message}</Text>
    </View>
  );
}

// ── Error State ──────────────────────────────────────────────────────────────
export function ErrorState({ message }: { message: string }) {
  const { version } = useBrand();
  const styles = useMemo(makeStyles, [version]);
  return (
    <View style={styles.errorState}>
      <AlertCircle size={18} color={Theme.destructive} />
      <Text style={styles.errorStateText}>{message}</Text>
    </View>
  );
}

// ── Styles ───────────────────────────────────────────────────────────────────
const makeStyles = () => StyleSheet.create({
  card: {
    backgroundColor: Theme.background,
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: Theme.border,
    shadowColor: 'transparent',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0,
    shadowRadius: 0,
    elevation: 0,
    boxShadow: 'none',
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    minHeight: 44,
  },
  buttonText: {
    fontSize: 15,
  },
  input: {
    borderWidth: 1,
    borderColor: Theme.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: Theme.foreground,
    backgroundColor: Theme.muted,
  },
  badge: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    alignSelf: 'flex-start',
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  screenHeader: {
    width: '100%',
    paddingHorizontal: 16,
    paddingTop: 20,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  screenHeaderContent: {
    flex: 1,
    paddingRight: 12,
  },
  screenBackBtn: { marginRight: 8, padding: 2 },
  screenTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: Theme.gray900,
    textAlign: 'left',
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 64,
    paddingHorizontal: 24,
  },
  emptyStateText: {
    color: Theme.mutedForeground,
    marginTop: 12,
    textAlign: 'center',
  },
  errorState: {
    marginHorizontal: 16,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: '#fef2f2',
    flexDirection: 'row',
    alignItems: 'center',
  },
  errorStateText: {
    color: Theme.destructive,
    fontSize: 13,
    marginLeft: 8,
    flex: 1,
  },
});
