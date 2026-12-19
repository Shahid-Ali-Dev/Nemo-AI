// mobile/src/components/DocumentScanPreview.tsx
import React, { useEffect, useId } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { CheckCircle2, FileText, Image as ImageIcon, ShieldCheck } from 'lucide-react-native';
import { Radius } from '../theme/tokens';

interface Props {
  fileName: string;
  fileSize?: number;
  imageUri?: string;
  scanning: boolean;
  done?: boolean;
  stage?: number; // 0=ready, 1..4=active stage
  statusLabel?: string;
  compact?: boolean;
}

const SCAN_HEIGHT_FULL = 204;
const SCAN_HEIGHT_COMPACT = 132;

const DOC_ROWS = [
  { date: '01 DEC', label: 'Salary Credit', amount: '+65,000', tag: 'INCOME', tone: '#34D399', stageMin: 2 },
  { date: '02 DEC', label: 'Apartment Rent', amount: '-15,000', tag: 'HOUSING', tone: '#5EEAD4', stageMin: 2 },
  { date: '04 DEC', label: 'FreshMart UPI', amount: '-4,250', tag: 'GROCERIES', tone: '#A5B4FC', stageMin: 3 },
  { date: '05 DEC', label: 'Netflix Plan', amount: '-649', tag: 'RECURRING', tone: '#FF9A80', stageMin: 3 },
  { date: '15 DEC', label: 'Education EMI', amount: '-5,000', tag: 'DEBT & EMI', tone: '#FBBF24', stageMin: 4 },
];

