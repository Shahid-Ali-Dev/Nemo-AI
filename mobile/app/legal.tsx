// mobile/app/legal.tsx
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import {
  ArrowLeft,
  AlertTriangle,
  Database,
  FileText,
  Lock,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
} from 'lucide-react-native';
import { useTheme } from '../src/theme/useTheme';
import { Radius, Shadow, Spacing } from '../src/theme/tokens';

type LegalTab = 'privacy' | 'terms';

interface LegalSection {
  title: string;
  Icon: any;
  bullets: string[];
}

const EFFECTIVE_DATE = 'December 19, 2026';

const PRIVACY_SECTIONS: LegalSection[] = [
  {
    title: '1. Information We Collect',
    Icon: Database,
    bullets: [
      'Account details: your name, email address, display currency, and authentication identifier (password hash or Google Sign-In identity).',
      'Financial profile & activity: onboarding answers (income, estimated expenses, savings, debt, goals), manually logged transactions, budgets, recurring bills, and savings goals.',
      'Uploaded files & voice inputs: PDF bank statements, receipt images, or voice recordings that you intentionally submit for extraction, transcription, or AI analysis.',
    ],
  },
  {
    title: '2. Bank Statements, Receipts & AI Processing',
    Icon: Sparkles,
    bullets: [
      'Uploaded bank statements are parsed to extract dates, merchant descriptions, amounts, and categories. You review and approve extracted lines before anything is saved to your ledger.',
      'To generate personalized insights, transcriptions, and voice replies, relevant snippets of your financial profile, chat prompt, or uploaded document are sent over encrypted HTTPS to configured AI providers (such as Groq, Google Gemini, and speech services).',
      'Nemo is designed to clearly label Actual recorded transactions versus onboarding Estimates and avoids fabricating financial figures not present in your profile.',
    ],
  },
  {
    title: '3. Guest Demo Sessions & Google Sync',
    Icon: UserCheck,
    bullets: [
      'Guest Demo accounts create an isolated temporary session keyed only to your device token so you can explore Nemo without sharing your email.',
      'If you log out of a Guest Demo session or clear your app data, that session is cleared. Connecting Google Sign-In upgrades the guest account in-place so your data stays synced across devices.',
    ],
  },
  {
    title: '4. Security, Storage & Retention',
    Icon: Lock,
    bullets: [
      'Authentication tokens are stored using platform secure storage (Expo SecureStore on mobile) and passwords are hashed with bcrypt.',
      'Optional 4-digit App Lock PIN is stored locally on your device and never transmitted to our servers.',
      'If cloud document archiving (Cloudinary) is enabled, uploaded PDFs and chat receipts are stored under your user-scoped folder so you can view or manage them inside Saved Documents.',
      'We do not sell your personal or financial data to advertisers or third-party data brokers.',
    ],
  },
  {
    title: '5. Your Controls & Deletion Rights',
    Icon: Trash2,
    bullets: [
      'Edit or export: update your profile, currency, financial answers, budgets, and transactions at any time.',
      'Clear chats: permanently delete all saved Nemo AI conversations from Settings without affecting your ledger.',
      'Delete account: permanently remove your account, financial profile, transactions, budgets, goals, and conversation history in one tap from Settings.',
    ],
  },
];

const TERMS_SECTIONS: LegalSection[] = [
  {
    title: '1. Acceptance of Terms',
    Icon: FileText,
    bullets: [
      'By creating an account, connecting Google, or continuing as a Guest in Nemo AI, you agree to these Terms of Service and our Privacy Policy.',
      'If you do not agree to these terms, please do not register or submit financial information to the application.',
    ],
  },
  {
    title: '2. Not Financial, Tax, or Legal Advice',
    Icon: AlertTriangle,
    bullets: [
      'Nemo AI is a personal finance companion and budgeting prototype intended for informational and educational organization only.',
      'Insights, health scores, safe-to-spend calculations, projections, and AI chat responses do not constitute regulated financial, investment, tax, credit, or legal advice.',
      'Always verify calculations, recurring bills, and extracted bank statement transactions independently before making financial decisions.',
    ],
  },
  {
    title: '3. Accuracy of AI & Extracted Data',
    Icon: Sparkles,
    bullets: [
      'AI-powered extraction (including PDF bank statements, receipt images, SMS/UPI alert parsing, and voice transcription) may occasionally misread dates, categories, or amounts.',
      'You are responsible for reviewing and confirming all extracted transactions and profile updates before relying on them.',
    ],
  },
  {
    title: '4. Account & Acceptable Use',
    Icon: ShieldCheck,
    bullets: [
      'You must keep your login credentials and optional App Lock PIN confidential. You are responsible for activity under your account.',
      'Only upload bank statements, documents, or images that you own or are authorized to process.',
      'Do not attempt to abuse, reverse engineer, disrupt, or bypass security controls or rate limits on Nemo AI services.',
    ],
  },
  {
    title: '5. Prototype Availability & Changes',
    Icon: Database,
    bullets: [
      'Nemo AI is provided “as is” without warranties of uninterrupted availability or fitness for a particular purpose.',
      'We may update features, third-party AI integrations, or these terms from time to time. Material updates will be reflected in the Effective Date shown at the top of this page.',
      'Questions or privacy requests can be sent to support@nemoai.app.',
    ],
  },
];

