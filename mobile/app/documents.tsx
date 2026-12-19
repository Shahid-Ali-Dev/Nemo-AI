// mobile/app/documents.tsx
import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import {
  ArrowLeft,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Trash2,
  X,
} from 'lucide-react-native';
import { NemoMascot } from '../src/components/NemoMascot';
import { apiRequest } from '../src/services/api';
import { useTheme } from '../src/theme/useTheme';
import { Radius, Shadow, Spacing } from '../src/theme/tokens';
import { formatShortDate } from '../src/utils/format';

interface SavedDoc {
  id: string;
  purpose: 'statement' | 'chat_receipt' | 'chat_document';
  original_name: string;
  mime_type: string;
  file_size: number;
  url: string;
  resource_type: string;
  summary: string;
  created_at: string;
}

const FILTERS: { key: 'all' | 'statement' | 'chat_receipt' | 'chat_document'; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'statement', label: 'Statements' },
  { key: 'chat_receipt', label: 'Receipts' },
  { key: 'chat_document', label: 'Chat PDFs' },
];

export default function SavedDocumentsScreen() {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const [docs, setDocs] = useState<SavedDoc[]>([]);
  const [configured, setConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'statement' | 'chat_receipt' | 'chat_document'>('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [previewImg, setPreviewImg] = useState<string | null>(null);
  const [confirmDoc, setConfirmDoc] = useState<SavedDoc | null>(null);
  const [confirmDocOpen, setConfirmDocOpen] = useState(false);
  const [error, setError] = useState('');

  const loadDocs = useCallback(async () => {
    setError('');
    try {
      const res = await apiRequest<{ cloudinary_configured: boolean; documents: SavedDoc[] }>(
        '/api/documents'
      );
      setConfigured(res.cloudinary_configured);
      setDocs(res.documents || []);
    } catch (err: any) {
      setError(err.message || 'Could not load documents.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadDocs();
    }, [loadDocs])
  );

  const openDoc = async (doc: SavedDoc) => {
    if (doc.mime_type.startsWith('image/') || doc.resource_type === 'image') {
      setPreviewImg(doc.url);
      return;
    }
    try {
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.open(doc.url, '_blank', 'noopener,noreferrer');
      } else {
        await Linking.openURL(doc.url);
      }
    } catch {
      setError('Could not open document link.');
    }
  };

  const removeDoc = async (id: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setDeletingId(id);
    try {
      await apiRequest(`/api/documents/${id}`, { method: 'DELETE' });
      setDocs((prev) => prev.filter((d) => d.id !== id));
    } catch (err: any) {
      setError(err.message || 'Could not delete document.');
    } finally {
      setDeletingId(null);
    }
  };

  const visibleDocs = docs.filter((d) => filter === 'all' || d.purpose === filter);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={styles.header}>
        <Pressable
          style={[styles.iconBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() => router.back()}
        >
          <ArrowLeft size={20} color={colors.heroDark} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.heroDark }]}>Saved Documents</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ maxHeight: 42 }}
        contentContainerStyle={{ paddingHorizontal: Spacing.md, gap: 8, alignItems: 'center' }}
      >
        {FILTERS.map((f) => {
          const active = filter === f.key;
          return (
            <Pressable
              key={f.key}
              style={[
                styles.filterChip,
                {
                  backgroundColor: active ? colors.primary : colors.surface,
                  borderColor: active ? colors.primary : colors.border,
                },
              ]}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setFilter(f.key);
              }}
            >
              <Text style={[styles.filterText, { color: active ? colors.onPrimary : colors.textSecondary }]}>
                {f.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {!configured ? (
          <View style={[styles.infoBanner, { backgroundColor: colors.warningSoft, borderColor: colors.warning }]}>
            <Text style={[styles.infoText, { color: colors.warning }]}>
              Add Cloudinary credentials to backend/.env to archive uploaded statements & receipts in the cloud.
            </Text>
          </View>
        ) : null}

        {error ? (
          <View style={[styles.infoBanner, { backgroundColor: colors.dangerSoft, borderColor: colors.danger }]}>
            <Text style={[styles.infoText, { color: colors.danger }]}>{error}</Text>
          </View>
        ) : null}

        {loading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
        ) : visibleDocs.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <NemoMascot mood="idle" size={92} showShadow darkSurface={isDark} />
            <Text style={[styles.emptyTitle, { color: colors.heroDark }]}>No documents saved yet</Text>
            <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
              Upload a bank statement PDF or attach a receipt/bill inside Nemo Chat using the + button.
            </Text>
          </View>
        ) : (
          visibleDocs.map((doc) => {
            const isImg = doc.mime_type.startsWith('image/') || doc.resource_type === 'image';
            return (
              <Pressable
                key={doc.id}
                style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
                onPress={() => openDoc(doc)}
              >
                {isImg ? (
                  <Image source={{ uri: doc.url }} style={styles.thumb} contentFit="cover" />
                ) : (
                  <View style={[styles.docIcon, { backgroundColor: colors.indigoSoft }]}>
                    <FileText size={20} color={colors.indigo} />
                  </View>
                )}

                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.docTitle, { color: colors.heroDark }]} numberOfLines={1}>
                    {doc.original_name}
                  </Text>
                  <Text style={[styles.docMeta, { color: colors.textMuted }]}>
                    {doc.purpose === 'statement'
                      ? 'Bank Statement'
                      : doc.purpose === 'chat_receipt'
                      ? 'Receipt / Image'
                      : 'PDF Document'}{' '}
                    · {(doc.file_size / 1024).toFixed(1)} KB · {formatShortDate(doc.created_at.slice(0, 10))}
                  </Text>
                  {doc.summary ? (
                    <Text style={[styles.docSummary, { color: colors.textSecondary }]} numberOfLines={1}>
                      {doc.summary}
                    </Text>
                  ) : null}
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  {isImg ? (
                    <ImageIcon size={16} color={colors.textMuted} />
                  ) : (
                    <ExternalLink size={16} color={colors.textMuted} />
                  )}
                  <Pressable
                    hitSlop={8}
                    disabled={deletingId === doc.id}
                    onPress={() => {
                      setConfirmDoc(doc);
                      setConfirmDocOpen(true);
                    }}
                  >
                    <Trash2 size={16} color={colors.danger} />
                  </Pressable>
                </View>
              </Pressable>
            );
          })
        )}
      </ScrollView>

      <Modal
        visible={Boolean(previewImg)}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewImg(null)}
      >
        <View style={styles.lightbox}>
          <Pressable style={styles.closeBtn} onPress={() => setPreviewImg(null)} hitSlop={10}>
            <X size={24} color="#FFF" />
          </Pressable>
          {previewImg ? (
            <Image source={{ uri: previewImg }} style={styles.fullImg} contentFit="contain" />
          ) : null}
        </View>
      </Modal>

      <Modal
        visible={confirmDocOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmDocOpen(false)}
      >
        <View style={{ flex: 1, backgroundColor: colors.backdropStrong, justifyContent: 'center', padding: Spacing.lg }}>
          <View style={{ backgroundColor: colors.surface, borderRadius: 22, padding: 20, gap: 12, borderWidth: 1, borderColor: colors.border }}>
            <Text style={{ fontSize: 17.5, fontWeight: '800', color: colors.heroDark }}>Delete document?</Text>
            <Text style={{ fontSize: 13, lineHeight: 19, color: colors.textSecondary }}>
              Remove "{confirmDoc?.original_name || ''}" from your saved documents vault?
            </Text>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 2 }}>
              <Pressable
                style={{ flex: 1, backgroundColor: colors.surfaceMuted, paddingVertical: 12, borderRadius: Radius.full, alignItems: 'center' }}
                onPress={() => setConfirmDocOpen(false)}
              >
                <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>Cancel</Text>
              </Pressable>
              <Pressable
                style={{ flex: 1, backgroundColor: colors.danger, paddingVertical: 12, borderRadius: Radius.full, alignItems: 'center' }}
                onPress={() => {
                  const target = confirmDoc;
                  setConfirmDocOpen(false);
                  if (target) removeDoc(target.id);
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

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  headerTitle: { fontSize: 17, fontWeight: '800' },
  filterChip: {
    paddingHorizontal: 13,
    paddingVertical: 6.5,
    borderRadius: Radius.full,
    borderWidth: 1,
  },
  filterText: { fontSize: 12, fontWeight: '700' },
  scroll: { padding: Spacing.md, gap: 10, paddingBottom: 40 },
  infoBanner: { padding: 12, borderRadius: 14, borderWidth: 1 },
  infoText: { fontSize: 12.5, fontWeight: '600', lineHeight: 18 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 18,
    borderWidth: 1,
    ...Shadow.card,
  },
  thumb: { width: 46, height: 46, borderRadius: 11 },
  docIcon: { width: 46, height: 46, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  docTitle: { fontSize: 14, fontWeight: '800' },
  docMeta: { fontSize: 11, marginTop: 2 },
  docSummary: { fontSize: 11.5, marginTop: 2 },
  emptyCard: {
    padding: 28,
    borderRadius: 24,
    alignItems: 'center',
    borderWidth: 1,
    gap: 8,
    marginTop: 12,
  },
  emptyTitle: { fontSize: 17, fontWeight: '800' },
  emptySub: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
  lightbox: {
    flex: 1,
    backgroundColor: 'rgba(2,6,23,0.94)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  closeBtn: {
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
  fullImg: { width: '100%', height: '80%' },
});
