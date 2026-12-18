// mobile/app/(tabs)/nemo.tsx
import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Audio } from 'expo-av';
import * as Haptics from 'expo-haptics';
import {
  History,
  Mic,
  Plus,
  Send,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  CheckCircle2,
  AlertTriangle,
  X,
} from 'lucide-react-native';
import { NemoMascot, NemoMood } from '../../src/components/NemoMascot';
import { API_BASE_URL, apiRequest, getStoredToken } from '../../src/services/api';
import { playNemoAudio, stopNemoSpeech } from '../../src/services/audio';
import { useFinanceStore } from '../../src/store/financeStore';
import { Colors, Radius, Shadow, Spacing } from '../../src/theme/tokens';

interface ToolActionCard {
  tool: string;
  status: 'success' | 'warning';
  title: string;
  subtitle: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mood?: NemoMood;
  tool_actions?: ToolActionCard[];
}

interface ChatSessionItem {
  id: string;
  title: string;
  last_message: string;
  updated_at: string;
}

const STARTER_PROMPTS = [
  'Where am I spending most this month?',
  'Can I afford ₹6,500 headphones right now?',
  'Log ₹350 expense for coffee today',
  'Set my Shopping budget to ₹4,000',
  'How much am I spending on subscriptions?',
];

export default function NemoChatScreen() {
  const fetchDashboard = useFinanceStore((s) => s.fetchDashboard);
  const listRef = useRef<FlatList>(null);

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessions, setSessions] = useState<ChatSessionItem[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [mood, setMood] = useState<NemoMood>('idle');
  const [voiceReplyOn, setVoiceReplyOn] = useState(true);
  const [recording, setRecording] = useState<Audio.Recording | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const loadSessions = useCallback(async () => {
    try {
      const res = await apiRequest<{ sessions: ChatSessionItem[] }>('/api/chat/sessions');
      setSessions(res.sessions);
    } catch {}
  }, []);

  const openSession = async (id: string) => {
    setHistoryOpen(false);
    setSessionId(id);
    setErrorMsg('');
    try {
      const res = await apiRequest<{ messages: ChatMessage[] }>(`/api/chat/sessions/${id}/messages`);
      setMessages(res.messages);
      const lastBot = [...res.messages].reverse().find((m) => m.role === 'assistant');
      setMood(lastBot?.mood || 'idle');
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not load conversation.');
    }
  };

  const startNewChat = () => {
    stopNemoSpeech();
    setSessionId(null);
    setMessages([]);
    setMood('idle');
    setHistoryOpen(false);
    setErrorMsg('');
  };

  const removeSession = async (id: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSessions((prev) => prev.filter((s) => s.id !== id));
    if (sessionId === id) startNewChat();
    await apiRequest(`/api/chat/sessions/${id}`, { method: 'DELETE' }).catch(() => {});
  };

  useFocusEffect(
    useCallback(() => {
      loadSessions();
      return () => {
        stopNemoSpeech();
      };
    }, [loadSessions])
  );

  const scrollToEnd = () => {
    setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 120);
  };

  const sendText = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || sending) return;

    setErrorMsg('');
    setInput('');
    const tempUserId = `u_${Date.now()}`;
    setMessages((prev) => [...prev, { id: tempUserId, role: 'user', content: text }]);
    setSending(true);
    setMood('thinking');
    scrollToEnd();

    try {
      const res = await apiRequest<{
        session_id: string;
        message: ChatMessage;
        did_mutate_finance: boolean;
        audio_base64: string | null;
      }>('/api/chat/message', {
        method: 'POST',
        body: JSON.stringify({ session_id: sessionId, message: text, speak: voiceReplyOn }),
      });

      setSessionId(res.session_id);
      setMessages((prev) => [...prev, res.message]);
      setMood(res.message.mood || 'idle');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      scrollToEnd();

      if (res.did_mutate_finance) {
        fetchDashboard();
      }
      if (voiceReplyOn) {
        playNemoAudio(res.audio_base64, res.message.content);
      }
      loadSessions();
    } catch (err: any) {
      setMood('concerned');
      setErrorMsg(err.message || 'Nemo could not reach the server. Please try again.');
    } finally {
      setSending(false);
    }
  };

  const startVoiceRecording = async () => {
    try {
      setErrorMsg('');
      await stopNemoSpeech();
      const perm = await Audio.requestPermissionsAsync();
      if (!perm.granted) {
        setErrorMsg('Allow microphone permission to talk to Nemo.');
        return;
      }
      await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
      const { recording: rec } = await Audio.Recording.createAsync(
        Audio.RecordingOptionsPresets.HIGH_QUALITY
      );
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      setRecording(rec);
      setMood('listening');
    } catch {
      setErrorMsg('Could not access microphone.');
    }
  };

  const stopAndSendVoice = async () => {
    if (!recording) return;
    setSending(true);
    setMood('thinking');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    try {
      await recording.stopAndUnloadAsync();
      const uri = recording.getURI();
      setRecording(null);
      if (!uri) throw new Error('Audio recording failed.');

      const token = await getStoredToken();
      const form = new FormData();
      if (sessionId) form.append('session_id', sessionId);
      form.append('speak', String(voiceReplyOn));
      form.append('audio', { uri, name: 'nemo_voice.m4a', type: 'audio/m4a' } as any);

      const response = await fetch(`${API_BASE_URL}/api/chat/voice`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: form,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || 'Voice chat failed.');

      setSessionId(data.session_id);
      setMessages((prev) => [
        ...prev,
        { id: `uv_${Date.now()}`, role: 'user', content: data.transcript },
        data.message,
      ]);
      setMood(data.message.mood || 'happy');
      scrollToEnd();

      if (data.did_mutate_finance) {
        fetchDashboard();
      }
      if (voiceReplyOn) {
        await playNemoAudio(data.audio_base64, data.message.content);
      }
      loadSessions();
    } catch (err: any) {
      setMood('concerned');
      setErrorMsg(err.message || 'Could not process voice message.');
    } finally {
      setSending(false);
    }
  };

  const renderMessage = ({ item }: { item: ChatMessage }) => {
    const isUser = item.role === 'user';
    return (
      <View style={[styles.msgWrap, isUser ? styles.msgWrapUser : styles.msgWrapBot]}>
        <View style={[styles.bubble, isUser ? styles.bubbleUser : styles.bubbleBot]}>
          <Text style={[styles.bubbleText, isUser ? styles.bubbleTextUser : styles.bubbleTextBot]}>
            {item.content}
          </Text>
        </View>

        {/* Inline Agentic Tool Action Confirmation Cards */}
        {!isUser && item.tool_actions && item.tool_actions.length > 0 ? (
          <View style={styles.actionStack}>
            {item.tool_actions.map((act, idx) => (
              <View
                key={`${item.id}_act_${idx}`}
                style={[
                  styles.actionCard,
                  act.status === 'warning' ? styles.actionCardWarn : styles.actionCardOk,
                ]}
              >
                {act.status === 'warning' ? (
                  <AlertTriangle size={16} color={Colors.warning} />
                ) : (
                  <CheckCircle2 size={16} color={Colors.success} />
                )}
                <View style={{ flex: 1 }}>
                  <Text style={styles.actionTitle}>{act.title}</Text>
                  <Text style={styles.actionSub}>{act.subtitle}</Text>
                </View>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* Top Companion Bar */}
      <View style={styles.header}>
        <Pressable style={styles.iconBtn} onPress={() => setHistoryOpen(true)}>
          <History size={20} color={Colors.text} />
        </Pressable>

        <View style={styles.headerCenter}>
          <NemoMascot mood={mood} size={46} showPulse={Boolean(recording) || sending} />
          <View>
            <Text style={styles.headerTitle}>Nemo AI</Text>
            <Text style={styles.headerSub}>
              {recording ? 'Listening...' : sending ? 'Thinking & checking data...' : 'Connected to your finances'}
            </Text>
          </View>
        </View>

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable
            style={styles.iconBtn}
            onPress={() => {
              if (voiceReplyOn) stopNemoSpeech();
              setVoiceReplyOn(!voiceReplyOn);
            }}
          >
            {voiceReplyOn ? <Volume2 size={19} color={Colors.primary} /> : <VolumeX size={19} color={Colors.textMuted} />}
          </Pressable>
          <Pressable style={styles.iconBtn} onPress={startNewChat}>
            <Plus size={20} color={Colors.text} />
          </Pressable>
        </View>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={80}
      >
        {messages.length === 0 ? (
          <ScrollView contentContainerStyle={styles.emptyStage} showsVerticalScrollIndicator={false}>
            <NemoMascot mood={mood} size={132} showPulse={Boolean(recording)} />
            <Text style={styles.emptyTitle}>Ask or tell Nemo anything</Text>
            <Text style={styles.emptySub}>
              I know your real income, budgets, subscriptions, and goals—and I can update them for you automatically.
            </Text>

            <View style={styles.starterWrap}>
              {STARTER_PROMPTS.map((q) => (
                <Pressable key={q} style={styles.starterChip} onPress={() => sendText(q)}>
                  <Text style={styles.starterText}>{q}</Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>
        ) : (
          <FlatList
            ref={listRef}
            data={messages}
            keyExtractor={(item) => item.id}
            renderItem={renderMessage}
            contentContainerStyle={styles.chatList}
            showsVerticalScrollIndicator={false}
          />
        )}

        {errorMsg ? <Text style={styles.errorBanner}>{errorMsg}</Text> : null}

        {/* Composer + Tap-to-Speak Voice Orb */}
        <View style={styles.composer}>
          <TextInput
            style={styles.textInput}
            placeholder={recording ? 'Listening to your voice...' : 'Ask Nemo or say "Log ₹250 lunch"...'}
            placeholderTextColor={Colors.textMuted}
            value={input}
            onChangeText={setInput}
            editable={!recording && !sending}
            onSubmitEditing={() => sendText()}
            returnKeyType="send"
          />

          {input.trim().length > 0 ? (
            <Pressable style={styles.sendBtn} onPress={() => sendText()} disabled={sending}>
              {sending ? <ActivityIndicator color="#FFF" size="small" /> : <Send size={18} color="#FFF" />}
            </Pressable>
          ) : (
            <Pressable
              style={[styles.micBtn, recording && styles.micBtnActive]}
              disabled={sending}
              onPress={recording ? stopAndSendVoice : startVoiceRecording}
            >
              {sending ? (
                <ActivityIndicator color="#FFF" size="small" />
              ) : recording ? (
                <Square size={18} color="#FFF" fill="#FFF" />
              ) : (
                <Mic size={20} color="#FFF" />
              )}
            </Pressable>
          )}
        </View>
      </KeyboardAvoidingView>

      {/* Conversation History Modal */}
      <Modal visible={historyOpen} transparent animationType="slide" onRequestClose={() => setHistoryOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.historySheet}>
            <View style={styles.historyHead}>
              <Text style={styles.historyTitle}>Conversation History</Text>
              <Pressable onPress={() => setHistoryOpen(false)}>
                <X size={22} color={Colors.textSecondary} />
              </Pressable>
            </View>

            <Pressable style={styles.newChatBtn} onPress={startNewChat}>
              <Plus size={16} color="#FFF" />
              <Text style={styles.newChatBtnText}>Start New Conversation</Text>
            </Pressable>

            <ScrollView contentContainerStyle={{ gap: 8, paddingTop: 10 }}>
              {sessions.length === 0 ? (
                <Text style={styles.noHistory}>No past conversations yet.</Text>
              ) : (
                sessions.map((s) => (
                  <Pressable
                    key={s.id}
                    style={[styles.sessionRow, sessionId === s.id && styles.sessionRowActive]}
                    onPress={() => openSession(s.id)}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.sessionTitle} numberOfLines={1}>{s.title}</Text>
                      <Text style={styles.sessionPreview} numberOfLines={1}>
                        {s.last_message || 'Tap to continue'}
                      </Text>
                    </View>
                    <Pressable onPress={() => removeSession(s.id)} style={{ padding: 6 }}>
                      <Trash2 size={16} color={Colors.danger} />
                    </Pressable>
                  </Pressable>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  headerCenter: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerTitle: { fontSize: 16, fontWeight: '800', color: Colors.text },
  headerSub: { fontSize: 11, color: Colors.textSecondary, fontWeight: '600' },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  emptyStage: { alignItems: 'center', padding: Spacing.lg, paddingTop: 28, gap: 12 },
  emptyTitle: { fontSize: 21, fontWeight: '800', color: Colors.text, marginTop: 6 },
  emptySub: { fontSize: 14, color: Colors.textSecondary, textAlign: 'center', lineHeight: 20 },
  starterWrap: { width: '100%', gap: 8, marginTop: 10 },
  starterChip: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: Radius.md,
  },
  starterText: { fontSize: 13, fontWeight: '600', color: Colors.heroDark },
  chatList: { padding: Spacing.md, gap: 12 },
  msgWrap: { maxWidth: '86%', gap: 6 },
  msgWrapUser: { alignSelf: 'flex-end' },
  msgWrapBot: { alignSelf: 'flex-start' },
  bubble: { paddingHorizontal: 14, paddingVertical: 11, borderRadius: 18 },
  bubbleUser: { backgroundColor: Colors.heroDark, borderBottomRightRadius: 4 },
  bubbleBot: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderBottomLeftRadius: 4,
  },
  bubbleText: { fontSize: 14, lineHeight: 21 },
  bubbleTextUser: { color: '#FFF', fontWeight: '500' },
  bubbleTextBot: { color: Colors.text },
  actionStack: { gap: 6 },
  actionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  actionCardOk: { backgroundColor: Colors.successSoft, borderColor: Colors.success },
  actionCardWarn: { backgroundColor: Colors.warningSoft, borderColor: Colors.warning },
  actionTitle: { fontSize: 13, fontWeight: '800', color: Colors.text },
  actionSub: { fontSize: 11, color: Colors.textSecondary, marginTop: 2 },
  errorBanner: {
    marginHorizontal: Spacing.md,
    marginBottom: 6,
    backgroundColor: Colors.dangerSoft,
    color: Colors.danger,
    padding: 10,
    borderRadius: Radius.sm,
    fontSize: 12,
    textAlign: 'center',
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: Spacing.sm,
    paddingHorizontal: Spacing.md,
    backgroundColor: Colors.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  textInput: {
    flex: 1,
    backgroundColor: Colors.bg,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.full,
    paddingHorizontal: 16,
    paddingVertical: 11,
    fontSize: 14,
    color: Colors.text,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.heroDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadow.floating,
  },
  micBtnActive: { backgroundColor: Colors.accent },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'flex-end' },
  historySheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: Spacing.lg,
    maxHeight: '78%',
  },
  historyHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  historyTitle: { fontSize: 18, fontWeight: '800', color: Colors.text },
  newChatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.primary,
    paddingVertical: 13,
    borderRadius: Radius.md,
  },
  newChatBtnText: { color: '#FFF', fontWeight: '700', fontSize: 14 },
  noHistory: { textAlign: 'center', color: Colors.textSecondary, marginVertical: 20 },
  sessionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 13,
    borderRadius: Radius.md,
    backgroundColor: Colors.bg,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  sessionRowActive: { borderColor: Colors.primary, backgroundColor: Colors.primarySoft },
  sessionTitle: { fontSize: 14, fontWeight: '700', color: Colors.text },
  sessionPreview: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
});