export default function LegalScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const { colors, isDark } = useTheme();
  const [tab, setTab] = useState<LegalTab>(params.tab === 'terms' ? 'terms' : 'privacy');

  useEffect(() => {
    if (params.tab === 'terms' || params.tab === 'privacy') {
      setTab(params.tab);
    }
  }, [params.tab]);

  const sections = tab === 'privacy' ? PRIVACY_SECTIONS : TERMS_SECTIONS;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]} edges={['top', 'bottom']}>
      {/* Top Header */}
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          style={[styles.backBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          accessibilityLabel="Go back"
        >
          <ArrowLeft size={20} color={colors.heroDark} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={[styles.headerTitle, { color: colors.heroDark }]}>Legal & Privacy</Text>
          <Text style={[styles.headerSub, { color: colors.textMuted }]}>Effective {EFFECTIVE_DATE}</Text>
        </View>
      </View>

      {/* Segmented Switcher */}
      <View style={[styles.tabWrap, { backgroundColor: colors.surfaceMuted }]}>
        {(['privacy', 'terms'] as LegalTab[]).map((t) => {
          const active = tab === t;
          return (
            <Pressable
              key={t}
              style={[styles.tabBtn, active && { backgroundColor: colors.primary }]}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setTab(t);
              }}
            >
              <Text style={[styles.tabText, { color: active ? colors.onPrimary : colors.textSecondary }]}>
                {t === 'privacy' ? 'Privacy Policy' : 'Terms of Service'}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Trust Summary Banner */}
        <View
          style={[
            styles.summaryBanner,
            {
              backgroundColor: isDark ? 'rgba(14,165,164,0.14)' : colors.bannerTealBg,
              borderColor: colors.bannerTealBorder,
            },
          ]}
        >
          <View style={[styles.shieldBox, { backgroundColor: colors.primary }]}>
            {tab === 'privacy' ? (
              <ShieldCheck size={18} color={colors.onPrimary} />
            ) : (
              <FileText size={18} color={colors.onPrimary} />
            )}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.bannerTitle, { color: colors.heroDark }]}>
              {tab === 'privacy' ? 'Your financial data stays yours' : 'Plain-language Terms of Use'}
            </Text>
            <Text style={[styles.bannerSub, { color: colors.textSecondary }]}>
              {tab === 'privacy'
                ? 'Zero data selling, transparent AI usage, review-first bank PDF parsing, and 1-tap full account deletion.'
                : 'Built to keep budgeting clear, honest, and safe. Review these terms before creating your account.'}
            </Text>
          </View>
        </View>

        {/* Structured Legal Sections */}
        {sections.map(({ title, Icon, bullets }) => (
          <View
            key={title}
            style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <View style={styles.sectionHead}>
              <View style={[styles.iconBox, { backgroundColor: colors.primarySoft }]}>
                <Icon size={15} color={colors.primary} />
              </View>
              <Text style={[styles.sectionTitle, { color: colors.heroDark }]}>{title}</Text>
            </View>
            <View style={{ gap: 8 }}>
              {bullets.map((line) => (
                <View key={line} style={styles.bulletRow}>
                  <View style={[styles.bulletDot, { backgroundColor: colors.primary }]} />
                  <Text style={[styles.bulletText, { color: colors.textSecondary }]}>{line}</Text>
                </View>
              ))}
            </View>
          </View>
        ))}

        {/* Footer Note */}
        <View style={[styles.footerCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[styles.footerTitle, { color: colors.heroDark }]}>Need help or have a data request?</Text>
          <Text style={[styles.footerBody, { color: colors.textSecondary }]}>
            Contact support@nemoai.app or use Settings → Clear Chat History / Delete Account for immediate self-service control.
          </Text>
          <Pressable
            style={[styles.doneBtn, { backgroundColor: colors.primary }]}
            onPress={() => router.back()}
          >
            <Text style={[styles.doneBtnText, { color: colors.onPrimary }]}>Back to Nemo</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: Spacing.md,
    paddingTop: 8,
    paddingBottom: 6,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  headerTitle: { fontSize: 19, fontWeight: '800', letterSpacing: -0.3 },
  headerSub: { fontSize: 11.5, fontWeight: '600', marginTop: 1 },
  tabWrap: {
    flexDirection: 'row',
    marginHorizontal: Spacing.md,
    marginTop: 8,
    padding: 4,
    borderRadius: Radius.full,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 9.5,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabText: { fontSize: 13, fontWeight: '800' },
  scroll: { padding: Spacing.md, gap: 12, paddingBottom: 36 },
  summaryBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 15,
    borderRadius: 20,
    borderWidth: 1,
  },
  shieldBox: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  bannerTitle: { fontSize: 14.5, fontWeight: '800' },
  bannerSub: { fontSize: 12, lineHeight: 17.5, marginTop: 2 },
  card: {
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    gap: 11,
    ...Shadow.card,
  },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  iconBox: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { fontSize: 14.5, fontWeight: '800', flex: 1 },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 9 },
  bulletDot: { width: 5, height: 5, borderRadius: 3, marginTop: 7 },
  bulletText: { flex: 1, fontSize: 13, lineHeight: 19.5 },
  footerCard: {
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    gap: 8,
    marginTop: 4,
    ...Shadow.card,
  },
  footerTitle: { fontSize: 14, fontWeight: '800' },
  footerBody: { fontSize: 12.5, lineHeight: 18 },
  doneBtn: {
    marginTop: 6,
    paddingVertical: 13,
    borderRadius: Radius.full,
    alignItems: 'center',
  },
  doneBtnText: { fontSize: 14.5, fontWeight: '800' },
});
