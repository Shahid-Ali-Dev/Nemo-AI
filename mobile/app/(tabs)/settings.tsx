// mobile/app/(tabs)/settings.tsx
import React, { useCallback, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import {
  Bell,
  ChevronRight,
  FileText,
  LogOut,
  Shield,
  Sliders,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react-native';
import { apiRequest } from '../../src/services/api';
import {
  NotificationPrefs,
  scheduleDemoSpendingAlert,
  syncLocalReminderSchedules,
} from '../../src/services/notifications';
import { useAuthStore } from '../../src/store/authStore';
import { Colors, Radius, Spacing } from '../../src/theme/tokens';

export default function SettingsScreen() {
  const router = useRouter();
  const { user, setUser, logout } = useAuthStore();

  const [fullName, setFullName] = useState(user?.full_name || '');
  const [currency, setCurrency] = useState(user?.currency || 'INR');
  const [prefs, setPrefs] = useState<NotificationPrefs>({
    budget_reminders: true,
    savings_reminders: true,
    spending_alerts: true,
    monthly_summary: true,
    spending_alert_threshold: 80,
  });

  const [toast, setToast] = useState('');
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'clear_chats' | 'delete_account' | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3200);
  };

  useFocusEffect(
    useCallback(() => {
      apiRequest<NotificationPrefs>('/api/settings/notifications')
        .then((data) => setPrefs(data))
        .catch(() => {});
    }, [])
  );

  const saveProfile = async () => {
    if (!fullName.trim()) return;
    try {
      const res = await apiRequest<{ user: any }>('/api/settings/profile', {
        method: 'PUT',
        body: JSON.stringify({ full_name: fullName.trim(), currency }),
      });
      setUser(res.user);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast('Profile updated.');
    } catch (err: any) {
      showToast(err.message || 'Could not update profile.');
    }
  };

  const togglePref = async (key: keyof Omit<NotificationPrefs, 'spending_alert_threshold'>) => {
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    Haptics.selectionAsync();
    try {
      await apiRequest('/api/settings/notifications', {
        method: 'PUT',
        body: JSON.stringify(next),
      });
      await syncLocalReminderSchedules(next);
    } catch {}
  };

  const triggerTestNotification = async () => {
    try {
      await scheduleDemoSpendingAlert(5);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast('Alert scheduled! Close the app now — fires in 5 seconds.');
    } catch (err: any) {
      showToast(err.message || 'Permission required for notifications.');
    }
  };

  const executeConfirmedAction = async () => {
    const action = confirmAction;
    setConfirmAction(null);
    if (action === 'clear_chats') {
      await apiRequest('/api/chat/sessions', { method: 'DELETE' });
      showToast('All Nemo conversation history cleared.');
    } else if (action === 'delete_account') {
      await apiRequest('/api/settings/account', { method: 'DELETE' });
      await logout();
      router.replace('/');
    }
  };

  const handleLogout = async () => {
    await logout();
    router.replace('/');
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Text style={styles.title}>Settings</Text>

        {toast ? (
          <View style={styles.toast}>
            <Text style={styles.toastText}>{toast}</Text>
          </View>
        ) : null}

        {/* Profile Information */}
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <UserIcon size={17} color={Colors.primary} />
            <Text style={styles.cardTitle}>Profile Information</Text>
          </View>
          <Text style={styles.label}>Full Name</Text>
          <TextInput style={styles.input} value={fullName} onChangeText={setFullName} />
          <Text style={styles.label}>Email</Text>
          <Text style={styles.readOnlyText}>{user?.email}</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
            {['INR', 'USD', 'EUR', 'GBP'].map((c) => (
              <Pressable
                key={c}
                style={[styles.currChip, currency === c && styles.currChipActive]}
                onPress={() => setCurrency(c)}
              >
                <Text style={[styles.currText, currency === c && styles.currTextActive]}>{c}</Text>
              </Pressable>
            ))}
          </View>
          <Pressable style={styles.saveBtn} onPress={saveProfile}>
            <Text style={styles.saveBtnText}>Save Profile</Text>
          </Pressable>
        </View>

        {/* Financial Information */}
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <Sliders size={17} color={Colors.primary} />
            <Text style={styles.cardTitle}>Financial Setup</Text>
          </View>
          <Pressable style={styles.rowItem} onPress={() => router.push('/(onboarding)')}>
            <Text style={styles.rowText}>Edit Financial Profile & Onboarding Answers</Text>
            <ChevronRight size={18} color={Colors.textMuted} />
          </Pressable>
          <Pressable style={styles.rowItem} onPress={() => router.push('/(onboarding)/statement')}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <FileText size={16} color={Colors.textSecondary} />
              <Text style={styles.rowText}>Upload New Bank Statement PDF</Text>
            </View>
            <ChevronRight size={18} color={Colors.textMuted} />
          </Pressable>
        </View>

        {/* Notification Preferences */}
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <Bell size={17} color={Colors.primary} />
            <Text style={styles.cardTitle}>Reminders & Alerts</Text>
          </View>

          {(
            [
              ['budget_reminders', 'Monthly Budget Check-Ins'],
              ['savings_reminders', 'Savings Goal Reminders'],
              ['spending_alerts', 'Spending Limit Alerts (80%+)'],
              ['monthly_summary', 'Monthly Financial Summary'],
            ] as const
          ).map(([key, label]) => (
            <View key={key} style={styles.switchRow}>
              <Text style={styles.rowText}>{label}</Text>
              <Switch
                value={prefs[key]}
                onValueChange={() => togglePref(key)}
                trackColor={{ true: Colors.primary, false: Colors.border }}
              />
            </View>
          ))}

          <Pressable style={styles.testNotifBtn} onPress={triggerTestNotification}>
            <Text style={styles.testNotifText}>Send Test Spending Alert (5s delay)</Text>
          </Pressable>
        </View>

        {/* Data, Privacy & Account */}
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <Shield size={17} color={Colors.primary} />
            <Text style={styles.cardTitle}>Privacy & Account</Text>
          </View>

          <Pressable style={styles.rowItem} onPress={() => setPrivacyOpen(true)}>
            <Text style={styles.rowText}>Privacy & AI Data Policy</Text>
            <ChevronRight size={18} color={Colors.textMuted} />
          </Pressable>

          <Pressable style={styles.rowItem} onPress={() => setConfirmAction('clear_chats')}>
            <Text style={styles.rowText}>Clear All Nemo Conversation History</Text>
            <Trash2 size={16} color={Colors.warning} />
          </Pressable>

          <Pressable style={styles.rowItem} onPress={handleLogout}>
            <Text style={[styles.rowText, { color: Colors.heroDark, fontWeight: '700' }]}>Log Out</Text>
            <LogOut size={16} color={Colors.heroDark} />
          </Pressable>

          <Pressable style={styles.rowItem} onPress={() => setConfirmAction('delete_account')}>
            <Text style={[styles.rowText, { color: Colors.danger, fontWeight: '700' }]}>Delete Account</Text>
            <Trash2 size={16} color={Colors.danger} />
          </Pressable>
        </View>
      </ScrollView>

      {/* Privacy Modal */}
      <Modal visible={privacyOpen} transparent animationType="fade" onRequestClose={() => setPrivacyOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.dialog}>
            <View style={styles.dialogHead}>
              <Text style={styles.dialogTitle}>Privacy & AI Transparency</Text>
              <Pressable onPress={() => setPrivacyOpen(false)}><X size={20} color={Colors.textSecondary} /></Pressable>
            </View>
            <Text style={styles.dialogBody}>
              • Your transactions, budgets, and profile are stored securely in your private account and used solely to personalize Nemo's financial answers.{'\n\n'}
              • Bank PDF statements are parsed in memory to extract transactions—you review and approve every line before saving.{'\n\n'}
              • Nemo is grounded strictly in your recorded data and distinguishes Actual transactions from onboarding Estimates.{'\n\n'}
              • You can wipe your conversation history or delete your entire account at any time.
            </Text>
            <Pressable style={styles.saveBtn} onPress={() => setPrivacyOpen(false)}>
              <Text style={styles.saveBtnText}>Got It</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Custom Confirmation Modal */}
      <Modal visible={confirmAction !== null} transparent animationType="fade" onRequestClose={() => setConfirmAction(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.dialog}>
            <Text style={styles.dialogTitle}>
              {confirmAction === 'delete_account' ? 'Delete Account?' : 'Clear All Chat History?'}
            </Text>
            <Text style={styles.dialogBody}>
              {confirmAction === 'delete_account'
                ? 'This permanently removes your financial profile, transactions, budgets, and Nemo conversations.'
                : 'This deletes all saved conversations with Nemo. Your transactions and budgets will remain untouched.'}
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable style={styles.cancelBtn} onPress={() => setConfirmAction(null)}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>
              <Pressable style={styles.dangerBtn} onPress={executeConfirmedAction}>
                <Text style={styles.saveBtnText}>Confirm</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.bg },
  scroll: { padding: Spacing.lg, gap: 14, paddingBottom: 36 },
  title: { fontSize: 22, fontWeight: '800', color: Colors.text },
  toast: { backgroundColor: Colors.heroDark, padding: 12, borderRadius: Radius.md },
  toastText: { color: '#FFF', fontSize: 13, fontWeight: '600', textAlign: 'center' },
  card: { backgroundColor: Colors.surface, borderRadius: Radius.lg, padding: 16, borderWidth: 1, borderColor: Colors.border, gap: 10 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  cardTitle: { fontSize: 15, fontWeight: '800', color: Colors.text },
  label: { fontSize: 12, fontWeight: '700', color: Colors.textSecondary },
  readOnlyText: { fontSize: 14, color: Colors.textMuted },
  input: { backgroundColor: Colors.bg, borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.md, paddingHorizontal: 14, paddingVertical: 11, fontSize: 14, color: Colors.text },
  currChip: { backgroundColor: Colors.bg, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 12, paddingVertical: 6, borderRadius: Radius.full },
  currChipActive: { backgroundColor: Colors.heroDark, borderColor: Colors.heroDark },
  currText: { fontSize: 12, fontWeight: '700', color: Colors.text },
  currTextActive: { color: '#FFF' },
  saveBtn: { backgroundColor: Colors.primary, paddingVertical: 13, borderRadius: Radius.md, alignItems: 'center', marginTop: 4 },
  saveBtnText: { color: '#FFF', fontSize: 14, fontWeight: '700' },
  rowItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10, borderTopWidth: 1, borderTopColor: Colors.surfaceMuted },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6, borderTopWidth: 1, borderTopColor: Colors.surfaceMuted },
  rowText: { fontSize: 14, fontWeight: '600', color: Colors.text, flex: 1 },
  testNotifBtn: { backgroundColor: Colors.primarySoft, paddingVertical: 12, borderRadius: Radius.md, alignItems: 'center', marginTop: 4 },
  testNotifText: { color: Colors.primary, fontSize: 13, fontWeight: '800' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.5)', justifyContent: 'center', padding: Spacing.lg },
  dialog: { backgroundColor: Colors.surface, borderRadius: Radius.lg, padding: 20, gap: 14 },
  dialogHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  dialogTitle: { fontSize: 17, fontWeight: '800', color: Colors.text },
  dialogBody: { fontSize: 13, lineHeight: 20, color: Colors.textSecondary },
  cancelBtn: { flex: 1, backgroundColor: Colors.surfaceMuted, paddingVertical: 13, borderRadius: Radius.md, alignItems: 'center' },
  cancelBtnText: { color: Colors.text, fontWeight: '700' },
  dangerBtn: { flex: 1, backgroundColor: Colors.danger, paddingVertical: 13, borderRadius: Radius.md, alignItems: 'center' },
});