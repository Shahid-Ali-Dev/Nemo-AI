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

const SCAN_HEIGHT_FULL = 248;
const SCAN_HEIGHT_COMPACT = 148;

const SAMPLE_PREVIEW_ROWS: PreviewLedgerRow[] = [
  { date: '01 DEC', label: 'Salary Credit', amount: '+65,000', tag: 'INCOME', isIncome: true },
  { date: '02 DEC', label: 'Apartment Rent', amount: '-15,000', tag: 'HOUSING' },
  { date: '04 DEC', label: 'FreshMart UPI', amount: '-4,250', tag: 'GROCERIES' },
  { date: '05 DEC', label: 'Netflix Plan', amount: '-649', tag: 'RECURRING' },
  { date: '15 DEC', label: 'Loan EMI', amount: '-5,000', tag: 'DEBT & EMI' },
];

export function DocumentScanPreview({
  fileName,
  fileSize,
  imageUri,
  pdfUri,
  bankLabel,
  periodLabel,
  previewRows,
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
  const bracketOpacity = useSharedValue(0.72);

  useEffect(() => {
    if (scanning) {
      beamY.value = 0;
      beamY.value = withRepeat(
        withSequence(
          withTiming(frameH - 54, { duration: 1450, easing: Easing.inOut(Easing.cubic) }),
          withTiming(0, { duration: 1450, easing: Easing.inOut(Easing.cubic) })
        ),
        -1,
        false
      );
      bracketOpacity.value = withRepeat(
        withSequence(
          withTiming(1, { duration: 700 }),
          withTiming(0.5, { duration: 700 })
        ),
        -1,
        true
      );
    } else {
      cancelAnimation(beamY);
      cancelAnimation(bracketOpacity);
      beamY.value = withTiming(0, { duration: 240 });
      bracketOpacity.value = withTiming(done ? 1 : 0.72, { duration: 240 });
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
  const progressPct = done ? 100 : scanning ? Math.min(18 + Math.max(stage, 1) * 20, 94) : 0;
  const isImage = Boolean(imageUri);
  const showWebPdfIframe = Platform.OS === 'web' && Boolean(pdfUri) && !isImage && !compact;
  const rows = previewRows && previewRows.length > 0 ? previewRows : SAMPLE_PREVIEW_ROWS;
  const sizeLabel = fileSize ? `${(fileSize / 1024).toFixed(1)} KB` : isImage ? 'Image' : 'PDF';

  return (
    <View style={[styles.shell, compact && styles.shellCompact]}>
      {/* Top Status Bar */}
      <View style={styles.topRow}>
        <View style={styles.fileRow}>
          <View
            style={[
              styles.typeBadge,
              { backgroundColor: done ? 'rgba(52,211,153,0.18)' : 'rgba(45,212,191,0.16)' },
            ]}
          >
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
            <Text style={styles.fileSub} numberOfLines={1}>
              {sizeLabel} ·{' '}
              {done
                ? 'Extracted & ready to review'
                : scanning
                ? statusLabel || 'Scanning document...'
                : 'Live document preview'}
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
          <Text
            style={[
              styles.stateText,
              { color: done ? '#6EE7B7' : scanning ? '#5EEAD4' : '#CBD5E1' },
            ]}
          >
            {done ? 'DONE' : scanning ? 'SCANNING' : 'READY'}
          </Text>
        </View>
      </View>

      {/* Document Viewport */}
      <View style={[styles.viewport, { height: frameH }]}>
        {isImage && imageUri ? (
          <View style={StyleSheet.absoluteFill}>
            <Image source={{ uri: imageUri }} style={styles.previewImg} contentFit="cover" />
            <View
              style={[
                StyleSheet.absoluteFill,
                { backgroundColor: scanning ? 'rgba(7,17,32,0.22)' : 'rgba(7,17,32,0.10)' },
              ]}
            />
          </View>
        ) : showWebPdfIframe ? (
          <View style={StyleSheet.absoluteFill}>
            {React.createElement('iframe', {
              src: `${pdfUri}#toolbar=0&navpanes=0&scrollbar=0&view=FitH`,
              title: fileName,
              style: {
                width: '100%',
                height: '100%',
                border: 'none',
                backgroundColor: '#FFFFFF',
                pointerEvents: scanning ? 'none' : 'auto',
              },
            })}
            {scanning ? (
              <View
                pointerEvents="none"
                style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(6, 20, 36, 0.14)' }]}
              />
            ) : null}
          </View>
        ) : (
          /* Realistic Printed White-Paper Bank Statement Preview (Native PDFs & Sample) */
          <View style={[styles.paperSheet, compact && styles.paperSheetCompact]}>
            <View style={styles.paperTopBar}>
              <View style={styles.paperBrandMark}>
                <FileText size={compact ? 11 : 13} color="#0F766E" />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.paperBank} numberOfLines={1}>
                  {bankLabel || fileName.replace(/\.pdf$/i, '')}
                </Text>
                <Text style={styles.paperMeta} numberOfLines={1}>
                  {periodLabel || (done ? 'Statement decoded' : 'Account Statement · PDF')}
                </Text>
              </View>
              <View style={styles.paperVerified}>
                <ShieldCheck size={12} color="#059669" />
              </View>
            </View>

            <View style={styles.paperRule} />

            {/* Column headers */}
            {!compact ? (
              <View style={styles.ledgerHead}>
                <Text style={[styles.ledgerHeadText, { width: 42 }]}>DATE</Text>
                <Text style={[styles.ledgerHeadText, { flex: 1 }]}>DESCRIPTION</Text>
                <Text style={[styles.ledgerHeadText, { width: 68, textAlign: 'right' }]}>AMOUNT</Text>
              </View>
            ) : null}

            {/* Real or Sample Ledger Rows */}
            <View style={{ gap: compact ? 4 : 5.5 }}>
              {(compact ? rows.slice(0, 3) : rows.slice(0, 5)).map((row, idx) => {
                const highlightAt = idx < 2 ? 2 : idx < 4 ? 3 : 4;
                const lit = done || (scanning && stage >= highlightAt);
                return (
                  <View
                    key={`${row.label}_${idx}`}
                    style={[
                      styles.ledgerRow,
                      lit && {
                        backgroundColor: row.isIncome ? 'rgba(16,185,129,0.12)' : 'rgba(13,148,136,0.10)',
                        borderColor: row.isIncome ? 'rgba(16,185,129,0.45)' : 'rgba(13,148,136,0.38)',
                      },
                    ]}
                  >
                    <Text style={styles.ledgerDate}>{row.date}</Text>
                    <Text
                      style={[
                        styles.ledgerDesc,
                        !lit && !done && !previewRows && styles.ledgerBlurred,
                      ]}
                      numberOfLines={1}
                    >
                      {row.label}
                    </Text>
                    {lit && scanning ? (
                      <View
                        style={[
                          styles.scanTag,
                          { backgroundColor: row.isIncome ? '#059669' : '#0D9488' },
                        ]}
                      >
                        <Text style={styles.scanTagText}>{row.tag}</Text>
                      </View>
                    ) : (
                      <Text
                        style={[
                          styles.ledgerAmt,
                          { color: row.isIncome ? '#059669' : '#1E293B' },
                        ]}
                      >
                        {row.amount}
                      </Text>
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
                        'linear-gradient(180deg, rgba(45,212,191,0) 0%, rgba(45,212,191,0.22) 58%, rgba(45,212,191,0.48) 100%)',
                    } as any,
                  ]}
                />
              ) : (
                <Svg width="100%" height="100%">
                  <Defs>
                    <LinearGradient id={beamGradId} x1="0" y1="0" x2="0" y2="1">
                      <Stop offset="0%" stopColor="#2DD4BF" stopOpacity="0" />
                      <Stop offset="58%" stopColor="#2DD4BF" stopOpacity="0.24" />
                      <Stop offset="100%" stopColor="#2DD4BF" stopOpacity="0.52" />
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
        <Animated.View
          style={[styles.corner, styles.cornerTL, { borderColor: accentColor }, bracketStyle]}
          pointerEvents="none"
        />
        <Animated.View
          style={[styles.corner, styles.cornerTR, { borderColor: accentColor }, bracketStyle]}
          pointerEvents="none"
        />
        <Animated.View
          style={[styles.corner, styles.cornerBL, { borderColor: accentColor }, bracketStyle]}
          pointerEvents="none"
        />
        <Animated.View
          style={[styles.corner, styles.cornerBR, { borderColor: accentColor }, bracketStyle]}
          pointerEvents="none"
        />
      </View>

      {/* Progress Footer */}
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
    padding: 13,
    borderWidth: 1,
    borderColor: 'rgba(94,234,212,0.22)',
    gap: 10,
  },
  shellCompact: {
    borderRadius: 18,
    padding: 10,
    gap: 8,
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
    backgroundColor: '#132238',
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.18)',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 10,
    position: 'relative',
  },
  previewImg: { width: '100%', height: '100%' },

  paperSheet: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    padding: 12,
    gap: 7,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 12,
    elevation: 8,
  },
  paperSheetCompact: {
    padding: 9,
    gap: 5,
  },
  paperTopBar: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  paperBrandMark: {
    width: 24,
    height: 24,
    borderRadius: 6,
    backgroundColor: '#E6F6F5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  paperBank: { fontSize: 11.5, fontWeight: '800', color: '#0F172A' },
  paperMeta: { fontSize: 9.5, fontWeight: '600', color: '#64748B', marginTop: 0.5 },
  paperVerified: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#EBF9F3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  paperRule: { height: 1, backgroundColor: '#E2E8F0' },
  ledgerHead: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 5, gap: 6 },
  ledgerHeadText: { fontSize: 8.5, fontWeight: '800', color: '#94A3B8', letterSpacing: 0.5 },
  ledgerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 6,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    backgroundColor: '#F8FAFC',
  },
  ledgerDate: { fontSize: 8.5, fontWeight: '700', color: '#64748B', width: 42 },
  ledgerDesc: { flex: 1, fontSize: 10.5, fontWeight: '700', color: '#1E293B' },
  ledgerBlurred: { color: '#64748B' },
  ledgerAmt: {
    width: 68,
    textAlign: 'right',
    fontSize: 10,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  scanTag: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 99 },
  scanTagText: { fontSize: 8, fontWeight: '800', color: '#FFFFFF', letterSpacing: 0.4 },

  beamWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: 54,
  },
  beamGlowWrap: { flex: 1 },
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
