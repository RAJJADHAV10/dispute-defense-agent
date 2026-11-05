import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatBytes,
  isFileSupported,
  MAX_FILE_SIZE_BYTES,
  SUPPORTED_EXTENSIONS,
} from './evidence-utils';

describe('frontend evidence-utils', () => {
  test('formatBytes formats 0, bytes, KB, and MB correctly', () => {
    assert.equal(formatBytes(0), '0 B');
    assert.equal(formatBytes(500), '500.0 B');
    assert.equal(formatBytes(1024), '1.0 KB');
    assert.equal(formatBytes(1536), '1.5 KB');
    assert.equal(formatBytes(1024 * 1024), '1.0 MB');
    assert.equal(formatBytes(3.5 * 1024 * 1024), '3.5 MB');
  });

  test('isFileSupported accepts all backend-approved file extensions', () => {
    const validExtensions = ['pdf', 'png', 'jpg', 'jpeg', 'txt', 'csv', 'md', 'markdown', 'json'];

    for (const ext of validExtensions) {
      const mockFile = {
        name: `evidence_document.${ext}`,
        size: 1024 * 50, // 50 KB
        type: '',
      } as File;

      const check = isFileSupported(mockFile);
      assert.equal(check.supported, true, `Expected .${ext} to be supported`);
      assert.equal(check.reason, undefined);
    }
  });

  test('isFileSupported rejects unsupported extensions like exe, zip, mp4', () => {
    const invalidExtensions = ['exe', 'zip', 'tar', 'sh', 'mp4', 'docx', 'xlsx'];

    for (const ext of invalidExtensions) {
      const mockFile = {
        name: `dangerous_file.${ext}`,
        size: 1024 * 10,
        type: 'application/octet-stream',
      } as File;

      const check = isFileSupported(mockFile);
      assert.equal(check.supported, false, `Expected .${ext} to be rejected`);
      assert(check.reason?.includes('Unsupported file type'));
    }
  });

  test('isFileSupported enforces strict 5 MB file size limit', () => {
    // 5 MB exact - allowed
    const exactFile = {
      name: 'exact_5mb.pdf',
      size: MAX_FILE_SIZE_BYTES,
      type: 'application/pdf',
    } as File;
    assert.equal(isFileSupported(exactFile).supported, true);

    // 5 MB + 1 byte - rejected
    const oversizedFile = {
      name: 'too_large.pdf',
      size: MAX_FILE_SIZE_BYTES + 1,
      type: 'application/pdf',
    } as File;
    const check = isFileSupported(oversizedFile);
    assert.equal(check.supported, false);
    assert(check.reason?.includes('exceeds the 5 MB limit'));
  });

  test('isFileSupported rejects empty files (0 bytes)', () => {
    const emptyFile = {
      name: 'empty.txt',
      size: 0,
      type: 'text/plain',
    } as File;

    const check = isFileSupported(emptyFile);
    assert.equal(check.supported, false);
    assert(check.reason?.includes('empty (0 bytes)'));
  });
});

