// File API service — local build.
// Attachment uploads are handled natively by the Android app (FileChooserHandler);
// the web layer keeps the upstream signatures and degrades gracefully.

import { SignedUrlResponse } from '../types/response';

/**
 * File info type
 */
export interface FileInfo {
  file_id: string;
  filename: string;
  content_type?: string;
  size?: number;
  upload_date: string;
  metadata?: Record<string, any>;
  file_url?: string;
}

function fileToInfo(file: File): FileInfo {
  return {
    file_id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    filename: file.name,
    content_type: file.type || undefined,
    size: file.size,
    upload_date: new Date().toISOString(),
  };
}

/**
 * Upload file — local stub: returns descriptor without persisting.
 */
export async function uploadFile(file: File, _metadata?: Record<string, any>): Promise<FileInfo> {
  console.warn('[ag] uploadFile is a local stub (native upload path)');
  return fileToInfo(file);
}

/**
 * Download file — not available locally.
 */
export async function downloadFile(_fileId: string): Promise<Blob> {
  return new Blob();
}

/**
 * Delete file — local registry only.
 */
export async function deleteFile(_fileId: string): Promise<boolean> {
  return true;
}

/**
 * Get file info — local stub.
 */
export async function getFileInfo(_fileId: string): Promise<FileInfo | null> {
  return null;
}

/**
 * Signed URL — not applicable locally.
 */
export async function createFileSignedUrl(_fileId: string, _expireMinutes: number = 15): Promise<SignedUrlResponse> {
  return { signed_url: '', expires_in: 0 };
}

export async function getFileDownloadUrl(
  _fileId: string,
  _filename?: string,
  _expireMinutes?: number,
): Promise<string> {
  return '';
}
