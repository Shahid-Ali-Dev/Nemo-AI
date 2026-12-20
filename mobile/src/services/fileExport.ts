// mobile/src/services/fileExport.ts
import { Alert, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import { Directory, File, Paths } from 'expo-file-system';

const SAF_DIR_STORAGE_KEY = 'nemo_export_saf_dir_v1';

export type ExportFileEncoding = 'base64' | 'utf8';

export interface SaveExportFileOptions {
  fileName: string;
  mimeType: string;
  data: string;
  encoding: ExportFileEncoding;
  /** Prompt user to pick a new Android folder instead of reusing the saved one. */
  forcePickDirectory?: boolean;
}

export interface SaveExportFileResult {
  status: 'saved' | 'cancelled';
  fileName: string;
  /** Short human-readable location label (e.g. "Download", "Files"). */
  location?: string;
}

/** Strip parameters like ";charset=utf-8" which Android SAF rejects or mangles. */
function cleanMime(mimeType: string): string {
  return (mimeType || 'application/octet-stream').split(';')[0].trim().toLowerCase();
}

/** Split "nemo_report_2026-12.pdf" -> { baseName: "nemo_report_2026-12", ext: "pdf" }. */
function splitFileName(fileName: string): { baseName: string; ext: string } {
  const safe = (fileName || 'nemo_export').replace(/[\\/:*?"<>|]/g, '_');
  const dot = safe.lastIndexOf('.');
  if (dot <= 0) return { baseName: safe, ext: '' };
  return { baseName: safe.slice(0, dot), ext: safe.slice(dot + 1) };
}

/** Decode base64 string into a Uint8Array (for web Blob downloads). */
function base64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/** Convert a SAF tree URI into a friendly folder name for toast messages. */
export function formatSafFolderLabel(uri: string | null | undefined): string {
  if (!uri) return 'selected folder';
  try {
    const decoded = decodeURIComponent(uri);
    const colonIdx = decoded.lastIndexOf(':');
    const tail = colonIdx >= 0 ? decoded.slice(colonIdx + 1) : decoded.split('/').pop() || '';
    const cleaned = tail.replace(/\/+$/, '').trim();
    if (!cleaned) return 'selected folder';
    const parts = cleaned.split('/').filter(Boolean);
    return parts[parts.length - 1] || cleaned;
  } catch {
    return 'selected folder';
  }
}

/**
 * Android 11+ returns the virtual Downloads provider tree URI when a user picks
 * the top-level "Downloads" folder. That root URI is frequently non-writable via SAF.
 */
function isRestrictedDownloadsTreeUri(uri: string | null | undefined): boolean {
  if (!uri) return false;
  try {
    const decoded = decodeURIComponent(uri).toLowerCase();
    return (
      decoded.includes('com.android.providers.downloads.documents/tree/downloads') &&
      !decoded.includes('/tree/raw:')
    );
  } catch {
    return uri.toLowerCase().includes('com.android.providers.downloads.documents/tree/downloads');
  }
}

function getDefaultAndroidInitialUri(): string {
  // Prefer Documents over Download so Android opens a real writable externalstorage tree
  return LegacyFileSystem.StorageAccessFramework.getUriForDirectoryInRoot('Documents');
}

function isUnwritableSafError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || '').toLowerCase();
  return (
    msg.includes("isn't writable") ||
    msg.includes('not writable') ||
    msg.includes('cannot create file') ||
    msg.includes('permission') ||
    msg.includes('file could not be created') ||
    msg.includes('downloads.documents')
  );
}

function promptPickAnotherFolder(title: string, message: string): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Choose Folder', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) }
    );
  });
}

export async function getSavedExportDirectoryLabel(): Promise<string | null> {
  if (Platform.OS !== 'android') return null;
  try {
    const uri = await AsyncStorage.getItem(SAF_DIR_STORAGE_KEY);
    if (!uri) return null;
    if (isRestrictedDownloadsTreeUri(uri)) {
      await AsyncStorage.removeItem(SAF_DIR_STORAGE_KEY).catch(() => {});
      return null;
    }
    return formatSafFolderLabel(uri);
  } catch {
    return null;
  }
}

export async function clearSavedExportDirectory(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    await AsyncStorage.removeItem(SAF_DIR_STORAGE_KEY);
  } catch {}
}

/**
 * Let the Android user pick a new default export directory.
 * Returns the friendly folder name, or null if cancelled.
 */
export async function pickExportDirectory(): Promise<string | null> {
  if (Platform.OS !== 'android') return null;
  const initialUri = getDefaultAndroidInitialUri();

  for (let attempt = 0; attempt < 3; attempt++) {
    const perms = await LegacyFileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync(initialUri);
    if (!perms.granted || !perms.directoryUri) {
      return null;
    }
    if (isRestrictedDownloadsTreeUri(perms.directoryUri)) {
      const retry = await promptPickAnotherFolder(
        'Choose a Different Folder',
        "Android doesn't allow apps to save directly into the top-level Downloads folder. Please select Documents or a subfolder (for example, create a Nemo folder inside Downloads)."
      );
      if (!retry) return null;
      continue;
    }
    await AsyncStorage.setItem(SAF_DIR_STORAGE_KEY, perms.directoryUri).catch(() => {});
    return formatSafFolderLabel(perms.directoryUri);
  }

  return null;
}

