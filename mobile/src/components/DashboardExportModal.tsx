// mobile/src/components/DashboardExportModal.tsx
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BarChart3,
  Check,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Lightbulb,
  ListChecks,
  Target,
  X,
} from 'lucide-react-native';
import { API_BASE_URL, apiRequest, getStoredToken } from '../services/api';
import { playFeedback, playHaptic } from '../services/feedback';
import {
  getSavedExportDirectoryLabel,
  pickExportDirectory,
  saveExportedFile,
} from '../services/fileExport';
import { DashboardData } from '../store/financeStore';
import { useTheme } from '../theme/useTheme';
import { Radius, Shadow, Spacing } from '../theme/tokens';
import { formatMonthLabel } from '../utils/format';
import { computeHealthScore } from './HealthScoreCard';

type ExportFormat = 'pdf' | 'xls' | 'csv' | 'json';

interface Props {
  visible: boolean;
  monthKey: string;
  dashboard: DashboardData | null;
  onClose: () => void;
  onExported?: (msg: string, tone: 'success' | 'error') => void;
}

export function DashboardExportModal({
  visible,
  monthKey,
  dashboard,
  onClose,
  onExported,
}: Props) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [includeVisuals, setIncludeVisuals] = useState(true);
  const [includeBudgetsGoals, setIncludeBudgetsGoals] = useState(true);
  const [includeRecommendations, setIncludeRecommendations] = useState(true);
  const [includeTransactions, setIncludeTransactions] = useState(true);
  const [exportingFmt, setExportingFmt] = useState<ExportFormat | null>(null);
  const [inlineError, setInlineError] = useState('');
  const [savedFolder, setSavedFolder] = useState<string | null>(null);

  useEffect(() => {
    if (visible && Platform.OS === 'android') {
      getSavedExportDirectoryLabel().then(setSavedFolder).catch(() => {});
    }
  }, [visible]);

  const handleChangeFolder = async () => {
    playHaptic('selection');
    try {
      const label = await pickExportDirectory();
      if (label) {
        setSavedFolder(label);
        playFeedback('success');
      }
    } catch {
      playFeedback('warning');
    }
  };

  const periodLabel = formatMonthLabel(monthKey, 'long');
  const health = useMemo(
    () => (dashboard ? computeHealthScore(dashboard) : null),
    [dashboard]
  );

  const toggleChip = (
    key: 'visuals' | 'budgets' | 'recs' | 'txns',
    setter: React.Dispatch<React.SetStateAction<boolean>>
  ) => {
    playHaptic('selection');
    setter((prev) => !prev);
  };

  const runExport = async (fmt: ExportFormat) => {
    playHaptic('light');
    setInlineError('');
    setExportingFmt(fmt);
    const fileName = `nemo_report_${monthKey}.${fmt}`;
    const mimeByFmt: Record<ExportFormat, string> = {
      pdf: 'application/pdf',
      xls: 'application/vnd.ms-excel',
      csv: 'text/csv',
      json: 'application/json',
    };
    const bodyPayload = JSON.stringify({
      month: monthKey,
      period_label: periodLabel,
      format: fmt,
      include_visuals: includeVisuals,
      include_budgets_goals: includeBudgetsGoals,
      include_recommendations: includeRecommendations,
      include_transactions: includeTransactions,
      trend_months: 6,
    });

    try {
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const token = await getStoredToken();
        const resp = await fetch(`${API_BASE_URL}/api/finance/export-report`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: bodyPayload,
        });
        if (!resp.ok) {
          let detail = `Could not generate .${fmt} report.`;
          try {
            const errJson = await resp.json();
            if (errJson?.detail) detail = errJson.detail;
          } catch {}
          throw new Error(detail);
        }
        const blob = await resp.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        playFeedback('success');
        onExported?.(`Exported ${periodLabel} report as .${fmt}`, 'success');
        onClose();
      } else {
        const res = await apiRequest<{ filename: string; mime_type: string; base64: string }>(
          '/api/finance/export-report?encoding=base64',
          {
            method: 'POST',
            body: bodyPayload,
          }
        );
        const safeName = res.filename || fileName;
        const saved = await saveExportedFile({
          fileName: safeName,
          mimeType: res.mime_type || mimeByFmt[fmt],
          data: res.base64,
          encoding: 'base64',
        });
        if (saved.status === 'cancelled') {
          return;
        }
        if (Platform.OS === 'android' && saved.location) {
          setSavedFolder(saved.location);
        }
        playFeedback('success');
        onClose();
        const where = saved.location ? ` to ${saved.location}` : '';
        onExported?.(`Saved ${safeName}${where}`, 'success');
      }
    } catch (err: any) {
      playFeedback('warning');
      const msg = err?.message || `Could not export .${fmt} report.`;
      setInlineError(msg);
      onExported?.(msg, 'error');
    } finally {
      setExportingFmt(null);
    }
  };

  const formatOptions: {
    fmt: ExportFormat;
    label: string;
    ext: string;
    sub: string;
    badge?: string;
    Icon: any;
    tint: string;
    bg: string;
  }[] = [
    {
      fmt: 'pdf',
      label: 'Detailed PDF Report',
      ext: '.pdf',
      sub: 'Donut & trend charts, health ring, budgets, goals, recommendations & ledger',
      badge: 'RECOMMENDED',
      Icon: FileText,
      tint: colors.danger,
      bg: colors.dangerSoft,
    },
    {
      fmt: 'xls',
      label: 'Excel Workbook',
      ext: '.xls',
      sub: 'Multi-sheet: Summary, Categories, Trends, Budgets, Goals & Transactions',
      Icon: FileSpreadsheet,
      tint: colors.success,
      bg: colors.successSoft,
    },
    {
      fmt: 'csv',
      label: 'CSV Report',
      ext: '.csv',
      sub: 'Structured sections ready for Excel, Google Sheets & Notion',
      Icon: FileSpreadsheet,
      tint: colors.primary,
      bg: colors.primarySoft,
    },
    {
      fmt: 'json',
      label: 'JSON Backup',
      ext: '.json',
      sub: 'Complete raw snapshot, health score, trends, insights & ledger',
      Icon: FileCode2,
      tint: colors.indigo,
      bg: colors.indigoSoft,
    },
  ];

  const sectionChips = [
    { key: 'visuals' as const, label: 'Charts & Visuals', active: includeVisuals, Icon: BarChart3, setter: setIncludeVisuals },
    { key: 'budgets' as const, label: 'Budgets & Goals', active: includeBudgetsGoals, Icon: Target, setter: setIncludeBudgetsGoals },
    { key: 'recs' as const, label: 'Recommendations', active: includeRecommendations, Icon: Lightbulb, setter: setIncludeRecommendations },
    { key: 'txns' as const, label: 'Ledger', active: includeTransactions, Icon: ListChecks, setter: setIncludeTransactions },
  ];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              paddingBottom: Math.max(insets.bottom, 16) + 12,
            },
          ]}
        >
          <View style={styles.handle} />
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.heroDark }]}>Export Report</Text>
              <Text style={[styles.sub, { color: colors.textMuted }]}>
                {periodLabel}
                {dashboard?.currency ? ` · ${dashboard.currency}` : ''}
                {health ? ` · Health ${health.total}/100 (${health.grade})` : ''}
              </Text>
            </View>
            <Pressable
              onPress={() => {
                playHaptic('selection');
                onClose();
              }}
              hitSlop={10}
              style={[styles.closeBtn, { backgroundColor: colors.surfaceMuted }]}
            >
              <X size={18} color={colors.textSecondary} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingBottom: 10 }}>
            {/* Include Section Toggles */}
            <View style={{ gap: 7 }}>
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                INCLUDE IN REPORT
              </Text>
              <View style={styles.chipGrid}>
                {sectionChips.map(({ key, label, active, Icon, setter }) => (
                  <Pressable
                    key={key}
                    onPress={() => toggleChip(key, setter)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? colors.primarySoft : colors.bg,
                        borderColor: active ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Icon size={13} color={active ? colors.primaryDark : colors.textMuted} />
                    <Text
                      style={[
                        styles.chipText,
                        { color: active ? colors.primaryDark : colors.textSecondary },
                      ]}
                      numberOfLines={1}
                    >
                      {label}
                    </Text>
                    {active ? <Check size={12} color={colors.primary} /> : null}
                  </Pressable>
                ))}
              </View>
            </View>

            {inlineError ? (
              <View style={[styles.errBox, { backgroundColor: colors.dangerSoft }]}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: colors.danger }}>
                  {inlineError}
                </Text>
              </View>
            ) : null}

            {/* Format Options */}
            <View style={{ gap: 9 }}>
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                CHOOSE FORMAT
              </Text>
              {formatOptions.map(({ fmt, label, ext, sub, badge, Icon, tint, bg }) => {
                const isBusy = exportingFmt === fmt;
                const isDisabled = exportingFmt !== null;
                return (
                  <Pressable
                    key={fmt}
                    disabled={isDisabled}
                    onPress={() => runExport(fmt)}
                    style={({ pressed }) => [
                      styles.optionCard,
                      {
                        backgroundColor: colors.bg,
                        borderColor: fmt === 'pdf' ? colors.bannerTealBorder : colors.border,
                        opacity: isDisabled && !isBusy ? 0.55 : pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    <View style={[styles.optionIcon, { backgroundColor: bg }]}>
                      <Icon size={19} color={tint} />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                        <Text style={[styles.optionTitle, { color: colors.heroDark }]}>
                          {label}{' '}
                          <Text style={{ color: colors.textMuted, fontWeight: '700', fontSize: 12 }}>
                            {ext}
                          </Text>
                        </Text>
                        {badge ? (
                          <View
                            style={{
                              backgroundColor: isDark ? 'rgba(45,212,191,0.18)' : colors.primarySoft,
                              paddingHorizontal: 6,
                              paddingVertical: 1.5,
                              borderRadius: Radius.full,
                            }}
                          >
                            <Text style={{ fontSize: 8.5, fontWeight: '800', color: colors.primaryDark }}>
                              {badge}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <Text style={[styles.optionSub, { color: colors.textSecondary }]}>
                        {sub}
                      </Text>
                    </View>
                    {isBusy ? (
                      <ActivityIndicator size="small" color={tint} />
                    ) : (
                      <Download size={16} color={fmt === 'pdf' ? colors.primary : colors.textMuted} />
                    )}
                  </Pressable>
                );
              })}
            </View>

            {Platform.OS === 'android' ? (
              <Pressable
                onPress={handleChangeFolder}
                style={[styles.folderRow, { backgroundColor: colors.bg, borderColor: colors.border }]}
              >
                <FolderOpen size={14} color={colors.primary} />
                <Text style={[styles.folderText, { color: colors.textSecondary }]} numberOfLines={1}>
                  {savedFolder ? `Saving to ${savedFolder}` : 'Choose save folder on export'}
                </Text>
                <Text style={[styles.folderAction, { color: colors.primaryDark }]}>
                  {savedFolder ? 'Change' : 'Pick'}
                </Text>
              </Pressable>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    paddingHorizontal: Spacing.lg,
    paddingTop: 10,
    paddingBottom: 26,
    maxHeight: '86%',
    gap: 14,
    ...Shadow.card,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(148,163,184,0.45)',
    alignSelf: 'center',
    marginBottom: 2,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  title: { fontSize: 19, fontWeight: '800' },
  sub: { fontSize: 12.5, fontWeight: '600', marginTop: 2 },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  chipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: Radius.full,
    borderWidth: 1,
  },
  chipText: { fontSize: 12, fontWeight: '700' },
  errBox: { padding: 10, borderRadius: 12 },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 13,
    borderRadius: 16,
    borderWidth: 1,
  },
  optionIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  optionTitle: { fontSize: 14, fontWeight: '800' },
  optionSub: { fontSize: 11.5, lineHeight: 16 },
  folderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 2,
  },
  folderText: { flex: 1, fontSize: 12, fontWeight: '600' },
  folderAction: { fontSize: 12, fontWeight: '800' },
});
