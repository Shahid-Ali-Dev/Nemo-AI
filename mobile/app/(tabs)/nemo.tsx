// mobile/app/(tabs)/nemo.tsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Linking,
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
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import * as DocumentPicker from 'expo-document-picker';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import {
  AlertTriangle,
  AudioLines,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  History,
  Image as ImageIcon,
  MessageCircle,
  Mic,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react-native';
import { NemoMascot, NemoMood } from '../../src/components/NemoMascot';
import { MarkdownMessage } from '../../src/components/MarkdownMessage';
import { DocumentScanPreview } from '../../src/components/DocumentScanPreview';
import { VoiceWaveform } from '../../src/components/VoiceWaveform';
import { suppressNextAppLock } from '../../src/components/AppLockGate';
import { API_BASE_URL, apiRequest, appendFileToFormData, getStoredToken } from '../../src/services/api';
import { playNemoAudio, stopNemoSpeech } from '../../src/services/audio';
import { playFeedback } from '../../src/services/feedback';
import { useFinanceStore } from '../../src/store/financeStore';
import { useNotificationStore } from '../../src/store/notificationStore';
import { useAuthStore } from '../../src/store/authStore';
import { useAppPrefsStore } from '../../src/store/themeStore';
import { useTheme } from '../../src/theme/useTheme';
import { Radius, Shadow, Spacing, ThemeColors } from '../../src/theme/tokens';
import { getCurrencySymbol } from '../../src/utils/format';

interface ToolActionCard {
  tool: string;
  status: 'success' | 'warning';
  title: string;
  subtitle: string;
  entity_id?: string;
  undone?: boolean;
  undo_meta?: Record<string, any>;
  reminder_payload?: {
    title: string;
    body: string;
    cadence: 'daily' | 'weekly' | 'monthly';
    hour: number;
    minute: number;
    route: string;
  };
  reminderActivated?: boolean;
}

interface ChatAttachment {
  url: string;
  public_id?: string;
  resource_type: 'image' | 'raw' | string;
  mime_type: string;
  original_name: string;
  size?: number;
  storage?: 'cloudinary' | 'ephemeral';
  local_uri?: string;
}

interface PendingAttachment {
  uri: string;
  name: string;
  mimeType: string;
  size?: number;
  file?: File;
  savedDocId?: string;
  resourceType?: string;
  storage?: 'cloudinary' | 'ephemeral';
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mood?: NemoMood;
  tool_actions?: ToolActionCard[];
  attachments?: ChatAttachment[];
  follow_ups?: string[];
}

interface ChatSessionItem {
  id: string;
  title: string;
  last_message: string;
  updated_at: string;
}

const cleanPreviewText = (raw?: string): string => {
  if (!raw) return '';
  return raw
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(\*\*|__|`|\*)/g, '')
    .replace(/^[>#\-*•\s]+/gm, '')
    .replace(/\|/g, ' · ')
    .replace(/\s+/g, ' ')
    .replace(/^[·\-\s]+|[·\-\s]+$/g, '')
    .trim();
};

export default function NemoChatScreen() {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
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
  const contentHeightRef = useRef(0);
  const listHeightRef = useRef(0);
  const isNearBottomRef = useRef(true);
  const autoScrollUntilRef = useRef(0);
  const scrollTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const scrollAnimatedRef = useRef(true);
  const handledPromptRef = useRef<string | null>(null);
  const ttsCacheRef = useRef<Record<string, string | null>>({});
  const editInputRef = useRef<any>(null);
  const renameInputRef = useRef<any>(null);

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessions, setSessions] = useState<ChatSessionItem[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [thinkingStage, setThinkingStage] = useState(0);
  const [mood, setMood] = useState<NemoMood>('idle');

  const THINKING_STEPS = [
    'Checking your live snapshot…',
    'Reviewing budgets & spending…',
    'Drafting your recommendation…',
  ];

  useEffect(() => {
    if (!sending) {
      setThinkingStage(0);
      return;
    }
    const id = setInterval(() => {
      setThinkingStage((prev) => (prev + 1) % THINKING_STEPS.length);
    }, 1600);
    return () => clearInterval(id);
  }, [sending]);
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [recording, setRecording] = useState(false);
  const [recordSecs, setRecordSecs] = useState(0);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Per-message speech & copy state
  const [loadingSpeechId, setLoadingSpeechId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Attachment picker & preview state
  const [attachSheetOpen, setAttachSheetOpen] = useState(false);
  const [inputHeight, setInputHeight] = useState(38);
  const [pendingAttachment, setPendingAttachment] = useState<PendingAttachment | null>(null);
  const [scanningAttachment, setScanningAttachment] = useState<PendingAttachment | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);

  // Edit message, regenerate & rename session state
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [editKeepAttachment, setEditKeepAttachment] = useState(true);
  const [editNewAttachment, setEditNewAttachment] = useState<PendingAttachment | null>(null);
  const [renamingSession, setRenamingSession] = useState<ChatSessionItem | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteSession, setConfirmDeleteSession] = useState<ChatSessionItem | null>(null);
  const [confirmSessionOpen, setConfirmSessionOpen] = useState(false);

  const focusInputAtEnd = (ref: React.RefObject<any>, text: string) => {
    const len = text.length;
    setTimeout(() => {
      const node: any = ref.current;
      if (!node) return;
      node.focus?.();
      if (Platform.OS === 'web' && typeof node.setSelectionRange === 'function') {
        try {
          node.setSelectionRange(len, len);
        } catch {}
      } else if (typeof node.setNativeProps === 'function') {
        try {
          node.setNativeProps({ selection: { start: len, end: len } });
        } catch {}
      }
    }, 60);
  };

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
          body: JSON.stringify({ text: msg.content.slice(0, 7500), voice: nemoVoice }),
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
      scrollToEnd(false);
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not load conversation.');
    }
  };

  const startNewChat = () => {
    stopAnySpeech();
    clearScrollTimers();
    autoScrollUntilRef.current = 0;
    contentHeightRef.current = 0;
    isNearBottomRef.current = true;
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
      const liveSessionId = useAppPrefsStore.getState().consumePendingLiveSessionId();
      if (liveSessionId) {
        openSession(liveSessionId);
      }
      const savedDoc = useAppPrefsStore.getState().consumePendingSavedDoc();
      if (savedDoc) {
        setErrorMsg('');
        setPendingAttachment({
          uri: savedDoc.url,
          name: savedDoc.original_name,
          mimeType: savedDoc.mime_type || 'application/pdf',
          size: savedDoc.file_size,
          savedDocId: savedDoc.id,
          resourceType: savedDoc.resource_type,
          storage: 'cloudinary',
        });
      }
      return () => {
        stopAnySpeech();
      };
    }, [loadSessions, stopAnySpeech])
  );

  const clearScrollTimers = useCallback(() => {
    for (const t of scrollTimersRef.current) clearTimeout(t);
    scrollTimersRef.current = [];
  }, []);

  useEffect(() => clearScrollTimers, [clearScrollTimers]);

  const performScrollToBottom = useCallback((animated: boolean) => {
    const list = listRef.current;
    if (!list) return;
    if (contentHeightRef.current > 0 && listHeightRef.current > 0) {
      const targetOffset = Math.max(0, contentHeightRef.current - listHeightRef.current);
      list.scrollToOffset({ offset: targetOffset, animated });
    } else {
      list.scrollToEnd({ animated });
    }
  }, []);

  const scrollToEnd = useCallback(
    (animated = true) => {
      clearScrollTimers();
      isNearBottomRef.current = true;
      scrollAnimatedRef.current = animated;
      // Keep pinning to the true measured bottom while FlatList lays out dynamic
      // markdown cells, tables, action cards, and follow-up chips.
      autoScrollUntilRef.current = Date.now() + 900;
      const t1 = setTimeout(() => performScrollToBottom(animated), 60);
      const t2 = setTimeout(() => {
        if (Date.now() <= autoScrollUntilRef.current) {
          performScrollToBottom(animated);
        }
      }, 220);
      scrollTimersRef.current = [t1, t2];
    },
    [clearScrollTimers, performScrollToBottom]
  );

  const sendText = useCallback(
    async (overrideText?: string) => {
      const text = (overrideText ?? input).trim();
      if (!text || sending) return;

      await stopAnySpeech();
      setErrorMsg('');
      setInput('');
      setInputHeight(38);
      const tempUserId = `u_${Date.now()}`;
      setMessages((prev) => [...prev, { id: tempUserId, role: 'user', content: text }]);
      setSending(true);
      setMood('thinking');
      scrollToEnd();

      try {
        const res = await apiRequest<{
          session_id: string;
          user_message?: ChatMessage;
          message: ChatMessage;
          did_mutate_finance: boolean;
        }>('/api/chat/message', {
          method: 'POST',
          body: JSON.stringify({ session_id: sessionId, message: text, speak: false }),
        });

        setSessionId(res.session_id);
        setMessages((prev) => [
          ...prev.map((m) => (m.id === tempUserId && res.user_message ? res.user_message : m)),
          res.message,
        ]);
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
    [input, sending, sessionId, fetchDashboard, loadSessions, stopAnySpeech, scrollToEnd]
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
      await audioRecorder.stop();
    } catch {}
    setRecording(false);
    setMood('idle');
  };

  const undoToolAction = async (msgId: string, actIdx: number) => {
    playFeedback('delete');
    try {
      const res = await apiRequest<{ tool_actions: ToolActionCard[]; did_mutate_finance?: boolean }>(
        `/api/chat/messages/${msgId}/undo`,
        {
          method: 'POST',
          body: JSON.stringify({ action_index: actIdx }),
        }
      );
      setMessages((prev) =>
        prev.map((m) => (m.id !== msgId ? m : { ...m, tool_actions: res.tool_actions }))
      );
      if (res.did_mutate_finance) fetchDashboard();
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not undo action.');
    }
  };

  const activateReminderFromAction = async (msgId: string, actIdx: number, act: ToolActionCard) => {
    if (!act.reminder_payload) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    try {
      await useNotificationStore.getState().addCustomReminder({
        title: act.reminder_payload.title,
        body: act.reminder_payload.body,
        cadence: act.reminder_payload.cadence,
        hour: act.reminder_payload.hour,
        minute: act.reminder_payload.minute,
        weekday: 2,
        dayOfMonth: 1,
        route: act.reminder_payload.route || '/(tabs)/budgets',
        enabled: true,
      });
      setMessages((prev) =>
        prev.map((m) =>
          m.id !== msgId
            ? m
            : {
                ...m,
                tool_actions: (m.tool_actions || []).map((a, idx) =>
                  idx === actIdx
                    ? { ...a, reminderActivated: true, subtitle: 'Scheduled in Notification Center' }
                    : a
                ),
              }
        )
      );
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not schedule reminder.');
    }
  };

  const startVoiceRecording = async () => {
    try {
      setErrorMsg('');
      await stopAnySpeech();
      suppressNextAppLock(60_000);
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        setErrorMsg('Allow microphone permission to talk to Nemo.');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      setRecording(true);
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
      await audioRecorder.stop();
      const uri = audioRecorder.uri;
      setRecording(false);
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
        data.user_message || { id: `uv_${Date.now()}`, role: 'user', content: data.transcript },
        data.message,
      ]);
      setMood(data.message.mood || 'happy');
      playFeedback('success');
      scrollToEnd();

      if (data.did_mutate_finance) {
        fetchDashboard();
      }
      loadSessions();
    } catch (err: any) {
      setMood('concerned');
      setErrorMsg(err.message || 'Could not process voice message.');
    } finally {
      setScanningAttachment(null);
      setSending(false);
    }
  };

  const pickAttachment = async (kind: 'image' | 'pdf') => {
    setAttachSheetOpen(false);
    setErrorMsg('');
    try {
      suppressNextAppLock(90_000);
      const picked = await DocumentPicker.getDocumentAsync({
        type: kind === 'image' ? ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/*'] : ['application/pdf'],
        copyToCacheDirectory: true,
      });
      if (picked.canceled || !picked.assets?.[0]) return;
      const asset = picked.assets[0];
      const mimeType =
        asset.mimeType ||
        (kind === 'pdf' || asset.name.toLowerCase().endsWith('.pdf')
          ? 'application/pdf'
          : 'image/jpeg');
      setPendingAttachment({
        uri: asset.uri,
        name: asset.name,
        mimeType,
        size: asset.size,
        file: (asset as any).file,
      });
      Haptics.selectionAsync().catch(() => {});
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not pick that file.');
    }
  };

  const sendAttachment = async () => {
    if (!pendingAttachment || sending) return;
    await stopAnySpeech();
    const att = pendingAttachment;
    const note = input.trim();
    const optimisticText =
      note ||
      `Analyze this ${att.mimeType === 'application/pdf' ? 'PDF document' : 'image'} (${att.name}) and tell me the key details.`;
    const optimisticId = `tmp_att_${Date.now()}`;
    const localPreviewAtt: ChatAttachment = {
      url: att.savedDocId ? att.uri : '',
      local_uri: att.savedDocId ? undefined : att.uri,
      resource_type: att.resourceType || (att.mimeType.startsWith('image/') ? 'image' : 'raw'),
      mime_type: att.mimeType,
      original_name: att.name,
      size: att.size,
      storage: att.savedDocId ? 'cloudinary' : 'ephemeral',
    };

    setPendingAttachment(null);
    setScanningAttachment(att);
    setInput('');
    setInputHeight(38);
    setErrorMsg('');
    setSending(true);
    setMood('thinking');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    setMessages((prev) => [
      ...prev,
      { id: optimisticId, role: 'user', content: optimisticText, attachments: [localPreviewAtt] },
    ]);
    scrollToEnd();

    try {
      let data: any;
      if (att.savedDocId) {
        // Reuse existing saved document in the cloud — zero duplicate uploads or vault rows
        data = await apiRequest('/api/chat/ask-saved-document', {
          method: 'POST',
          timeoutMs: 45000,
          body: JSON.stringify({
            session_id: sessionId,
            document_id: att.savedDocId,
            message: note,
            speak: false,
          }),
        });
      } else {
        const token = await getStoredToken();
        const form = new FormData();
        if (sessionId) form.append('session_id', sessionId);
        form.append('message', note);
        form.append('speak', 'false');
        await appendFileToFormData(form, 'file', {
          uri: att.uri,
          name: att.name,
          type: att.mimeType,
          file: att.file,
        });

        const response = await fetch(`${API_BASE_URL}/api/chat/upload`, {
          method: 'POST',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          body: form,
        });
        data = await response.json();
        if (!response.ok) throw new Error(data.detail || 'Could not analyze attachment.');
      }

      setSessionId(data.session_id);
      setMessages((prev) => [
        ...prev.map((m) => (m.id === optimisticId && data.user_message ? data.user_message : m)),
        data.message,
      ]);
      setMood(data.message.mood || 'happy');
      playFeedback('success');
      scrollToEnd();

      if (data.did_mutate_finance) {
        fetchDashboard();
      }
      loadSessions();
    } catch (err: any) {
      setMood('concerned');
      setErrorMsg(err.message || 'Could not upload or read that file.');
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
    } finally {
      setScanningAttachment(null);
      setSending(false);
    }
  };

  const openDocumentUrl = async (url?: string) => {
    if (!url) {
      setErrorMsg('File link unavailable (configure Cloudinary in backend/.env to save documents permanently).');
      return;
    }
    try {
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.open(url, '_blank', 'noopener,noreferrer');
      } else {
        await Linking.openURL(url);
      }
    } catch {
      setErrorMsg('Could not open document link.');
    }
  };

  const pickEditAttachment = async (kind: 'image' | 'pdf') => {
    try {
      suppressNextAppLock(90_000);
      const picked = await DocumentPicker.getDocumentAsync({
        type:
          kind === 'image'
            ? ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/*']
            : ['application/pdf'],
        copyToCacheDirectory: true,
      });
      if (picked.canceled || !picked.assets?.[0]) return;
      const asset = picked.assets[0];
      const mimeType =
        asset.mimeType ||
        (kind === 'pdf' || asset.name.toLowerCase().endsWith('.pdf')
          ? 'application/pdf'
          : 'image/jpeg');
      setEditNewAttachment({
        uri: asset.uri,
        name: asset.name,
        mimeType,
        size: asset.size,
        file: (asset as any).file,
      });
      setEditKeepAttachment(false);
      Haptics.selectionAsync().catch(() => {});
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not pick replacement file.');
    }
  };

  const isPersistedUuid = (id?: string) =>
    Boolean(id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));

  const regenerateReply = async (msg: ChatMessage) => {
    if (sending || !isPersistedUuid(msg.id)) return;
    await stopAnySpeech();

    // Immediately clear target reply (& anything newer) so user visibly sees it regenerate
    const prevSnapshot = messages;
    const targetIdx = messages.findIndex((m) => m.id === msg.id);
    if (targetIdx !== -1) {
      setMessages(messages.slice(0, targetIdx));
    }

    setSending(true);
    setErrorMsg('');
    setMood('thinking');
    scrollToEnd(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    try {
      const res = await apiRequest<{
        removed_ids: string[];
        message: ChatMessage;
        did_mutate_finance: boolean;
      }>(`/api/chat/messages/${msg.id}/regenerate`, { method: 'POST' });

      const removed = new Set(res.removed_ids || [msg.id]);
      setMessages([...prevSnapshot.filter((m) => !removed.has(m.id)), res.message]);
      setMood(res.message.mood || 'happy');
      playFeedback('success');
      scrollToEnd();
      if (res.did_mutate_finance) fetchDashboard();
      loadSessions();
    } catch (err: any) {
      setMessages(prevSnapshot);
      setMood('concerned');
      setErrorMsg(err.message || 'Could not regenerate response.');
    } finally {
      setScanningAttachment(null);
      setSending(false);
    }
  };

  const saveEditedMessage = async () => {
    if (!editingMsg || sending) return;
    if (!editDraft.trim() && !editNewAttachment && !(editKeepAttachment && editingMsg.attachments?.length)) {
      return;
    }
    const target = editingMsg;
    const newText = editDraft.trim();
    const replacementFile = editNewAttachment;
    const keepAtt = editKeepAttachment;

    setEditingMsg(null);
    setEditDraft('');
    setEditNewAttachment(null);
    setEditKeepAttachment(true);
    await stopAnySpeech();

    if (!isPersistedUuid(target.id)) {
      setErrorMsg('Please wait a moment for this message to finish saving before editing.');
      return;
    }

    // Optimistically clear branch replies after edited message so regeneration feels crisp
    const prevSnapshot = messages;
    const targetIdx = messages.findIndex((m) => m.id === target.id);
    if (targetIdx !== -1) {
      const optAtt = replacementFile
        ? [
            {
              url: '',
              local_uri: replacementFile.uri,
              resource_type: replacementFile.mimeType.startsWith('image/') ? 'image' : 'raw',
              mime_type: replacementFile.mimeType,
              original_name: replacementFile.name,
              size: replacementFile.size,
              storage: 'ephemeral' as const,
            },
          ]
        : keepAtt
        ? target.attachments || []
        : [];
      setMessages([
        ...messages.slice(0, targetIdx),
        { ...target, content: newText || target.content, attachments: optAtt },
      ]);
    }

    setSending(true);
    setErrorMsg('');
    setMood('thinking');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    try {
      const token = await getStoredToken();
      const form = new FormData();
      form.append('content', newText);
      form.append('keep_attachment', keepAtt ? 'true' : 'false');
      if (replacementFile) {
        await appendFileToFormData(form, 'file', {
          uri: replacementFile.uri,
          name: replacementFile.name,
          type: replacementFile.mimeType,
          file: replacementFile.file,
        });
      }

      const response = await fetch(`${API_BASE_URL}/api/chat/messages/${target.id}/edit`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: form,
      });
      const res = await response.json();
      if (!response.ok) throw new Error(res.detail || 'Could not edit message.');

      const removed = new Set<string>(res.removed_ids || []);
      const next: ChatMessage[] = [];
      for (const m of prevSnapshot) {
        if (m.id === target.id) {
          next.push(res.user_message);
          break;
        }
        if (!removed.has(m.id)) next.push(m);
      }
      next.push(res.message);
      setMessages(next);
      setMood(res.message.mood || 'happy');
      playFeedback('success');
      scrollToEnd();
      if (res.did_mutate_finance) fetchDashboard();
      loadSessions();
    } catch (err: any) {
      setMessages(prevSnapshot);
      setMood('concerned');
      setErrorMsg(err.message || 'Could not edit message.');
    } finally {
      setScanningAttachment(null);
      setSending(false);
    }
  };

  const saveRenamedSession = async () => {
    if (!renamingSession || !renameDraft.trim()) return;
    const target = renamingSession;
    const clean = renameDraft.trim();
    setRenamingSession(null);
    setRenameDraft('');
    try {
      await apiRequest(`/api/chat/sessions/${target.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: clean }),
      });
      setSessions((prev) =>
        prev.map((s) => (s.id === target.id ? { ...s, title: clean } : s))
      );
      Haptics.selectionAsync().catch(() => {});
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not rename conversation.');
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
          {item.attachments && item.attachments.length > 0 ? (
            <View style={{ gap: 6, marginBottom: 6 }}>
              {item.attachments.map((att, aIdx) => {
                const isImg = att.mime_type?.startsWith('image/') || att.resource_type === 'image';
                const imgSrc = att.url || att.local_uri;
                if (isImg && imgSrc) {
                  return (
                    <Pressable
                      key={`${item.id}_att_${aIdx}`}
                      onPress={() => setPreviewImageUrl(imgSrc)}
                      style={styles.msgImageWrap}
                    >
                      <Image
                        source={{ uri: imgSrc }}
                        style={styles.msgImage}
                        contentFit="cover"
                      />
                      {att.storage === 'cloudinary' ? (
                        <View style={styles.cloudChip}>
                          <Text style={styles.cloudChipText}>SAVED</Text>
                        </View>
                      ) : null}
                    </Pressable>
                  );
                }
                return (
                  <Pressable
                    key={`${item.id}_att_${aIdx}`}
                    style={[
                      styles.docCardBubble,
                      {
                        backgroundColor: isUser ? 'rgba(255,255,255,0.18)' : colors.bg,
                        borderColor: isUser ? 'rgba(255,255,255,0.28)' : colors.border,
                      },
                    ]}
                    onPress={() => openDocumentUrl(att.url || att.local_uri)}
                  >
                    <View style={styles.docIconWrap}>
                      <FileText size={16} color={isUser ? colors.onPrimary : colors.primary} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        style={[styles.docBubbleTitle, { color: isUser ? colors.onPrimary : colors.heroDark }]}
                        numberOfLines={1}
                      >
                        {att.original_name}
                      </Text>
                      <Text style={[styles.docBubbleMeta, { color: isUser ? 'rgba(255,255,255,0.8)' : colors.textMuted }]}>
                        {att.size ? `${(att.size / 1024).toFixed(1)} KB` : 'PDF'} · {att.url ? 'Tap to view' : 'Preview only'}
                      </Text>
                    </View>
                    <ExternalLink size={14} color={isUser ? colors.onPrimary : colors.textMuted} />
                  </Pressable>
                );
              })}
            </View>
          ) : null}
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
                  <AlertTriangle size={16} color={colors.warning} />
                ) : (
                  <CheckCircle2 size={16} color={act.undone ? colors.textMuted : colors.success} />
                )}
                <View style={{ flex: 1 }}>
                  <Text style={[styles.actionTitle, act.undone && { color: colors.textMuted, textDecorationLine: 'line-through' }]}>
                    {act.title}
                  </Text>
                  <Text style={styles.actionSub}>{act.subtitle}</Text>
                </View>
                {!act.undone &&
                ((act.tool === 'log_transaction' && act.entity_id) || Boolean(act.undo_meta)) ? (
                  <Pressable
                    style={styles.undoChip}
                    onPress={() => undoToolAction(item.id, idx)}
                  >
                    <RotateCcw size={11} color={colors.heroDark} />
                    <Text style={styles.undoChipText}>Undo</Text>
                  </Pressable>
                ) : act.tool === 'create_reminder' && act.reminder_payload && !act.reminderActivated ? (
                  <Pressable
                    style={[styles.undoChip, { backgroundColor: colors.primarySoft, borderColor: colors.primary }]}
                    onPress={() => activateReminderFromAction(item.id, idx, act)}
                  >
                    <Text style={[styles.undoChipText, { color: colors.primaryDark }]}>Activate</Text>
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

        {/* Per-Message Action Bar (Speak / Stop, Regenerate, Edit & Copy) */}
        {!isUser ? (
          <View style={styles.msgActions}>
            <Pressable
              style={[styles.msgActionBtn, (isSpeaking || isLoadingTts) && styles.msgActionBtnActive]}
              onPress={() => toggleSpeakMessage(item)}
              accessibilityLabel={isSpeaking ? 'Stop speaking' : 'Listen to Nemo reply'}
            >
              {isLoadingTts ? (
                <ActivityIndicator size={12} color={colors.primary} />
              ) : isSpeaking ? (
                <Square size={11} color={colors.onPrimary} fill={colors.onPrimary} />
              ) : (
                <Volume2 size={13} color={colors.primary} />
              )}
              <Text style={[styles.msgActionText, isSpeaking && { color: colors.onPrimary }]}>
                {isLoadingTts ? 'Loading' : isSpeaking ? 'Stop' : 'Speak'}
              </Text>
            </Pressable>

            <Pressable
              style={styles.msgActionIconBtn}
              disabled={sending}
              onPress={() => regenerateReply(item)}
              accessibilityLabel="Regenerate reply"
            >
              <RefreshCw size={13} color={colors.textMuted} />
            </Pressable>

            {Platform.OS === 'web' ? (
              <Pressable
                style={styles.msgActionIconBtn}
                onPress={() => copyMessageText(item)}
                accessibilityLabel="Copy reply"
              >
                {isCopied ? (
                  <Check size={13} color={colors.success} />
                ) : (
                  <Copy size={13} color={colors.textMuted} />
                )}
              </Pressable>
            ) : null}
          </View>
        ) : (
          <View style={[styles.msgActions, { justifyContent: 'flex-end' }]}>
            {!item.id.startsWith('tmp_') ? (
              <Pressable
                style={styles.msgActionIconBtn}
                disabled={sending}
                onPress={() => {
                  setEditingMsg(item);
                  setEditDraft(item.content);
                  setEditKeepAttachment(Boolean(item.attachments?.length));
                  setEditNewAttachment(null);
                  focusInputAtEnd(editInputRef, item.content);
                }}
                accessibilityLabel="Edit message"
              >
                <Pencil size={12} color={colors.textMuted} />
              </Pressable>
            ) : null}
            {Platform.OS === 'web' ? (
              <Pressable
                style={styles.msgActionIconBtn}
                onPress={() => copyMessageText(item)}
                accessibilityLabel="Copy message"
              >
                {isCopied ? (
                  <Check size={12} color={colors.success} />
                ) : (
                  <Copy size={12} color={colors.textMuted} />
                )}
              </Pressable>
            ) : null}
          </View>
        )}

        {/* Contextual Follow-Up Chips below latest Nemo reply */}
        {!isUser && isLast && !sending && item.follow_ups && item.follow_ups.length > 0 ? (
          <View style={styles.followUpWrap}>
            {item.follow_ups.map((q) => (
              <Pressable
                key={q}
                style={styles.followUpChip}
                onPress={() => sendText(q)}
              >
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
                  <MessageCircle size={14} color={colors.primary} />
                  <Text style={[styles.starterText, { color: colors.heroDark }]}>{q}</Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>
        ) : (
          <FlatList
            ref={listRef}
            style={{ flex: 1 }}
            data={messages}
            extraData={sending}
            keyExtractor={(item) => item.id}
            renderItem={renderMessage}
            contentContainerStyle={styles.chatList}
            keyboardShouldPersistTaps="handled"
            removeClippedSubviews={false}
            showsVerticalScrollIndicator={false}
            scrollEventThrottle={16}
            onLayout={(e) => {
              listHeightRef.current = e.nativeEvent.layout.height;
              if (Date.now() <= autoScrollUntilRef.current) {
                performScrollToBottom(scrollAnimatedRef.current);
              }
            }}
            onContentSizeChange={(_w, h) => {
              const prevH = contentHeightRef.current;
              contentHeightRef.current = h;
              if (
                (Date.now() <= autoScrollUntilRef.current || isNearBottomRef.current) &&
                Math.abs(h - prevH) > 2
              ) {
                performScrollToBottom(scrollAnimatedRef.current);
              }
            }}
            onScrollBeginDrag={() => {
              autoScrollUntilRef.current = 0;
              clearScrollTimers();
            }}
            onScroll={(e) => {
              const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
              contentHeightRef.current = contentSize.height;
              listHeightRef.current = layoutMeasurement.height;
              const distFromBottom =
                contentSize.height - layoutMeasurement.height - contentOffset.y;
              isNearBottomRef.current = distFromBottom < 120;
            }}
            ListFooterComponent={
              sending ? (
                scanningAttachment ? (
                  <View style={{ paddingVertical: 6 }}>
                    <DocumentScanPreview
                      compact
                      fileName={scanningAttachment.name}
                      fileSize={scanningAttachment.size}
                      imageUri={
                        scanningAttachment.mimeType.startsWith('image/')
                          ? scanningAttachment.uri
                          : undefined
                      }
                      scanning
                      stage={Math.min(thinkingStage + 2, 4)}
                      statusLabel={THINKING_STEPS[thinkingStage]}
                    />
                  </View>
                ) : (
                  <View style={styles.thinkingRow}>
                    <NemoMascot mood="thinking" size={34} showShadow={false} />
                    <View style={styles.thinkingBubble}>
                      <ActivityIndicator size="small" color={colors.primary} />
                      <Text style={styles.thinkingText}>{THINKING_STEPS[thinkingStage]}</Text>
                    </View>
                  </View>
                )
              ) : (
                <View style={{ height: 12 }} />
              )
            }
          />
        )}

        {errorMsg ? <Text style={styles.errorBanner}>{errorMsg}</Text> : null}

        {/* Composer positioned cleanly above floating tab bar */}
        <View style={[styles.composerWrap, { paddingBottom: tabBarClearance, backgroundColor: colors.bg }]}>
          {pendingAttachment ? (
            <View style={[styles.pendingStrip, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              {pendingAttachment.mimeType.startsWith('image/') ? (
                <Image
                  source={{ uri: pendingAttachment.uri }}
                  style={styles.pendingThumb}
                  contentFit="cover"
                />
              ) : (
                <View style={[styles.pendingPdfBox, { backgroundColor: colors.primarySoft }]}>
                  <FileText size={18} color={colors.primary} />
                </View>
              )}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.pendingName, { color: colors.heroDark }]} numberOfLines={1}>
                  {pendingAttachment.name}
                </Text>
                <Text style={[styles.pendingMeta, { color: colors.textMuted }]}>
                  {pendingAttachment.mimeType === 'application/pdf' ? 'PDF Document' : 'Image'}
                  {pendingAttachment.size ? ` · ${(pendingAttachment.size / 1024).toFixed(1)} KB` : ''}
                  {pendingAttachment.savedDocId ? ' · Saved doc attached' : ' · Ready to analyze'}
                </Text>
              </View>
              <Pressable
                hitSlop={8}
                style={[styles.pendingRemove, { backgroundColor: colors.surfaceMuted }]}
                onPress={() => setPendingAttachment(null)}
              >
                <X size={14} color={colors.textSecondary} />
              </Pressable>
            </View>
          ) : null}

          <View
            style={[
              styles.composer,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderRadius: inputHeight > 46 ? 22 : Radius.full,
                alignItems: inputHeight > 46 ? 'flex-end' : 'center',
              },
            ]}
          >
            {recording ? (
              <View style={styles.recordingBar}>
                <Pressable style={styles.cancelRecBtn} onPress={cancelVoiceRecording} hitSlop={8}>
                  <X size={16} color={colors.textSecondary} />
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
                <Pressable
                  style={[styles.attachBtn, { backgroundColor: colors.surfaceMuted }]}
                  disabled={sending}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setAttachSheetOpen(true);
                  }}
                  accessibilityLabel="Attach image or PDF document"
                >
                  <Plus size={19} color={colors.heroDark} />
                </Pressable>

                <TextInput
                  style={[
                    styles.textInput,
                    {
                      color: colors.text,
                      height: input.length === 0 ? 38 : Math.min(Math.max(inputHeight, 38), 112),
                    },
                  ]}
                  placeholder={
                    pendingAttachment
                      ? 'Add a question (optional)...'
                      : `Ask Nemo or "Log ${symbol}250 lunch"...`
                  }
                  placeholderTextColor={colors.textMuted}
                  value={input}
                  onChangeText={setInput}
                  editable={!sending}
                  multiline
                  scrollEnabled={inputHeight > 112}
                  textAlignVertical={inputHeight > 46 ? 'top' : 'center'}
                  onContentSizeChange={(e) => {
                    const h = Math.ceil(e.nativeEvent.contentSize.height || 38);
                    setInputHeight(Math.min(Math.max(h, 38), 116));
                  }}
                  submitBehavior="submit"
                  onSubmitEditing={() => (pendingAttachment ? sendAttachment() : sendText())}
                  returnKeyType="send"
                />

                {input.trim().length > 0 || pendingAttachment ? (
                  <Pressable
                    style={[styles.sendBtn, { backgroundColor: colors.primary }]}
                    onPress={() => (pendingAttachment ? sendAttachment() : sendText())}
                    disabled={sending}
                  >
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
        visible={attachSheetOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setAttachSheetOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setAttachSheetOpen(false)} />
          <View style={[styles.attachSheet, { backgroundColor: colors.surface, paddingBottom: Math.max(insets.bottom, 16) + 14 }]}>
            <View style={styles.historyHead}>
              <Text style={[styles.historyTitle, { color: colors.heroDark }]}>Attach to Nemo</Text>
              <Pressable onPress={() => setAttachSheetOpen(false)} hitSlop={8}>
                <X size={22} color={colors.textSecondary} />
              </Pressable>
            </View>
            <Text style={[styles.attachSub, { color: colors.textMuted }]}>
              Upload receipts, payment screenshots, invoices, or bank statement PDFs.
            </Text>

            <Pressable
              style={[styles.attachOption, { backgroundColor: colors.bg, borderColor: colors.border }]}
              onPress={() => pickAttachment('image')}
            >
              <View style={[styles.attachOptIcon, { backgroundColor: colors.primarySoft }]}>
                <ImageIcon size={20} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.attachOptTitle, { color: colors.heroDark }]}>Image / Receipt Screenshot</Text>
                <Text style={[styles.attachOptSub, { color: colors.textMuted }]}>JPG, PNG, WebP · up to 10 MB</Text>
              </View>
            </Pressable>

            <Pressable
              style={[styles.attachOption, { backgroundColor: colors.bg, borderColor: colors.border }]}
              onPress={() => pickAttachment('pdf')}
            >
              <View style={[styles.attachOptIcon, { backgroundColor: colors.indigoSoft }]}>
                <FileText size={20} color={colors.indigo} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.attachOptTitle, { color: colors.heroDark }]}>PDF / Bank Statement</Text>
                <Text style={[styles.attachOptSub, { color: colors.textMuted }]}>Bills, payslips & statements · up to 10 MB</Text>
              </View>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Edit Message Modal */}
      <Modal
        visible={Boolean(editingMsg)}
        transparent
        animationType="fade"
        onRequestClose={() => setEditingMsg(null)}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setEditingMsg(null)} />
          <View style={[styles.attachSheet, { backgroundColor: colors.surface, paddingBottom: Math.max(insets.bottom, 16) + 14 }]}>
            <View style={styles.historyHead}>
              <Text style={[styles.historyTitle, { color: colors.heroDark }]}>Edit message</Text>
              <Pressable onPress={() => setEditingMsg(null)} hitSlop={8}>
                <X size={20} color={colors.textSecondary} />
              </Pressable>
            </View>
            <Text style={[styles.attachSub, { color: colors.textMuted }]}>
              Update your text or attachment — Nemo refreshes its reply from this point forward.
            </Text>

            {/* Existing or Replacement Attachment Preview inside Edit Modal */}
            {editNewAttachment ? (
              <View style={[styles.pendingStrip, { backgroundColor: colors.bg, borderColor: colors.primary, marginBottom: 2 }]}>
                {editNewAttachment.mimeType.startsWith('image/') ? (
                  <Image source={{ uri: editNewAttachment.uri }} style={styles.pendingThumb} contentFit="cover" />
                ) : (
                  <View style={[styles.pendingPdfBox, { backgroundColor: colors.indigoSoft }]}>
                    <FileText size={18} color={colors.indigo} />
                  </View>
                )}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.pendingName, { color: colors.heroDark }]} numberOfLines={1}>
                    {editNewAttachment.name}
                  </Text>
                  <Text style={[styles.pendingMeta, { color: colors.primary }]}>New attachment selected</Text>
                </View>
                <Pressable
                  hitSlop={8}
                  style={[styles.pendingRemove, { backgroundColor: colors.surfaceMuted }]}
                  onPress={() => setEditNewAttachment(null)}
                >
                  <X size={14} color={colors.textSecondary} />
                </Pressable>
              </View>
            ) : editKeepAttachment && editingMsg?.attachments && editingMsg.attachments.length > 0 ? (
              <View style={[styles.pendingStrip, { backgroundColor: colors.bg, borderColor: colors.border, marginBottom: 2 }]}>
                {editingMsg.attachments[0].mime_type?.startsWith('image/') ? (
                  <Image
                    source={{ uri: editingMsg.attachments[0].url || editingMsg.attachments[0].local_uri }}
                    style={styles.pendingThumb}
                    contentFit="cover"
                  />
                ) : (
                  <View style={[styles.pendingPdfBox, { backgroundColor: colors.indigoSoft }]}>
                    <FileText size={18} color={colors.indigo} />
                  </View>
                )}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.pendingName, { color: colors.heroDark }]} numberOfLines={1}>
                    {editingMsg.attachments[0].original_name}
                  </Text>
                  <Text style={[styles.pendingMeta, { color: colors.textMuted }]}>Current attachment</Text>
                </View>
                <Pressable
                  hitSlop={8}
                  style={[styles.pendingRemove, { backgroundColor: colors.surfaceMuted }]}
                  onPress={() => setEditKeepAttachment(false)}
                >
                  <X size={14} color={colors.danger} />
                </Pressable>
              </View>
            ) : null}

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable
                style={[styles.editAttachBtn, { backgroundColor: colors.bg, borderColor: colors.border }]}
                onPress={() => pickEditAttachment('image')}
              >
                <ImageIcon size={14} color={colors.primary} />
                <Text style={[styles.editAttachText, { color: colors.heroDark }]}>
                  {editNewAttachment || (editKeepAttachment && editingMsg?.attachments?.length)
                    ? 'Replace Image'
                    : 'Add Image'}
                </Text>
              </Pressable>
              <Pressable
                style={[styles.editAttachBtn, { backgroundColor: colors.bg, borderColor: colors.border }]}
                onPress={() => pickEditAttachment('pdf')}
              >
                <FileText size={14} color={colors.indigo} />
                <Text style={[styles.editAttachText, { color: colors.heroDark }]}>
                  {editNewAttachment || (editKeepAttachment && editingMsg?.attachments?.length)
                    ? 'Replace PDF'
                    : 'Add PDF'}
                </Text>
              </Pressable>
            </View>

            <TextInput
              ref={editInputRef}
              style={[
                styles.editInputBox,
                { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text },
              ]}
              multiline
              value={editDraft}
              onChangeText={setEditDraft}
              placeholder="Update your question..."
              placeholderTextColor={colors.textMuted}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable
                style={[styles.editCancelBtn, { backgroundColor: colors.surfaceMuted }]}
                onPress={() => setEditingMsg(null)}
              >
                <Text style={{ color: colors.textSecondary, fontWeight: '700', fontSize: 14 }}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.editSaveBtn, { backgroundColor: colors.primary }]}
                onPress={saveEditedMessage}
                disabled={
                  !editDraft.trim() &&
                  !editNewAttachment &&
                  !(editKeepAttachment && editingMsg?.attachments?.length)
                }
              >
                <Text style={{ color: colors.onPrimary, fontWeight: '800', fontSize: 14 }}>Save & Regenerate</Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Rename Session Modal */}
      <Modal
        visible={Boolean(renamingSession)}
        transparent
        animationType="fade"
        onRequestClose={() => setRenamingSession(null)}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setRenamingSession(null)} />
          <View style={[styles.attachSheet, { backgroundColor: colors.surface, paddingBottom: Math.max(insets.bottom, 16) + 14 }]}>
            <View style={styles.historyHead}>
              <Text style={[styles.historyTitle, { color: colors.heroDark }]}>Rename chat</Text>
              <Pressable onPress={() => setRenamingSession(null)} hitSlop={8}>
                <X size={20} color={colors.textSecondary} />
              </Pressable>
            </View>
            <TextInput
              ref={renameInputRef}
              style={[
                styles.editInputBox,
                { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text, minHeight: 46 },
              ]}
              value={renameDraft}
              onChangeText={setRenameDraft}
              placeholder="e.g., March Budget Audit"
              placeholderTextColor={colors.textMuted}
              onSubmitEditing={saveRenamedSession}
            />
            <Pressable
              style={[styles.editSaveBtn, { backgroundColor: colors.primary, flex: 0 }]}
              onPress={saveRenamedSession}
              disabled={!renameDraft.trim()}
            >
              <Text style={{ color: colors.onPrimary, fontWeight: '800', fontSize: 14 }}>Save Name</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Full-Screen Image Preview Lightbox */}
      <Modal
        visible={Boolean(previewImageUrl)}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewImageUrl(null)}
      >
        <View style={styles.lightboxBackdrop}>
          <Pressable style={styles.lightboxClose} onPress={() => setPreviewImageUrl(null)} hitSlop={10}>
            <X size={24} color="#FFF" />
          </Pressable>
          {previewImageUrl ? (
            <Image
              source={{ uri: previewImageUrl }}
              style={styles.lightboxImg}
              contentFit="contain"
            />
          ) : null}
        </View>
      </Modal>

      <Modal
        visible={historyOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setHistoryOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.historySheet, { paddingBottom: Math.max(insets.bottom, 16) + 10 }]}>
            <View style={styles.historyHead}>
              <Text style={styles.historyTitle}>Conversation History</Text>
              <Pressable onPress={() => setHistoryOpen(false)} hitSlop={8}>
                <X size={22} color={colors.textSecondary} />
              </Pressable>
            </View>

            <Pressable style={styles.newChatBtn} onPress={startNewChat}>
              <Plus size={16} color={colors.onPrimary} />
              <Text style={[styles.newChatBtnText, { color: colors.onPrimary }]}>Start New Conversation</Text>
            </Pressable>

            <View style={styles.historySearchBox}>
              <Search size={14} color={colors.textMuted} />
              <TextInput
                style={styles.historySearchInput}
                placeholder="Search past chats..."
                placeholderTextColor={colors.textMuted}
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
                        {cleanPreviewText(s.last_message) || 'Tap to continue'}
                      </Text>
                    </View>
                    <Pressable
                      onPress={() => {
                        setRenamingSession(s);
                        setRenameDraft(s.title);
                        focusInputAtEnd(renameInputRef, s.title);
                      }}
                      style={{ padding: 6 }}
                      accessibilityLabel="Rename conversation"
                    >
                      <Pencil size={15} color={colors.textSecondary} />
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        setConfirmDeleteSession(s);
                        setConfirmSessionOpen(true);
                      }}
                      style={{ padding: 6 }}
                      accessibilityLabel="Delete conversation"
                    >
                      <Trash2 size={16} color={colors.danger} />
                    </Pressable>
                  </Pressable>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Confirm Delete Conversation Modal */}
      <Modal
        visible={confirmSessionOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmSessionOpen(false)}
      >
        <View style={[styles.modalBackdrop, { justifyContent: 'center', padding: Spacing.lg, backgroundColor: colors.backdropStrong }]}>
          <View style={{ backgroundColor: colors.surface, borderRadius: 22, padding: 20, gap: 12, borderWidth: 1, borderColor: colors.border }}>
            <Text style={{ fontSize: 17.5, fontWeight: '800', color: colors.heroDark }}>Delete conversation?</Text>
            <Text style={{ fontSize: 13, lineHeight: 19, color: colors.textSecondary }}>
              Permanently remove "{confirmDeleteSession?.title || ''}"? Your transactions and budgets won't be affected.
            </Text>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 2 }}>
              <Pressable
                style={{ flex: 1, backgroundColor: colors.surfaceMuted, paddingVertical: 12, borderRadius: Radius.full, alignItems: 'center' }}
                onPress={() => setConfirmSessionOpen(false)}
              >
                <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>Cancel</Text>
              </Pressable>
              <Pressable
                style={{ flex: 1, backgroundColor: colors.danger, paddingVertical: 12, borderRadius: Radius.full, alignItems: 'center' }}
                onPress={() => {
                  const target = confirmDeleteSession;
                  setConfirmSessionOpen(false);
                  if (target) removeSession(target.id);
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: '800', color: '#FFFFFF' }}>Delete</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const createStyles = (Colors: ThemeColors) => StyleSheet.create({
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
  chatList: { padding: Spacing.md, gap: 14, paddingBottom: 20, flexGrow: 0 },
  msgWrap: { gap: 6, flexGrow: 0, flexShrink: 1 },
  msgWrapUser: { alignSelf: 'flex-end', maxWidth: '82%' },
  msgWrapBot: { alignSelf: 'flex-start', maxWidth: '94%', flexGrow: 0, flexShrink: 1 },
  bubble: { paddingHorizontal: 15, paddingVertical: 12, borderRadius: 20, flexGrow: 0, flexShrink: 1 },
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
    alignItems: 'flex-end',
    gap: 8,
    padding: 6,
    paddingLeft: 8,
    backgroundColor: Colors.surface,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Colors.border,
    ...Shadow.card,
  },
  attachBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    marginBottom: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pendingStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 8,
    marginBottom: 8,
    borderRadius: 16,
    borderWidth: 1,
  },
  pendingThumb: { width: 42, height: 42, borderRadius: 10 },
  pendingPdfBox: {
    width: 42,
    height: 42,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pendingName: { fontSize: 13, fontWeight: '700' },
  pendingMeta: { fontSize: 11, marginTop: 1 },
  pendingRemove: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  msgImageWrap: { borderRadius: 12, overflow: 'hidden', position: 'relative' },
  msgImage: { width: 210, height: 148, borderRadius: 12 },
  cloudChip: {
    position: 'absolute',
    top: 6,
    right: 6,
    backgroundColor: 'rgba(8,18,36,0.72)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radius.full,
  },
  cloudChipText: { color: '#5EEAD4', fontSize: 8.5, fontWeight: '800', letterSpacing: 0.5 },
  docCardBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    minWidth: 196,
  },
  docIconWrap: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  docBubbleTitle: { fontSize: 12.5, fontWeight: '700' },
  docBubbleMeta: { fontSize: 10.5, marginTop: 1 },
  attachSheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    padding: Spacing.lg,
    gap: 10,
  },
  attachSub: { fontSize: 12.5, lineHeight: 18, marginBottom: 4 },
  attachOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  attachOptIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  attachOptTitle: { fontSize: 14, fontWeight: '800' },
  attachOptSub: { fontSize: 11.5, marginTop: 1 },
  editAttachBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
  },
  editAttachText: { fontSize: 12, fontWeight: '700' },
  editInputBox: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    minHeight: 86,
    textAlignVertical: 'top',
  },
  editCancelBtn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editSaveBtn: {
    flex: 2,
    paddingVertical: 13,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lightboxBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2,6,23,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  lightboxClose: {
    position: 'absolute',
    top: 44,
    right: 20,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  lightboxImg: { width: '100%', height: '78%' },
  textInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: Platform.OS === 'android' ? 4 : 8,
    paddingHorizontal: 2,
    fontSize: 14,
    lineHeight: 20,
    includeFontPadding: false,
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
  modalBackdrop: { flex: 1, backgroundColor: Colors.backdrop, justifyContent: 'flex-end' },
  historySheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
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
  newChatBtnText: { color: Colors.onPrimary, fontWeight: '800', fontSize: 14 },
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