export function DocumentScanPreview({
  fileName,
  fileSize,
  imageUri,
  scanning,
  done = false,
  stage = 0,
  statusLabel,
  compact = false,
}: Props) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const beamGradId = `scanBeam_${uid}`;
  const frameH = compact ? SCAN_HEIGHT_COMPACT : SCAN_HEIGHT_FULL;
  const beamY = useSharedValue(0);
  const bracketOpacity = useSharedValue(0.65);

  useEffect(() => {
    if (scanning) {
      beamY.value = 0;
      beamY.value = withRepeat(
        withSequence(
          withTiming(frameH - 52, { duration: 1550, easing: Easing.inOut(Easing.cubic) }),
          withTiming(0, { duration: 1550, easing: Easing.inOut(Easing.cubic) })
        ),
        -1,
        false
      );
      bracketOpacity.value = withRepeat(
        withSequence(
          withTiming(1, { duration: 750 }),
          withTiming(0.45, { duration: 750 })
        ),
        -1,
        true
      );
    } else {
      cancelAnimation(beamY);
      cancelAnimation(bracketOpacity);
      beamY.value = withTiming(0, { duration: 250 });
      bracketOpacity.value = withTiming(done ? 1 : 0.6, { duration: 250 });
    }
    return () => {
      cancelAnimation(beamY);
      cancelAnimation(bracketOpacity);
    };
  }, [scanning, done, frameH, beamY, bracketOpacity]);

  const beamStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: beamY.value }],
  }));

  const bracketStyle = useAnimatedStyle(() => ({
    opacity: bracketOpacity.value,
  }));

  const accentColor = done ? '#34D399' : '#2DD4BF';
  const progressPct = done ? 100 : scanning ? Math.min(20 + Math.max(stage, 1) * 19, 94) : 0;
  const isImage = Boolean(imageUri);
  const sizeLabel = fileSize ? `${(fileSize / 1024).toFixed(1)} KB` : isImage ? 'Image' : 'PDF';

  return (
    <View style={[styles.shell, compact && styles.shellCompact]}>
      {/* Top Status Bar */}
      <View style={styles.topRow}>
        <View style={styles.fileRow}>
          <View style={[styles.typeBadge, { backgroundColor: done ? 'rgba(52,211,153,0.18)' : 'rgba(45,212,191,0.16)' }]}>
            {isImage ? (
              <ImageIcon size={13} color={accentColor} />
            ) : (
              <FileText size={13} color={accentColor} />
            )}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.fileName} numberOfLines={1}>
              {fileName}
            </Text>
            <Text style={styles.fileSub}>
              {sizeLabel} · {done ? 'Scan verified' : scanning ? statusLabel || 'AI analyzing document...' : 'Ready to scan'}
            </Text>
          </View>
        </View>
        <View
          style={[
            styles.statePill,
            {
              backgroundColor: done
                ? 'rgba(52,211,153,0.18)'
                : scanning
                ? 'rgba(45,212,191,0.18)'
                : 'rgba(148,163,184,0.14)',
              borderColor: done
                ? 'rgba(52,211,153,0.45)'
                : scanning
                ? 'rgba(45,212,191,0.42)'
                : 'rgba(148,163,184,0.22)',
            },
          ]}
        >
          {done ? (
            <CheckCircle2 size={11} color="#34D399" />
          ) : (
            <View style={[styles.pulseDot, { backgroundColor: scanning ? '#2DD4BF' : '#94A3B8' }]} />
          )}
          <Text style={[styles.stateText, { color: done ? '#6EE7B7' : scanning ? '#5EEAD4' : '#CBD5E1' }]}>
            {done ? 'VERIFIED' : scanning ? 'SCANNING' : 'PREVIEW'}
          </Text>
        </View>
      </View>

      {/* Live Document / Image Viewport with Viewfinder Corners & Laser Beam */}
      <View style={[styles.viewport, { height: frameH }]}>
        {/* Faint grid lines for precision AI feel */}
        <View style={[StyleSheet.absoluteFill, styles.gridOverlay]} pointerEvents="none" />

        {isImage && imageUri ? (
          <View style={StyleSheet.absoluteFill}>
            <Image source={{ uri: imageUri }} style={styles.previewImg} contentFit="cover" />
            <View style={[StyleSheet.absoluteFill, styles.imgScrim]} />
          </View>
        ) : (
          /* Realistic Bank Statement Page Sheet Preview */
          <View style={[styles.pageSheet, compact && styles.pageSheetCompact]}>
            <View style={styles.sheetHeader}>
              <View style={styles.bankLogoMock} />
              <View style={{ flex: 1, gap: 4 }}>
                <View style={styles.skeletonBarWide} />
                <View style={styles.skeletonBarShort} />
              </View>
              <ShieldCheck size={14} color={done ? '#34D399' : '#5EEAD4'} />
            </View>

            <View style={styles.sheetDivider} />

            <View style={{ gap: compact ? 5 : 8 }}>
              {(compact ? DOC_ROWS.slice(0, 3) : DOC_ROWS).map((row) => {
                const highlighted = done || (scanning && stage >= row.stageMin);
                return (
                  <View
                    key={row.label}
                    style={[
                      styles.docRow,
                      highlighted && {
                        backgroundColor: `${row.tone}1A`,
                        borderColor: `${row.tone}55`,
                      },
                    ]}
                  >
                    <Text style={styles.docDate}>{row.date}</Text>
                    <Text style={[styles.docLabel, highlighted && { color: '#F8FAFC' }]} numberOfLines={1}>
                      {row.label}
                    </Text>
                    {highlighted ? (
                      <View style={[styles.docTag, { backgroundColor: `${row.tone}26` }]}>
                        <Text style={[styles.docTagText, { color: row.tone }]}>{row.tag}</Text>
                      </View>
                    ) : (
                      <Text style={styles.docAmt}>{row.amount}</Text>
                    )}
                  </View>
                );
              })}
            </View>
          </View>
        )}

        {/* Animated Laser Scan Beam */}
        {scanning ? (
          <Animated.View style={[styles.beamWrap, beamStyle]} pointerEvents="none">
            <View style={styles.beamGlowWrap}>
              {Platform.OS === 'web' ? (
                <View
                  style={[
                    StyleSheet.absoluteFill,
                    {
                      backgroundImage:
                        'linear-gradient(180deg, rgba(45,212,191,0) 0%, rgba(45,212,191,0.18) 58%, rgba(45,212,191,0.42) 100%)',
                    } as any,
                  ]}
                />
              ) : (
                <Svg width="100%" height="100%">
                  <Defs>
                    <LinearGradient id={beamGradId} x1="0" y1="0" x2="0" y2="1">
                      <Stop offset="0%" stopColor="#2DD4BF" stopOpacity="0" />
                      <Stop offset="62%" stopColor="#2DD4BF" stopOpacity="0.18" />
                      <Stop offset="100%" stopColor="#2DD4BF" stopOpacity="0.46" />
                    </LinearGradient>
                  </Defs>
                  <Rect width="100%" height="100%" fill={`url(#${beamGradId})`} />
                </Svg>
              )}
            </View>
            <View style={styles.beamLine} />
          </Animated.View>
        ) : null}

        {/* Corner Viewfinder Brackets */}
        <Animated.View style={[styles.corner, styles.cornerTL, { borderColor: accentColor }, bracketStyle]} pointerEvents="none" />
        <Animated.View style={[styles.corner, styles.cornerTR, { borderColor: accentColor }, bracketStyle]} pointerEvents="none" />
        <Animated.View style={[styles.corner, styles.cornerBL, { borderColor: accentColor }, bracketStyle]} pointerEvents="none" />
        <Animated.View style={[styles.corner, styles.cornerBR, { borderColor: accentColor }, bracketStyle]} pointerEvents="none" />
      </View>

      {/* Progress Bar Footer */}
      {scanning || done ? (
        <View style={styles.progressRow}>
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                { width: `${progressPct}%`, backgroundColor: accentColor },
              ]}
            />
          </View>
          <Text style={[styles.progressPct, { color: accentColor }]}>{progressPct}%</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  shell: {
    backgroundColor: '#0A1628',
    borderRadius: 22,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(94,234,212,0.2)',
    gap: 12,
  },
  shellCompact: {
    borderRadius: 18,
    padding: 11,
    gap: 9,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 9, flex: 1, minWidth: 0 },
  typeBadge: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileName: { color: '#F1F5F9', fontSize: 12.5, fontWeight: '800' },
  fileSub: { color: '#94A3B8', fontSize: 10.5, fontWeight: '500', marginTop: 1 },
  statePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radius.full,
    borderWidth: 1,
  },
  pulseDot: { width: 6, height: 6, borderRadius: 3 },
  stateText: { fontSize: 9.5, fontWeight: '800', letterSpacing: 0.6 },

  viewport: {
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#071120',
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.14)',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    position: 'relative',
  },
  gridOverlay: {
    opacity: 0.08,
    backgroundColor: '#0EA5A4',
  },
  previewImg: { width: '100%', height: '100%' },
  imgScrim: { backgroundColor: 'rgba(7,17,32,0.28)' },

  pageSheet: {
    backgroundColor: 'rgba(15,29,53,0.94)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.2)',
    padding: 12,
    gap: 8,
  },
  pageSheetCompact: {
    padding: 9,
    gap: 6,
  },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  bankLogoMock: {
    width: 24,
    height: 24,
    borderRadius: 7,
    backgroundColor: 'rgba(94,234,212,0.2)',
    borderWidth: 1,
    borderColor: 'rgba(94,234,212,0.4)',
  },
  skeletonBarWide: { height: 7, width: '58%', borderRadius: 4, backgroundColor: 'rgba(226,232,240,0.28)' },
  skeletonBarShort: { height: 5, width: '36%', borderRadius: 3, backgroundColor: 'rgba(148,163,184,0.22)' },
  sheetDivider: { height: 1, backgroundColor: 'rgba(148,163,184,0.14)' },

  docRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 7,
    paddingVertical: 4.5,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  docDate: { fontSize: 9, fontWeight: '700', color: '#64748B', width: 38 },
  docLabel: { flex: 1, fontSize: 10.5, fontWeight: '600', color: '#CBD5E1' },
  docAmt: { fontSize: 10, fontWeight: '700', color: '#94A3B8', fontVariant: ['tabular-nums'] },
  docTag: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: Radius.full },
  docTagText: { fontSize: 8.5, fontWeight: '800', letterSpacing: 0.4 },

  beamWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: 52,
  },
  beamGlowWrap: {
    flex: 1,
  },
  beamLine: {
    height: 2.5,
    backgroundColor: '#5EEAD4',
    shadowColor: '#2DD4BF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.95,
    shadowRadius: 8,
    elevation: 6,
  },

  corner: {
    position: 'absolute',
    width: 16,
    height: 16,
    borderWidth: 2.5,
  },
  cornerTL: { top: 6, left: 6, borderRightWidth: 0, borderBottomWidth: 0, borderTopLeftRadius: 5 },
  cornerTR: { top: 6, right: 6, borderLeftWidth: 0, borderBottomWidth: 0, borderTopRightRadius: 5 },
  cornerBL: { bottom: 6, left: 6, borderRightWidth: 0, borderTopWidth: 0, borderBottomLeftRadius: 5 },
  cornerBR: { bottom: 6, right: 6, borderLeftWidth: 0, borderTopWidth: 0, borderBottomRightRadius: 5 },

  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  progressTrack: {
    flex: 1,
    height: 4,
    borderRadius: 4,
    backgroundColor: 'rgba(148,163,184,0.2)',
    overflow: 'hidden',
  },
  progressFill: { height: '100%', borderRadius: 4 },
  progressPct: { fontSize: 10.5, fontWeight: '800', width: 32, textAlign: 'right', fontVariant: ['tabular-nums'] },
});
