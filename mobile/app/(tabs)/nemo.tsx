// mobile/app/(tabs)/nemo.tsx
import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Audio } from 'expo-av';
import * as Haptics from 'expo-haptics';
import {
  AlertTriangle,
  AudioLines,
  Check,
  CheckCircle2,
  Copy,
  History,
  Mic,
  Plus,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react-native';
import { NemoMascot, NemoMood } from '../../src/components/NemoMascot';
import { MarkdownMessage } from '../../src/components/MarkdownMessage';
import { VoiceWaveform } from '../../src/components/VoiceWaveform';
import { API_BASE_URL, apiRequest, appendFileToFormData, getStoredToken } from '../../src/services/api';
import { playNemoAudio, stopNemoSpeech } from '../../src/services/audio';
import { playFeedback } from '../../src/services/feedback';
import { useFinanceStore } from '../../src/store/financeStore';
import { useAuthStore } from '../../src/store/authStore';
import { useAppPrefsStore } from '../../src/store/themeStore';
import { useTheme } from '../../src/theme/useTheme';
import { Colors, Radius, Shadow, Spacing } from '../../src/theme/tokens';
import { getCurrencySymbol } from '../../src/utils/format';

interface ToolActionCard {
  tool: string;
  status: 'success' | 'warning';
  title: string;
  subtitle: string;
  entity_id?: string;
  undone?: boolean;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mood?: NemoMood;
  tool_actions?: ToolActionCard[];
  follow_ups?: string[];
}

interface ChatSessionItem {
  id: string;
  title: string;
  last_message: string;
  updated_at: string;
}

export default function NemoChatScreen() {
  const { colors, isDark } = useTheme();
  const nemoVoice = useAppPrefsStore((s) => s.nemoVoice);
  const router = useRouter();
  const params = useLocalSearchParams<{ prompt?: string }>();
  const insets = useSafeAreaInsets();
  const userCurrency = useAuthStore((s) => s.user?.currency);
  const { dashboard, fetchDashboard } = useFinanceStore();
  const currency = dashboard?.currency || userCurrency || 'INR';
  const symbol = getCurrencySymbol(currency);

  const starterPrompts = [
    'Give me a full breakdown of my spending this month',
    `Can I afford a ${symbol}${currency === 'INR' ? '6,500' : '150'} purchase right now?`,
    `Log ${symbol}${currency === 'INR' ? '350' : '6'} expense for coffee today`,
    `Set my Shopping budget to ${symbol}${currency === 'INR' ? '4,000' : '250'}`,
    'Audit my subscriptions and recurring bills',
  ];

  const listRef = useRef<FlatList>(null);
  const handledPromptRef = useRef<string | null>(null);
  const ttsCacheRef = useRef<Record<string, string | null>>({});

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessions, setSessions] = useState<ChatSessionItem[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [mood, setMood] = useState<NemoMood>('idle');
  const [recording, setRecording] = useState<Audio.Recording | null>(null);
  const [recordSecs, setRecordSecs] = useState(0);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Per-message speech & copy state
  const [loadingSpeechId, setLoadingSpeechId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    const token = await getStoredToken();
    if (!token) return;
    try {
      const res = await apiRequest<{ sessions: ChatSessionItem[] }>('/api/chat/sessions');
      setSessions(res.sessions);
    } catch {}
  }, []);

  const stopAnySpeech = useCallback(async () => {
    setLoadingSpeechId(null);
    setSpeakingId(null);
    await stopNemoSpeech();
  }, []);

  const toggleSpeakMessage = async (msg: ChatMessage) => {
    Haptics.selectionAsync().catch(() => {});
    // Tapping the currently speaking or loading message stops it
    if (speakingId === msg.id || loadingSpeechId === msg.id) {
      await stopAnySpeech();
      return;
    }

    await stopAnySpeech();
    setLoadingSpeechId(msg.id);

    try {
      let audioB64: string | null | undefined = ttsCacheRef.current[`${msg.id}_${nemoVoice}`];
      if (audioB64 === undefined) {
        const res = await apiRequest<{ audio_base64: string | null }>('/api/voice/tts', {
          method: 'POST',
          body: JSON.stringify({ text: msg.content, voice: nemoVoice }),
        }).catch(() => ({ audio_base64: null }));
        audioB64 = res.audio_base64;
        ttsCacheRef.current[`${msg.id}_${nemoVoice}`] = audioB64;
      }

      setLoadingSpeechId(null);
      setSpeakingId(msg.id);
      await playNemoAudio(audioB64, msg.content, () => {
        setSpeakingId((curr) => (curr === msg.id ? null : curr));
      });
    } catch {
      setLoadingSpeechId(null);
      setSpeakingId(null);
    }
  };

  const copyMessageText = async (msg: ChatMessage) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(msg.content);
      }
      Haptics.selectionAsync().catch(() => {});
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId((curr) => (curr === msg.id ? null : curr)), 1600);
    } catch {}
  };

  const openSession = async (id: string) => {
    await stopAnySpeech();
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
    stopAnySpeech();
    setSessionId(null);
    setMessages([]);
    setMood('idle');
    setHistoryOpen(false);
    setErrorMsg('');
  };

  const removeSession = async (id: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setSessions((prev) => prev.filter((s) => s.id !== id));
    if (sessionId === id) startNewChat();
    await apiRequest(`/api/chat/sessions/${id}`, { method: 'DELETE' }).catch(() => {});
  };

  useFocusEffect(
    useCallback(() => {
      loadSessions();
      return () => {
        stopAnySpeech();
      };
    }, [loadSessions, stopAnySpeech])
  );

  const scrollToEnd = () => {
    setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 140);
  };

  const sendText = useCallback(
    async (overrideText?: string) => {
      const text = (overrideText ?? input).trim();
      if (!text || sending) return;

      await stopAnySpeech();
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
        }>('/api/chat/message', {
          method: 'POST',
          body: JSON.stringify({ session_id: sessionId, message: text, speak: false }),
        });

        setSessionId(res.session_id);
        setMessages((prev) => [...prev, res.message]);
        setMood(res.message.mood || 'idle');
        playFeedback('success');
        scrollToEnd();

        if (res.did_mutate_finance) {
          fetchDashboard();
        }
        loadSessions();
      } catch (err: any) {
        setMood('concerned');
        setErrorMsg(err.message || 'Nemo could not reach the server. Please try again.');
      } finally {
        setSending(false);
      }
    },
    [input, sending, sessionId, fetchDashboard, loadSessions, stopAnySpeech]
  );

  // Auto-send prompt passed from Dashboard quick-prompt chips
  useEffect(() => {
    if (params.prompt && handledPromptRef.current !== params.prompt) {
      handledPromptRef.current = params.prompt;
      const incoming = params.prompt;
      router.setParams({ prompt: undefined } as any);
      setTimeout(() => {
        sendText(incoming);
      }, 150);
    }
  }, [params.prompt, router, sendText]);

  // Live recording timer
  useEffect(() => {
    if (!recording) {
      setRecordSecs(0);
      return;
    }
    const timer = setInterval(() => setRecordSecs((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [recording]);

  const cancelVoiceRecording = async () => {
    if (!recording) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    try {
      await recording.stopAndUnloadAsync();
    } catch {}
    setRecording(null);
    setMood('idle');
  };

  const undoToolTransaction = async (msgId: string, actIdx: number, entityId: string) => {
    playFeedback('delete');
    try {
      await apiRequest(`/api/finance/transactions/${entityId}`, { method: 'DELETE' });
      setMessages((prev) =>
        prev.map((m) =>
          m.id !== msgId
            ? m
            : {
                ...m,
                tool_actions: (m.tool_actions || []).map((a, idx) =>
                  idx === actIdx ? { ...a, undone: true, title: `Undid: ${a.title}` } : a
                ),
              }
        )
      );
      fetchDashboard();
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not undo transaction.');
    }
  };

  const startVoiceRecording = async () => {
    try {
      setErrorMsg('');
      await stopAnySpeech();
      const perm = await Audio.requestPermissionsAsync();
      if (!perm.granted) {
        setErrorMsg('Allow microphone permission to talk to Nemo.');
        return;
      }
      await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
      const { recording: rec } = await Audio.Recording.createAsync(
        Audio.RecordingOptionsPresets.HIGH_QUALITY
      );
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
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
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    try {
      await recording.stopAndUnloadAsync();
      const uri = recording.getURI();
      setRecording(null);
      if (!uri) throw new Error('Audio recording failed.');

      const token = await getStoredToken();
      const form = new FormData();
      if (sessionId) form.append('session_id', sessionId);
      form.append('speak', 'false');
      await appendFileToFormData(form, 'audio', { uri, name: 'nemo_voice.m4a', type: 'audio/m4a' });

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
      loadSessions();
    } catch (err: any) {
      setMood('concerned');
      setErrorMsg(err.message || 'Could not process voice message.');
    } finally {
      setSending(false);
    }
  };

  const renderMessage = ({ item, index }: { item: ChatMessage; index: number }) => {
    const isUser = item.role === 'user';
    const isSpeaking = speakingId === item.id;
    const isLoadingTts = loadingSpeechId === item.id;
    const isCopied = copiedId === item.id;
    const isLast = index === messages.length - 1;

    return (
      <View style={[styles.msgWrap, isUser ? styles.msgWrapUser : styles.msgWrapBot]}>
        <View style={[styles.bubble, isUser ? { backgroundColor: colors.primary, borderBottomRightRadius: 5 } : { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderBottomLeftRadius: 5, ...Shadow.card }]}>
          {isUser ? (
            <Text style={[styles.bubbleTextUser, { color: colors.onPrimary }]}>{item.content}</Text>
          ) : (
            <MarkdownMessage content={item.content} />
          )}
        </View>

        {/* Inline Interactive Agentic Tool Action Confirmation Cards */}
        {!isUser && item.tool_actions && item.tool_actions.length > 0 ? (
          <View style={styles.actionStack}>
            {item.tool_actions.map((act, idx) => (
              <View
                key={`${item.id}_act_${idx}`}
                style={[
                  styles.actionCard,
                  act.undone
                    ? styles.actionCardUndone
                    : act.status === 'warning'
                    ? styles.actionCardWarn
                    : styles.actionCardOk,
                ]}
              >
                {act.status === 'warning' ? (
                  <AlertTriangle size={16} color={Colors.warning} />
                ) : (
                  <CheckCircle2 size={16} color={act.undone ? Colors.textMuted : Colors.success} />
                )}
                <View style={{ flex: 1 }}>
                  <Text style={[styles.actionTitle, act.undone && { color: Colors.textMuted, textDecorationLine: 'line-through' }]}>
                    {act.title}
                  </Text>
                  <Text style={styles.actionSub}>{act.subtitle}</Text>
                </View>
                {act.tool === 'log_transaction' && act.entity_id && !act.undone ? (
                  <Pressable
                    style={styles.undoChip}
                    onPress={() => undoToolTransaction(item.id, idx, act.entity_id!)}
                  >
                    <RotateCcw size={11} color={Colors.heroDark} />
                    <Text style={styles.undoChipText}>Undo</Text>
                  </Pressable>
                ) : act.tool === 'update_category_budget' || act.tool === 'create_or_update_savings_goal' ? (
                  <Pressable
                    style={styles.undoChip}
                    onPress={() => router.push('/(tabs)/budgets')}
                  >
                    <Text style={styles.undoChipText}>View</Text>
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}

        {/* Per-Message Action Bar (Speak / Stop & Copy) */}
        {!isUser ? (
          <View style={styles.msgActions}>
            <Pressable
              style={[styles.msgActionBtn, (isSpeaking || isLoadingTts) && styles.msgActionBtnActive]}
              onPress={() => toggleSpeakMessage(item)}
              accessibilityLabel={isSpeaking ? 'Stop speaking' : 'Listen to Nemo reply'}
            >
              {isLoadingTts ? (
                <ActivityIndicator size={12} color={Colors.primary} />
              ) : isSpeaking ? (
                <Square size={11} color="#FFF" fill="#FFF" />
              ) : (
                <Volume2 size={13} color={Colors.primary} />
              )}
              <Text style={[styles.msgActionText, isSpeaking && { color: '#FFF' }]}>
                {isLoadingTts ? 'Loading' : isSpeaking ? 'Stop' : 'Speak'}
              </Text>
            </Pressable>

            {Platform.OS === 'web' ? (
              <Pressable
                style={styles.msgActionIconBtn}
                onPress={() => copyMessageText(item)}
                accessibilityLabel="Copy reply"
              >
                {isCopied ? (
                  <Check size={13} color={Colors.success} />
                ) : (
                  <Copy size={13} color={Colors.textMuted} />
                )}
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {/* Contextual Follow-Up Chips below latest Nemo reply */}
        {!isUser && isLast && !sending && item.follow_ups && item.follow_ups.length > 0 ? (
          <View style={styles.followUpWrap}>
            {item.follow_ups.map((q) => (
              <Pressable
                key={q}
                style={styles.followUpChip}
                onPress={() => sendText(q)}
              >
                <Sparkles size={11} color={Colors.primary} />
                <Text style={styles.followUpText}>{q}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
    );
  };

  // Reserve room above the floating pill bottom tab bar
  const tabBarClearance = Math.max(insets.bottom, 12) + 84;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]} edges={['top']}>
      {/* Clean Top Companion Bar */}
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <Pressable style={[styles.iconBtn, { backgroundColor: colors.bg, borderColor: colors.border }]} onPress={() => setHistoryOpen(true)}>
          <History size={19} color={colors.heroDark} />
        </Pressable>

        <View style={styles.headerCenter}>
          <NemoMascot
            mood={mood}
            size={48}
            showShadow={false}
            showPulse={Boolean(recording) || sending}
            darkSurface={isDark}
            interactive
          />
          <View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Text style={[styles.headerTitle, { color: colors.heroDark }]}>Nemo AI</Text>
              <View style={[styles.onlineDot, { backgroundColor: colors.success }]} />
            </View>
            <Text style={[styles.headerSub, { color: colors.textSecondary }]}>
              {recording
                ? 'Listening to you...'
                : sending
                ? 'Analyzing your numbers...'
                : 'Tap speaker on any reply'}
            </Text>
          </View>
        </View>

        <View style={{ flexDirection: 'row', gap: 7 }}>
          <Pressable
            style={[styles.liveVoiceBtn, { backgroundColor: colors.primary }]}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
              router.push({
                pathname: '/live-voice',
                params: sessionId ? { sessionId } : {},
              } as any);
            }}
            accessibilityLabel="Start real-time voice conversation with Nemo"
          >
            <AudioLines size={15} color={colors.onPrimary} />
            <Text style={[styles.liveVoiceBtnText, { color: colors.onPrimary }]}>Live</Text>
          </Pressable>
          <Pressable style={[styles.iconBtn, { backgroundColor: colors.bg, borderColor: colors.border }]} onPress={startNewChat}>
            <Plus size={19} color={colors.heroDark} />
          </Pressable>
        </View>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
      >
        {messages.length === 0 ? (
          <ScrollView contentContainerStyle={styles.emptyStage} showsVerticalScrollIndicator={false}>
            <NemoMascot
              mood={mood}
              size={146}
              showPulse={Boolean(recording)}
              showShadow
              showEffects
              darkSurface={isDark}
              interactive
            />
            <Text style={[styles.emptyTitle, { color: colors.heroDark }]}>Ask or tell Nemo anything</Text>
            <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
              Get structured tables, budget breakdowns, affordability checks, and instant actions grounded in your live data.
            </Text>

            <View style={styles.starterWrap}>
              {starterPrompts.map((q) => (
                <Pressable
                  key={q}
                  style={[styles.starterChip, { backgroundColor: colors.surface, borderColor: colors.border }]}
                  onPress={() => sendText(q)}
                >
                  <Sparkles size={14} color={colors.primary} />
                  <Text style={[styles.starterText, { color: colors.heroDark }]}>{q}</Text>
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
            ListFooterComponent={
              sending ? (
                <View style={styles.thinkingRow}>
                  <NemoMascot mood="thinking" size={34} showShadow={false} />
                  <View style={styles.thinkingBubble}>
                    <ActivityIndicator size="small" color={Colors.primary} />
                    <Text style={styles.thinkingText}>Nemo is crunching your numbers...</Text>
                  </View>
                </View>
              ) : undefined
            }
          />
        )}

        {errorMsg ? <Text style={styles.errorBanner}>{errorMsg}</Text> : null}

        {/* Composer positioned cleanly above floating tab bar */}
        <View style={[styles.composerWrap, { paddingBottom: tabBarClearance, backgroundColor: colors.bg }]}>
          <View style={[styles.composer, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {recording ? (
              <View style={styles.recordingBar}>
                <Pressable style={styles.cancelRecBtn} onPress={cancelVoiceRecording} hitSlop={8}>
                  <X size={16} color={Colors.textSecondary} />
                </Pressable>
                <VoiceWaveform />
                <Text style={styles.recTimer}>
                  {Math.floor(recordSecs / 60)}:{String(recordSecs % 60).padStart(2, '0')}
                </Text>
                <Pressable style={[styles.micBtn, styles.micBtnActive]} onPress={stopAndSendVoice}>
                  <Square size={15} color="#FFF" fill="#FFF" />
                </Pressable>
              </View>
            ) : (
              <>
                <TextInput
                  style={[styles.textInput, { color: colors.text }]}
                  placeholder={`Ask Nemo or "Log ${symbol}250 lunch"...`}
                  placeholderTextColor={colors.textMuted}
                  value={input}
                  onChangeText={setInput}
                  editable={!sending}
                  onSubmitEditing={() => sendText()}
                  returnKeyType="send"
                />

                {input.trim().length > 0 ? (
                  <Pressable style={[styles.sendBtn, { backgroundColor: colors.primary }]} onPress={() => sendText()} disabled={sending}>
                    {sending ? (
                      <ActivityIndicator color={colors.onPrimary} size="small" />
                    ) : (
                      <Send size={18} color={colors.onPrimary} />
                    )}
                  </Pressable>
                ) : (
                  <Pressable
                    style={styles.micBtn}
                    disabled={sending}
                    onPress={startVoiceRecording}
                  >
                    {sending ? (
                      <ActivityIndicator color="#FFF" size="small" />
                    ) : (
                      <Mic size={20} color="#FFF" />
                    )}
                  </Pressable>
                )}
              </>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>

      {/* Conversation History Modal */}
      <Modal
        visible={historyOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setHistoryOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.historySheet}>
            <View style={styles.historyHead}>
              <Text style={styles.historyTitle}>Conversation History</Text>
              <Pressable onPress={() => setHistoryOpen(false)} hitSlop={8}>
                <X size={22} color={Colors.textSecondary} />
              </Pressable>
            </View>

            <Pressable style={styles.newChatBtn} onPress={startNewChat}>
              <Plus size={16} color="#FFF" />
              <Text style={styles.newChatBtnText}>Start New Conversation</Text>
            </Pressable>

            <View style={styles.historySearchBox}>
              <Search size={14} color={Colors.textMuted} />
              <TextInput
                style={styles.historySearchInput}
                placeholder="Search past chats..."
                placeholderTextColor={Colors.textMuted}
                value={historySearch}
                onChangeText={setHistorySearch}
              />
            </View>

            <ScrollView contentContainerStyle={{ gap: 8, paddingTop: 10, paddingBottom: 16 }}>
              {sessions.filter(
                (s) =>
                  !historySearch.trim() ||
                  s.title.toLowerCase().includes(historySearch.toLowerCase()) ||
                  (s.last_message || '').toLowerCase().includes(historySearch.toLowerCase())
              ).length === 0 ? (
                <Text style={styles.noHistory}>
                  {historySearch.trim() ? 'No matching conversations.' : 'No past conversations yet.'}
                </Text>
              ) : (
                sessions
                  .filter(
                    (s) =>
                      !historySearch.trim() ||
                      s.title.toLowerCase().includes(historySearch.toLowerCase()) ||
                      (s.last_message || '').toLowerCase().includes(historySearch.toLowerCase())
                  )
                  .map((s) => (
                  <Pressable
                    key={s.id}
                    style={[styles.sessionRow, sessionId === s.id && styles.sessionRowActive]}
                    onPress={() => openSession(s.id)}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.sessionTitle} numberOfLines={1}>
                        {s.title}
                      </Text>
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
  headerCenter: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  onlineDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: Colors.success },
  headerTitle: { fontSize: 16, fontWeight: '800', color: Colors.heroDark },
  headerSub: { fontSize: 11, color: Colors.textSecondary, fontWeight: '600' },
  liveVoiceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    height: 38,
    borderRadius: 19,
  },
  liveVoiceBtnText: { fontSize: 12, fontWeight: '800' },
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
  emptyStage: { alignItems: 'center', padding: Spacing.lg, paddingTop: 22, gap: 10, paddingBottom: 20 },
  emptyTitle: { fontSize: 22, fontWeight: '800', color: Colors.heroDark, marginTop: 4 },
  emptySub: { fontSize: 13.5, color: Colors.textSecondary, textAlign: 'center', lineHeight: 20 },
  starterWrap: { width: '100%', gap: 8, marginTop: 8 },
  starterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 16,
    ...Shadow.card,
  },
  starterText: { fontSize: 13, fontWeight: '700', color: Colors.heroDark, flex: 1 },
  chatList: { padding: Spacing.md, gap: 14, paddingBottom: 18 },
  msgWrap: { gap: 6 },
  msgWrapUser: { alignSelf: 'flex-end', maxWidth: '82%' },
  msgWrapBot: { alignSelf: 'flex-start', maxWidth: '94%' },
  bubble: { paddingHorizontal: 15, paddingVertical: 12, borderRadius: 20 },
  bubbleUser: { backgroundColor: Colors.heroDark, borderBottomRightRadius: 5 },
  bubbleBot: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderBottomLeftRadius: 5,
    ...Shadow.card,
  },
  bubbleTextUser: { fontSize: 14, lineHeight: 21, color: '#FFF', fontWeight: '500' },
  msgActions: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 4 },
  msgActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Colors.primarySoft,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: '#C1ECEA',
  },
  msgActionBtnActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  msgActionText: { fontSize: 11, fontWeight: '800', color: Colors.primaryDark },
  msgActionIconBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thinkingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  thinkingBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 18,
  },
  thinkingText: { fontSize: 12.5, fontWeight: '600', color: Colors.textSecondary },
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
  actionCardUndone: { backgroundColor: Colors.surfaceMuted, borderColor: Colors.border },
  undoChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  undoChipText: { fontSize: 11, fontWeight: '800', color: Colors.heroDark },
  followUpWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  followUpChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: '#C1ECEA',
    paddingHorizontal: 11,
    paddingVertical: 6.5,
    borderRadius: Radius.full,
  },
  followUpText: { fontSize: 11.5, fontWeight: '700', color: Colors.heroDark },
  recordingBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  cancelRecBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recTimer: { fontSize: 13.5, fontWeight: '800', color: Colors.accent, fontVariant: ['tabular-nums'] },
  historySearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.bg,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: Platform.OS === 'ios' ? 9 : 5,
    marginTop: 10,
  },
  historySearchInput: { flex: 1, fontSize: 13, color: Colors.text },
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
    fontWeight: '600',
  },
  composerWrap: {
    paddingHorizontal: 14,
    paddingTop: 6,
    backgroundColor: Colors.bg,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 6,
    paddingLeft: 14,
    backgroundColor: Colors.surface,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    ...Shadow.card,
  },
  textInput: {
    flex: 1,
    paddingVertical: 8,
    fontSize: 14,
    color: Colors.text,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: Colors.heroDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadow.floating,
  },
  micBtnActive: { backgroundColor: Colors.accent },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.48)', justifyContent: 'flex-end' },
  historySheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: Spacing.lg,
    maxHeight: '78%',
  },
  historyHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  historyTitle: { fontSize: 18, fontWeight: '800', color: Colors.heroDark },
  newChatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.primary,
    paddingVertical: 13,
    borderRadius: Radius.full,
  },
  newChatBtnText: { color: '#FFF', fontWeight: '800', fontSize: 14 },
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
