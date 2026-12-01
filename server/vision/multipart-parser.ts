/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { IncomingMessage } from 'node:http';
import { sanitizeUntrustedText } from '../security';

export interface MultipartFilePart {
  readonly fieldName: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly buffer: Buffer;
}

export interface ParsedMultipartUpload {
  readonly files: readonly MultipartFilePart[];
  readonly fields: Readonly<Record<string, string>>;
  readonly totalBytesRead: number;
}

export interface MultipartParserOptions {
  readonly maxFiles: number;
  readonly maxFileBytes: number;
  readonly maxTotalBytes: number;
  readonly maxFields?: number;
  readonly maxFieldBytes?: number;
  readonly signal?: AbortSignal;
}

export class MultipartParseError extends Error {
  readonly statusCode: number;
  readonly errorCode: 'VALIDATION_ERROR' | 'PAYLOAD_TOO_LARGE' | 'REQUEST_CANCELLED';

  constructor(
    message: string,
    statusCode: number,
    errorCode: 'VALIDATION_ERROR' | 'PAYLOAD_TOO_LARGE' | 'REQUEST_CANCELLED'
  ) {
    super(message);
    this.name = 'MultipartParseError';
    this.statusCode = statusCode;
    this.errorCode = errorCode;
  }
}

const CRLF = Buffer.from('\r\n');
const DOUBLE_CRLF = Buffer.from('\r\n\r\n');

function extractBoundary(contentTypeHeader: string | undefined): string | null {
  if (!contentTypeHeader || typeof contentTypeHeader !== 'string') return null;
  const trimmed = contentTypeHeader.trim();
  if (!/^multipart\/form-data\b/i.test(trimmed)) return null;

  const match = trimmed.match(/;\s*boundary=(?:"([^"]{1,128})"|([^\s;]{1,128}))/i);
  const boundary = match?.[1] ?? match?.[2];
  if (!boundary || boundary.length === 0) return null;
  // Reject control chars or unsafe boundary characters
  if (/[\r\n\x00-\x1F\x7F]/.test(boundary)) return null;
  return boundary;
}

function parseContentDisposition(headerValue: string): {
  fieldName: string | null;
  fileName: string | null;
} {
  const nameMatch = headerValue.match(/;\s*name="([^"]*)"/i);
  const fileNameMatch = headerValue.match(/;\s*filename="([^"]*)"/i);
  const rawName = nameMatch ? sanitizeUntrustedText(nameMatch[1], 64) : null;
  const rawFileName = fileNameMatch
    ? sanitizeUntrustedText(fileNameMatch[1].replace(/^.*[\\/]/, ''), 160)
    : null;
  return {
    fieldName: rawName && rawName.length > 0 ? rawName : null,
    fileName: rawFileName
  };
}

/**
 * Reads a bounded raw body from an HTTP request stream with immediate abort & byte-limit enforcement.
 */
function readBoundedRequestBody(
  req: IncomingMessage,
  maxTotalBytes: number,
  signal?: AbortSignal
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new MultipartParseError('Upload cancelled before completion.', 499, 'REQUEST_CANCELLED'));
      return;
    }

    const declaredLength = Number(req.headers['content-length']);
    if (Number.isFinite(declaredLength) && declaredLength > maxTotalBytes) {
      req.resume();
      reject(
        new MultipartParseError(
          `Multipart upload exceeds maximum allowed request size (${maxTotalBytes} bytes).`,
          413,
          'PAYLOAD_TOO_LARGE'
        )
      );
      return;
    }

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const cleanup = () => {
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('error', onError);
      req.off('aborted', onAborted);
      signal?.removeEventListener('abort', onSignalAbort);
    };

    const fail = (err: MultipartParseError) => {
      if (settled) return;
      settled = true;
      cleanup();
      for (const chunk of chunks) {
        chunk.fill(0);
      }
      chunks.length = 0;
      reject(err);
    };

    const onSignalAbort = () => {
      fail(new MultipartParseError('Upload request was cancelled.', 499, 'REQUEST_CANCELLED'));
    };

    const onAborted = () => {
      fail(new MultipartParseError('Client aborted the multipart upload.', 499, 'REQUEST_CANCELLED'));
    };

    const onError = () => {
      fail(new MultipartParseError('Failed while reading multipart upload stream.', 400, 'VALIDATION_ERROR'));
    };

    const onData = (chunk: Buffer | string) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > maxTotalBytes) {
        req.pause();
        fail(
          new MultipartParseError(
            `Multipart upload exceeds maximum allowed request size (${maxTotalBytes} bytes).`,
            413,
            'PAYLOAD_TOO_LARGE'
          )
        );
        return;
      }
      chunks.push(buf);
    };

    const onEnd = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(Buffer.concat(chunks, totalBytes));
    };

    signal?.addEventListener('abort', onSignalAbort, { once: true });
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('aborted', onAborted);
  });
}

/**
 * Parses a strict RFC 7578 `multipart/form-data` request with hard caps on total size,
 * per-file size, file count, and field count. Rejects malformed or truncated multipart payloads.
 */
