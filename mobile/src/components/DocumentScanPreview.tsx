// mobile/src/components/DocumentScanPreview.tsx
import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { CheckCircle2, FileText, Image as ImageIcon } from 'lucide-react-native';
import { useTheme } from '../theme/useTheme';
import { Radius } from '../theme/tokens';

export interface PreviewLedgerRow {
  date: string;
  label: string;
  amount: string;
  tag: string;
  isIncome?: boolean;
}

interface Props {
  fileName: string;
  fileSize?: number;
  imageUri?: string;
  pdfUri?: string;
  bankLabel?: string;
  periodLabel?: string;
  previewRows?: PreviewLedgerRow[];
  scanning: boolean;
  done?: boolean;
  stage?: number; // 0=ready, 1..4=active stage
  statusLabel?: string;
  compact?: boolean;
}

export function DocumentScanPreview({
  fileName,
  fileSize,
  imageUri,
  bankLabel,
  periodLabel,
  scanning,
  done = false,
  stage = 0,
  statusLabel,
  compact = false,
}: Props) {
  const { colors, isDark } = useTheme();
  const pulse = useSharedValue(0.65);

  useEffect(() => {
    if (scanning) {
      pulse.value = withRepeat(
        withSequence(
          withTiming(1, { duration: 750, easing: Easing.inOut(Easing.ease) }),
          withTiming(0.45, { duration: 750, easing: Easing.inOut(Easing.ease) })
        ),
        -1,
        false
      );
    } else {
      cancelAnimation(pulse);
      pulse.value = withTiming(1, { duration: 180 });
    }
    return () => {
      cancelAnimation(pulse);
    };
  }, [scanning, pulse]);

  const pulseStyle = useAnimatedStyle(() => ({
    opacity: pulse.value,
  }));

  const isImage = Boolean(imageUri);
  const progressPct = done ? 100 : scanning ? Math.min(20 + Math.max(stage, 1) * 19, 92) : 0;
  const accent = done ? colors.success : colors.primary;
  const sizeLabel = fileSize ? `${(fileSize / 1024).toFixed(1)} KB` : isImage ? 'Image' : 'PDF';
  const metaParts = [bankLabel, periodLabel, sizeLabel].filter(Boolean);
  const subtitleText =
    statusLabel ||
    (done ? 'Extraction complete' : scanning ? 'Analyzing document…' : metaParts.join(' · '));

  return (
    <View
      style={[
        styles.card,
        compact && styles.cardCompact,
        {
          backgroundColor: colors.surface,
          borderColor: done ? colors.successBorder : scanning ? colors.bannerTealBorder : colors.border,
        },
      ]}
    >
      <View style={styles.row}>
        {/* Left thumbnail or clean document icon tile */}
        <View
          style={[
            styles.thumb,
            compact && styles.thumbCompact,
            {
              backgroundColor: done
                ? colors.successSoft
                : isDark
                ? 'rgba(45,212,191,0.14)'
                : colors.primarySoft,
            },
          ]}
        >
          {isImage && imageUri ? (
            <Image source={{ uri: imageUri }} style={StyleSheet.absoluteFill} contentFit="cover" />
          ) : isImage ? (
            <ImageIcon size={compact ? 17 : 20} color={accent} />
          ) : (
            <FileText size={compact ? 17 : 20} color={accent} />
          )}
        </View>

        {/* Middle filename + calm status */}
        <View style={styles.info}>
          <Text style={[styles.fileName, { color: colors.heroDark }]} numberOfLines={1}>
            {fileName}
          </Text>
          <Animated.Text
            style={[
              styles.subText,
              { color: done ? colors.success : scanning ? colors.primaryDark : colors.textMuted },
              scanning && pulseStyle,
            ]}
            numberOfLines={1}
          >
            {subtitleText}
          </Animated.Text>
        </View>

        {/* Right status indicator */}
        <View style={styles.statusWrap}>
          {done ? (
            <CheckCircle2 size={20} color={colors.success} />
          ) : scanning ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : null}
        </View>
      </View>

      {/* Slim progress rail only when scanning or done */}
      {scanning || done ? (
        <View style={[styles.track, { backgroundColor: colors.surfaceMuted }]}>
          <Animated.View
            style={[
              styles.fill,
              {
                width: `${progressPct}%`,
                backgroundColor: accent,
              },
              scanning && pulseStyle,
            ]}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 12,
    gap: 10,
  },
  cardCompact: {
    borderRadius: 14,
    paddingHorizontal: 11,
    paddingVertical: 9,
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  thumb: {
    width: 42,
    height: 42,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    flexShrink: 0,
  },
  thumbCompact: {
    width: 36,
    height: 36,
    borderRadius: 10,
  },
  info: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  fileName: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  subText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  statusWrap: {
    width: 24,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  track: {
    height: 4,
    borderRadius: Radius.full,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: Radius.full,
  },
});