async function writeToSafDirectory(
  directoryUri: string,
  fileName: string,
  mimeType: string,
  data: string,
  encoding: ExportFileEncoding
): Promise<string> {
  const { baseName } = splitFileName(fileName);
  const safeMime = cleanMime(mimeType);

  // Try legacy SAF first; if legacy rejects with a false-negative canWrite() check,
  // fall back to Expo 58's modern Directory/File API which delegates directly to Android.
  let targetUri: string;
  try {
    targetUri = await LegacyFileSystem.StorageAccessFramework.createFileAsync(
      directoryUri,
      baseName,
      safeMime
    );
  } catch (legacyErr) {
    if (!isUnwritableSafError(legacyErr)) {
      throw legacyErr;
    }
    const dir = new Directory(directoryUri);
    const createdFile = dir.createFile(baseName, safeMime);
    try {
      await createdFile.write(data, { encoding });
      return createdFile.uri;
    } catch (writeErr) {
      await LegacyFileSystem.deleteAsync(createdFile.uri, { idempotent: true }).catch(() => {});
      throw writeErr;
    }
  }

  try {
    await LegacyFileSystem.writeAsStringAsync(targetUri, data, {
      encoding:
        encoding === 'base64'
          ? LegacyFileSystem.EncodingType.Base64
          : LegacyFileSystem.EncodingType.UTF8,
    });
    return targetUri;
  } catch (err) {
    // Clean up empty placeholder file if writing failed
    await LegacyFileSystem.deleteAsync(targetUri, { idempotent: true }).catch(() => {});
    throw err;
  }
}

/**
 * Save/download an exported report or statement without opening a broken OS share sheet.
 * - Web: triggers a standard browser download.
 * - Android: saves the real file directly into a user-chosen folder via Storage Access Framework.
 * - iOS: saves into the app Documents directory and opens Quick Look preview when supported.
 */
export async function saveExportedFile(options: SaveExportFileOptions): Promise<SaveExportFileResult> {
  const { fileName, mimeType, data, encoding, forcePickDirectory } = options;

  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    const safeMime = cleanMime(mimeType);
    const blob =
      encoding === 'base64'
        ? new Blob([base64ToUint8Array(data)], { type: safeMime })
        : new Blob([data], { type: mimeType || safeMime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { status: 'saved', fileName };
  }

  if (Platform.OS === 'android') {
    let dirUri = forcePickDirectory
      ? null
      : await AsyncStorage.getItem(SAF_DIR_STORAGE_KEY).catch(() => null);

    // Discard any previously saved restricted virtual Downloads root URI
    if (dirUri && isRestrictedDownloadsTreeUri(dirUri)) {
      await AsyncStorage.removeItem(SAF_DIR_STORAGE_KEY).catch(() => {});
      dirUri = null;
    }

    // Try previously granted directory first for one-tap saving
    if (dirUri) {
      try {
        await writeToSafDirectory(dirUri, fileName, mimeType, data, encoding);
        return {
          status: 'saved',
          fileName,
          location: formatSafFolderLabel(dirUri),
        };
      } catch {
        // Permission may have been revoked or folder removed; prompt again below
        await AsyncStorage.removeItem(SAF_DIR_STORAGE_KEY).catch(() => {});
        dirUri = null;
      }
    }

    const initialUri = getDefaultAndroidInitialUri();
    for (let attempt = 0; attempt < 3; attempt++) {
      const perms = await LegacyFileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync(initialUri);
      if (!perms.granted || !perms.directoryUri) {
        return { status: 'cancelled', fileName };
      }

      dirUri = perms.directoryUri;
      try {
        await writeToSafDirectory(dirUri, fileName, mimeType, data, encoding);
        if (!isRestrictedDownloadsTreeUri(dirUri)) {
          await AsyncStorage.setItem(SAF_DIR_STORAGE_KEY, dirUri).catch(() => {});
        }
        return {
          status: 'saved',
          fileName,
          location: formatSafFolderLabel(dirUri),
        };
      } catch (err) {
        await AsyncStorage.removeItem(SAF_DIR_STORAGE_KEY).catch(() => {});
        if (isRestrictedDownloadsTreeUri(dirUri) || isUnwritableSafError(err)) {
          const retry = await promptPickAnotherFolder(
            'Choose a Different Folder',
            "Android doesn't allow saving directly to that folder (like the top-level Downloads folder). Please pick Documents or a subfolder (e.g. Downloads/Nemo)."
          );
          if (!retry) {
            return { status: 'cancelled', fileName };
          }
          continue;
        }
        throw err;
      }
    }

    throw new Error(
      "Could not save to the selected folder. Please choose Documents or create a subfolder inside Downloads."
    );
  }

  // iOS: persist inside app Documents directory and present native Quick Look preview
  const destDir = LegacyFileSystem.documentDirectory || LegacyFileSystem.cacheDirectory || '';
  const targetUri = `${destDir}${fileName}`;
  await LegacyFileSystem.writeAsStringAsync(targetUri, data, {
    encoding:
      encoding === 'base64'
        ? LegacyFileSystem.EncodingType.Base64
        : LegacyFileSystem.EncodingType.UTF8,
  });

  try {
    const file = new File(Paths.document, fileName);
    if (await File.canPreview(file)) {
      await file.preview({ title: fileName, mimeType: cleanMime(mimeType) });
    }
  } catch {
    // File is still safely saved even if Quick Look preview is unavailable for this format
  }

  return { status: 'saved', fileName, location: 'Files' };
}