export async function parseMultipartUpload(
  req: IncomingMessage,
  options: MultipartParserOptions
): Promise<ParsedMultipartUpload> {
  const maxFields = options.maxFields ?? 16;
  const maxFieldBytes = options.maxFieldBytes ?? 16 * 1024;

  const boundary = extractBoundary(
    typeof req.headers['content-type'] === 'string' ? req.headers['content-type'] : undefined
  );
  if (!boundary) {
    throw new MultipartParseError(
      'Expected Content-Type: multipart/form-data with a valid boundary parameter.',
      400,
      'VALIDATION_ERROR'
    );
  }

  const rawBody = await readBoundedRequestBody(req, options.maxTotalBytes, options.signal);
  if (rawBody.length === 0) {
    throw new MultipartParseError('Multipart upload body is empty.', 400, 'VALIDATION_ERROR');
  }

  const delimiter = Buffer.from(`--${boundary}`);
  const firstIdx = rawBody.indexOf(delimiter);
  if (firstIdx === -1) {
    rawBody.fill(0);
    throw new MultipartParseError('Malformed multipart payload: opening boundary not found.', 400, 'VALIDATION_ERROR');
  }

  const files: MultipartFilePart[] = [];
  const fields: Record<string, string> = {};
  let fieldCount = 0;
  let cursor = firstIdx + delimiter.length;
  let sawClosingBoundary = false;

  const wipeAll = () => {
    rawBody.fill(0);
    for (const file of files) {
      file.buffer.fill(0);
    }
  };

  try {
    while (cursor < rawBody.length) {
      // Check for closing boundary `--`
      if (rawBody[cursor] === 0x2d && rawBody[cursor + 1] === 0x2d) {
        sawClosingBoundary = true;
        break;
      }

      // Expect CRLF after boundary line
      if (rawBody[cursor] !== CRLF[0] || rawBody[cursor + 1] !== CRLF[1]) {
        throw new MultipartParseError(
          'Malformed multipart payload: missing CRLF after boundary delimiter.',
          400,
          'VALIDATION_ERROR'
        );
      }
      cursor += 2;

      const headerEndIdx = rawBody.indexOf(DOUBLE_CRLF, cursor);
      if (headerEndIdx === -1) {
        throw new MultipartParseError(
          'Malformed multipart payload: unterminated part headers.',
          400,
          'VALIDATION_ERROR'
        );
      }

      const headerBlock = rawBody.subarray(cursor, headerEndIdx).toString('utf8');
      const bodyStart = headerEndIdx + DOUBLE_CRLF.length;

      // Locate next boundary preceded by CRLF
      const nextBoundarySearch = Buffer.concat([CRLF, delimiter]);
      const nextBoundaryIdx = rawBody.indexOf(nextBoundarySearch, bodyStart);
      if (nextBoundaryIdx === -1) {
        throw new MultipartParseError(
          'Malformed or truncated multipart payload: missing closing boundary.',
          400,
          'VALIDATION_ERROR'
        );
      }

      const partSlice = rawBody.subarray(bodyStart, nextBoundaryIdx);
      cursor = nextBoundaryIdx + CRLF.length + delimiter.length;

      // Parse part headers
      const headerMap = new Map<string, string>();
      for (const line of headerBlock.split('\r\n')) {
        const colonIdx = line.indexOf(':');
        if (colonIdx <= 0) continue;
        const key = line.slice(0, colonIdx).trim().toLowerCase();
        const val = line.slice(colonIdx + 1).trim();
        headerMap.set(key, val);
      }

      const disposition = headerMap.get('content-disposition');
      if (!disposition || !/^form-data\b/i.test(disposition)) {
        throw new MultipartParseError(
          'Malformed multipart part: missing valid Content-Disposition header.',
          400,
          'VALIDATION_ERROR'
        );
      }

      const { fieldName, fileName } = parseContentDisposition(disposition);
      if (!fieldName) {
        throw new MultipartParseError(
          'Malformed multipart part: missing field name.',
          400,
          'VALIDATION_ERROR'
        );
      }

      if (fileName !== null) {
        if (files.length >= options.maxFiles) {
          throw new MultipartParseError(
            `Too many images in a single analysis request (maximum ${options.maxFiles}).`,
            400,
            'VALIDATION_ERROR'
          );
        }
        if (partSlice.length > options.maxFileBytes) {
          throw new MultipartParseError(
            `Uploaded image "${fileName || fieldName}" exceeds maximum compressed size of ${options.maxFileBytes} bytes.`,
            413,
            'PAYLOAD_TOO_LARGE'
          );
        }
        const mimeType = sanitizeUntrustedText(
          headerMap.get('content-type') ?? 'application/octet-stream',
          100
        ).toLowerCase();
        const copy = Buffer.allocUnsafe(partSlice.length);
        partSlice.copy(copy);
        files.push({
          fieldName,
          fileName: fileName || `upload-${files.length + 1}`,
          mimeType,
          buffer: copy
        });
      } else {
        fieldCount += 1;
        if (fieldCount > maxFields) {
          throw new MultipartParseError(
            `Too many form fields in multipart upload (maximum ${maxFields}).`,
            400,
            'VALIDATION_ERROR'
          );
        }
        if (partSlice.length > maxFieldBytes) {
          throw new MultipartParseError(
            `Form field "${fieldName}" exceeds maximum size of ${maxFieldBytes} bytes.`,
            413,
            'PAYLOAD_TOO_LARGE'
          );
        }
        fields[fieldName] = partSlice.toString('utf8');
      }
    }

    if (!sawClosingBoundary) {
      throw new MultipartParseError(
        'Malformed or truncated multipart payload: missing terminating boundary.',
        400,
        'VALIDATION_ERROR'
      );
    }

    const totalBytesRead = rawBody.length;
    rawBody.fill(0);

    return {
      files,
      fields,
      totalBytesRead
    };
  } catch (err) {
    wipeAll();
    throw err;
  }
}
