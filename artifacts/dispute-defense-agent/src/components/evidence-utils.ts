export const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export const SUPPORTED_EXTENSIONS = [
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.txt',
  '.csv',
  '.md',
  '.markdown',
  '.json',
];

export const SUPPORTED_MIME_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'text/plain',
  'text/csv',
  'text/markdown',
  'application/json',
];

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
}

export function isFileSupported(file: File): { supported: boolean; reason?: string } {
  const ext = `.${file.name.split('.').pop()?.toLowerCase()}`;
  const isExtensionValid = SUPPORTED_EXTENSIONS.includes(ext);

  if (!isExtensionValid) {
    return {
      supported: false,
      reason: `Unsupported file type (${ext || file.type || 'unknown'}). Supported formats: PDF, PNG, JPEG, TXT, CSV, MD, and JSON.`,
    };
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    return {
      supported: false,
      reason: `File "${file.name}" exceeds the 5 MB limit (${formatBytes(file.size)}).`,
    };
  }

  if (file.size === 0) {
    return {
      supported: false,
      reason: `File "${file.name}" is empty (0 bytes).`,
    };
  }

  return { supported: true };
}

export interface PreparedUploadPayload {
  filename: string;
  mimeType: string;
  content?: string;
  contentBase64?: string;
}

export function readFileForUpload(file: File): Promise<PreparedUploadPayload> {
  return new Promise((resolve, reject) => {
    const ext = `.${file.name.split('.').pop()?.toLowerCase()}`;
    const isText =
      file.type === 'text/plain' ||
      file.type === 'text/csv' ||
      file.type === 'text/markdown' ||
      file.type === 'application/json' ||
      ['.txt', '.csv', '.md', '.markdown', '.json'].includes(ext);

    const reader = new FileReader();

    if (isText) {
      reader.onload = () => {
        resolve({
          filename: file.name,
          mimeType: file.type || (ext === '.json' ? 'application/json' : ext === '.csv' ? 'text/csv' : 'text/plain'),
          content: (reader.result as string) || '',
        });
      };
      reader.onerror = () => reject(new Error(`Failed to read "${file.name}" as text.`));
      reader.readAsText(file, 'utf-8');
    } else {
      reader.onload = () => {
        const dataUrl = reader.result as string;
        const base64 = dataUrl.replace(/^data:[^;]+;base64,/, '');
        resolve({
          filename: file.name,
          mimeType: file.type || (ext === '.pdf' ? 'application/pdf' : ext === '.png' ? 'image/png' : 'image/jpeg'),
          contentBase64: base64,
        });
      };
      reader.onerror = () => reject(new Error(`Failed to read "${file.name}".`));
      reader.readAsDataURL(file);
    }
  });
}
