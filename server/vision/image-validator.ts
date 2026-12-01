/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

export type SupportedVisionMimeType = 'image/jpeg' | 'image/png' | 'image/webp';

export const VISION_IMAGE_LIMITS = Object.freeze({
  maxFileBytes: 8 * 1024 * 1024, // 8 MiB compressed per image
  maxWidthPx: 4096,
  maxHeightPx: 4096,
  maxTotalPixels: 16_000_000, // 16 megapixels per image
  maxImagesPerRequest: 4,
  maxMultipartOverheadBytes: 256 * 1024,
  acceptedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'] as readonly SupportedVisionMimeType[]
});

export class ImageValidationError extends Error {
  readonly statusCode: number;
  readonly errorCode: 'VALIDATION_ERROR' | 'PAYLOAD_TOO_LARGE' | 'UNSUPPORTED_MEDIA_TYPE' | 'INVALID_IMAGE';
  readonly reasonCode: string;

  constructor(params: {
    message: string;
    statusCode: number;
    errorCode: 'VALIDATION_ERROR' | 'PAYLOAD_TOO_LARGE' | 'UNSUPPORTED_MEDIA_TYPE' | 'INVALID_IMAGE';
    reasonCode: string;
  }) {
    super(params.message);
    this.name = 'ImageValidationError';
    this.statusCode = params.statusCode;
    this.errorCode = params.errorCode;
    this.reasonCode = params.reasonCode;
  }
}

export interface ValidatedNormalizedImage {
  readonly imageId: string;
  readonly fileName: string;
  readonly detectedFormat: SupportedVisionMimeType;
  readonly width: number;
  readonly height: number;
  readonly pixelCount: number;
  readonly originalSizeBytes: number;
  readonly normalizedSizeBytes: number;
  readonly sha256: string;
  readonly normalizedBuffer: Buffer;
  readonly metadataStripped: boolean;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Precompute IEEE 802.3 CRC-32 lookup table for strict PNG chunk verification
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function computeCrc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function assertDimensionsWithinLimits(width: number, height: number, fileName: string): number {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new ImageValidationError({
      message: `Image "${fileName}" has invalid non-positive dimensions (${width}x${height}).`,
      statusCode: 400,
      errorCode: 'INVALID_IMAGE',
      reasonCode: 'INVALID_DIMENSIONS'
    });
  }
  if (width > VISION_IMAGE_LIMITS.maxWidthPx || height > VISION_IMAGE_LIMITS.maxHeightPx) {
    throw new ImageValidationError({
      message: `Image "${fileName}" dimensions (${width}x${height}) exceed maximum allowed ${VISION_IMAGE_LIMITS.maxWidthPx}x${VISION_IMAGE_LIMITS.maxHeightPx} pixels.`,
      statusCode: 400,
      errorCode: 'INVALID_IMAGE',
      reasonCode: 'EXCESSIVE_DIMENSIONS'
    });
  }
  const pixelCount = width * height;
  if (pixelCount > VISION_IMAGE_LIMITS.maxTotalPixels) {
    throw new ImageValidationError({
      message: `Image "${fileName}" total pixel count (${pixelCount.toLocaleString()}) exceeds maximum allowed ${VISION_IMAGE_LIMITS.maxTotalPixels.toLocaleString()} pixels (16 MP).`,
      statusCode: 400,
      errorCode: 'INVALID_IMAGE',
      reasonCode: 'EXCESSIVE_PIXEL_COUNT'
    });
  }
  return pixelCount;
}

/**
 * Rejects text/markup/executable/archive/unsupported signatures explicitly before format parsing.
 */
function rejectDisallowedSignatures(buf: Buffer, fileName: string): void {
  // Check executables / archives / PDFs / GIFs / BMPs
  if (buf.length >= 4 && buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) {
    throw new ImageValidationError({
      message: `Unsupported executable binary rejected ("${fileName}").`,
      statusCode: 415,
      errorCode: 'UNSUPPORTED_MEDIA_TYPE',
      reasonCode: 'EXECUTABLE_REJECTED'
    });
  }
  if (buf.length >= 2 && buf[0] === 0x4d && buf[1] === 0x5a) {
    throw new ImageValidationError({
      message: `Unsupported executable binary rejected ("${fileName}").`,
      statusCode: 415,
      errorCode: 'UNSUPPORTED_MEDIA_TYPE',
      reasonCode: 'EXECUTABLE_REJECTED'
    });
  }
  if (
    buf.length >= 4 &&
    ((buf[0] === 0xcf && buf[1] === 0xfa && buf[2] === 0xed && buf[3] === 0xfe) ||
      (buf[0] === 0xfe && buf[1] === 0xed && buf[2] === 0xfa && buf[3] === 0xcf))
  ) {
    throw new ImageValidationError({
      message: `Unsupported executable binary rejected ("${fileName}").`,
      statusCode: 415,
      errorCode: 'UNSUPPORTED_MEDIA_TYPE',
      reasonCode: 'EXECUTABLE_REJECTED'
    });
  }
  if (buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === '%PDF') {
    throw new ImageValidationError({
      message: `PDF documents are not accepted for garment vision analysis ("${fileName}"). Use JPEG, PNG, or WebP.`,
      statusCode: 415,
      errorCode: 'UNSUPPORTED_MEDIA_TYPE',
      reasonCode: 'UNSUPPORTED_FORMAT'
    });
  }
  if (
    buf.length >= 6 &&
    (buf.subarray(0, 6).toString('ascii') === 'GIF87a' || buf.subarray(0, 6).toString('ascii') === 'GIF89a')
  ) {
    throw new ImageValidationError({
      message: `Animated or static GIF files are not accepted ("${fileName}"). Use JPEG, PNG, or WebP.`,
      statusCode: 415,
      errorCode: 'UNSUPPORTED_MEDIA_TYPE',
      reasonCode: 'UNSUPPORTED_ANIMATED_OR_GIF'
    });
  }

  // Check SVG / HTML / XML / script payloads (including leading BOM or whitespace)
  const headText = buf
    .subarray(0, Math.min(buf.length, 512))
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .trimStart()
    .toLowerCase();
  if (
    headText.startsWith('<svg') ||
    headText.startsWith('<?xml') ||
    headText.startsWith('<!doctype html') ||
    headText.startsWith('<html') ||
    headText.startsWith('<script') ||
    headText.includes('<svg')
  ) {
    throw new ImageValidationError({
      message: `SVG and HTML markup files are strictly prohibited ("${fileName}"). Use raster JPEG, PNG, or WebP.`,
      statusCode: 415,
      errorCode: 'UNSUPPORTED_MEDIA_TYPE',
      reasonCode: 'SVG_OR_HTML_REJECTED'
    });
  }
}

function pngChannelsForColorType(colorType: number): number | null {
  switch (colorType) {
    case 0:
      return 1; // Grayscale
    case 2:
      return 3; // Truecolor RGB
    case 3:
      return 1; // Indexed palette
    case 4:
      return 2; // Grayscale + Alpha
    case 6:
      return 4; // Truecolor RGBA
    default:
      return null;
  }
}

const PNG_STRIPPABLE_METADATA_CHUNKS = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']);

function validateAndNormalizePng(
  buf: Buffer,
  fileName: string
): { width: number; height: number; pixelCount: number; normalizedBuffer: Buffer; metadataStripped: boolean } {
  if (buf.length < 33) {
    throw new ImageValidationError({
      message: `PNG image "${fileName}" is truncated or malformed.`,
      statusCode: 400,
      errorCode: 'INVALID_IMAGE',
      reasonCode: 'TRUNCATED_PNG'
    });
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let sawIhdr = false;
  let sawIend = false;
  let metadataStripped = false;
  const idatChunks: Buffer[] = [];
  const keptChunkBuffers: Buffer[] = [PNG_SIGNATURE];

  while (offset < buf.length) {
    if (offset + 12 > buf.length) {
      throw new ImageValidationError({
        message: `PNG image "${fileName}" has a truncated chunk header.`,
        statusCode: 400,
        errorCode: 'INVALID_IMAGE',
        reasonCode: 'TRUNCATED_PNG_CHUNK'
      });
    }

    const chunkLength = buf.readUInt32BE(offset);
    if (chunkLength > 0x7fffffff || offset + 12 + chunkLength > buf.length) {
      throw new ImageValidationError({
        message: `PNG image "${fileName}" chunk extends beyond end of file (truncated or corrupted).`,
        statusCode: 400,
        errorCode: 'INVALID_IMAGE',
        reasonCode: 'TRUNCATED_PNG_DATA'
      });
    }

    const chunkType = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + chunkLength;
    const expectedCrc = buf.readUInt32BE(dataEnd);
    const actualCrc = computeCrc32(buf.subarray(offset + 4, dataEnd));

    if (actualCrc !== expectedCrc) {
      throw new ImageValidationError({
        message: `PNG image "${fileName}" failed CRC integrity verification (corrupted ${chunkType} chunk).`,
        statusCode: 400,
        errorCode: 'INVALID_IMAGE',
        reasonCode: 'CORRUPTED_PNG_CRC'
      });
    }

    if (!sawIhdr) {
      if (chunkType !== 'IHDR' || chunkLength !== 13) {
        throw new ImageValidationError({
          message: `PNG image "${fileName}" must begin with a valid 13-byte IHDR chunk.`,
          statusCode: 400,
          errorCode: 'INVALID_IMAGE',
          reasonCode: 'INVALID_PNG_IHDR'
        });
      }
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
      bitDepth = buf[dataStart + 8];
      colorType = buf[dataStart + 9];
      const compression = buf[dataStart + 10];
      const filter = buf[dataStart + 11];
      interlace = buf[dataStart + 12];

      if (compression !== 0 || filter !== 0 || (interlace !== 0 && interlace !== 1)) {
        throw new ImageValidationError({
          message: `PNG image "${fileName}" has unsupported compression, filter, or interlace parameters.`,
          statusCode: 400,
          errorCode: 'INVALID_IMAGE',
          reasonCode: 'INVALID_PNG_HEADER_FLAGS'
        });
      }
      if (![1, 2, 4, 8, 16].includes(bitDepth) || pngChannelsForColorType(colorType) === null) {
        throw new ImageValidationError({
          message: `PNG image "${fileName}" has invalid bit depth or color type.`,
          statusCode: 400,
          errorCode: 'INVALID_IMAGE',
          reasonCode: 'INVALID_PNG_COLOR_TYPE'
        });
      }

      // Enforce dimension & 16 MP limit BEFORE decompressing any IDAT data (blocks decompression bombs)
      assertDimensionsWithinLimits(width, height, fileName);
      sawIhdr = true;
    }

    if (chunkType === 'acTL') {
      throw new ImageValidationError({
        message: `Animated PNG (APNG) files are not supported ("${fileName}"). Submit a static PNG, JPEG, or WebP.`,
        statusCode: 415,
        errorCode: 'UNSUPPORTED_MEDIA_TYPE',
        reasonCode: 'ANIMATED_PNG_REJECTED'
      });
    }

    if (chunkType === 'IDAT') {
      idatChunks.push(buf.subarray(dataStart, dataEnd));
    }

    if (PNG_STRIPPABLE_METADATA_CHUNKS.has(chunkType)) {
      metadataStripped = true;
    } else {
      keptChunkBuffers.push(buf.subarray(offset, dataEnd + 4));
    }

    offset = dataEnd + 4;
    if (chunkType === 'IEND') {
      sawIend = true;
      break;
    }
  }

  if (!sawIhdr || !sawIend || idatChunks.length === 0) {
    throw new ImageValidationError({
      message: `PNG image "${fileName}" is incomplete (missing IHDR, IDAT, or IEND chunk).`,
      statusCode: 400,
      errorCode: 'INVALID_IMAGE',
      reasonCode: 'INCOMPLETE_PNG'
    });
  }

  const pixelCount = assertDimensionsWithinLimits(width, height, fileName);
  const channels = pngChannelsForColorType(colorType)!;
  // Upper bound of inflated raw scanline bytes (interlaced Adam7 adds at most ~2x scanline filter overhead for tiny images)
  const rawScanlineBytes = height * (1 + Math.ceil((width * channels * bitDepth) / 8));
  const maxInflatedBytes =
    interlace === 1
      ? Math.min(64 * 1024 * 1024, rawScanlineBytes * 2 + 4096)
      : Math.min(64 * 1024 * 1024, rawScanlineBytes + 64);

  const combinedIdat = Buffer.concat(idatChunks);
  let inflated: Buffer | null = null;
  try {
    inflated = zlib.inflateSync(combinedIdat, { maxOutputLength: maxInflatedBytes });
    if (interlace === 0 && inflated.length < rawScanlineBytes) {
      throw new ImageValidationError({
        message: `PNG image "${fileName}" pixel stream is truncated (${inflated.length} < ${rawScanlineBytes} expected bytes).`,
        statusCode: 400,
        errorCode: 'INVALID_IMAGE',
        reasonCode: 'TRUNCATED_PNG_IDAT'
      });
    }
  } catch (err) {
    if (err instanceof ImageValidationError) throw err;
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ERR_BUFFER_TOO_LARGE') {
      throw new ImageValidationError({
        message: `PNG image "${fileName}" rejected as a suspected decompression bomb.`,
        statusCode: 400,
        errorCode: 'INVALID_IMAGE',
        reasonCode: 'DECOMPRESSION_BOMB'
      });
    }
    throw new ImageValidationError({
      message: `PNG image "${fileName}" has corrupted compressed image data.`,
      statusCode: 400,
      errorCode: 'INVALID_IMAGE',
      reasonCode: 'CORRUPTED_PNG_ZLIB'
    });
  } finally {
    if (inflated) inflated.fill(0);
    combinedIdat.fill(0);
  }

  const normalizedBuffer = Buffer.concat(keptChunkBuffers);
  return {
    width,
    height,
    pixelCount,
    normalizedBuffer,
    metadataStripped
  };
}

const JPEG_SOF_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf
]);

function validateAndNormalizeJpeg(
  buf: Buffer,
  fileName: string
): { width: number; height: number; pixelCount: number; normalizedBuffer: Buffer; metadataStripped: boolean } {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    throw new ImageValidationError({
      message: `JPEG image "${fileName}" does not begin with a valid SOI marker.`,
      statusCode: 400,
      errorCode: 'INVALID_IMAGE',
      reasonCode: 'INVALID_JPEG_SOI'
    });
  }

  let offset = 2;
  let width = 0;
  let height = 0;
  let sawSof = false;
  let sawSos = false;
  let sawEoi = false;
  let metadataStripped = false;
  const keptSegments: Buffer[] = [Buffer.from([0xff, 0xd8])];

  while (offset < buf.length) {
    // Skip optional fill 0xFF bytes before marker
    while (offset < buf.length && buf[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= buf.length) {
      throw new ImageValidationError({
        message: `JPEG image "${fileName}" ended unexpectedly inside a marker.`,
        statusCode: 400,
        errorCode: 'INVALID_IMAGE',
        reasonCode: 'TRUNCATED_JPEG'
      });
    }

    const marker = buf[offset];
    offset += 1;

    if (marker === 0xd9) {
      // EOI
      sawEoi = true;
      keptSegments.push(Buffer.from([0xff, 0xd9]));
      break;
    }

    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      keptSegments.push(Buffer.from([0xff, marker]));
      continue;
    }

    if (offset + 2 > buf.length) {
      throw new ImageValidationError({
        message: `JPEG image "${fileName}" has a truncated marker length.`,
        statusCode: 400,
        errorCode: 'INVALID_IMAGE',
        reasonCode: 'TRUNCATED_JPEG_SEGMENT'
      });
    }

    const segLength = buf.readUInt16BE(offset);
    if (segLength < 2 || offset + segLength > buf.length) {
      throw new ImageValidationError({
        message: `JPEG image "${fileName}" segment length (${segLength}) is invalid or truncated.`,
        statusCode: 400,
        errorCode: 'INVALID_IMAGE',
        reasonCode: 'CORRUPTED_JPEG_SEGMENT'
      });
    }

    const segStart = offset - 2;
    const segEnd = offset + segLength;

    if (JPEG_SOF_MARKERS.has(marker)) {
      if (segLength < 8) {
        throw new ImageValidationError({
          message: `JPEG image "${fileName}" has a malformed Start-Of-Frame segment.`,
          statusCode: 400,
          errorCode: 'INVALID_IMAGE',
          reasonCode: 'INVALID_JPEG_SOF'
        });
      }
      height = buf.readUInt16BE(offset + 3);
      width = buf.readUInt16BE(offset + 5);
      assertDimensionsWithinLimits(width, height, fileName);
      sawSof = true;
    }

    if (marker === 0xda) {
      // SOS (Start of Scan): scan entropy-coded data until next non-stuffed, non-RST marker
      sawSos = true;
      let scanOffset = segEnd;
      let foundNextMarker = false;
      while (scanOffset < buf.length - 1) {
        if (buf[scanOffset] === 0xff) {
          const nextByte = buf[scanOffset + 1];
          if (nextByte === 0x00 || (nextByte >= 0xd0 && nextByte <= 0xd7)) {
            scanOffset += 2;
            continue;
          }
          if (nextByte === 0xff) {
            scanOffset += 1;
            continue;
          }
          foundNextMarker = true;
          break;
        }
        scanOffset += 1;
      }

      if (!foundNextMarker) {
        throw new ImageValidationError({
          message: `JPEG image "${fileName}" scan data is truncated before End-Of-Image.`,
          statusCode: 400,
          errorCode: 'INVALID_IMAGE',
          reasonCode: 'TRUNCATED_JPEG_SCAN'
        });
      }

      keptSegments.push(buf.subarray(segStart, scanOffset));
      offset = scanOffset;
      continue;
    }

    // Strip EXIF/XMP (APP1 = 0xE1) and COM (0xFE) comments to avoid sending camera/GPS metadata
    if (marker === 0xe1 || marker === 0xfe) {
      metadataStripped = true;
    } else {
      keptSegments.push(buf.subarray(segStart, segEnd));
    }

    offset = segEnd;
  }

  if (!sawSof || !sawSos || !sawEoi) {
    throw new ImageValidationError({
      message: `JPEG image "${fileName}" is incomplete or corrupted (missing SOF, SOS, or EOI marker).`,
      statusCode: 400,
      errorCode: 'INVALID_IMAGE',
      reasonCode: 'INCOMPLETE_JPEG'
    });
  }

  const pixelCount = assertDimensionsWithinLimits(width, height, fileName);
  const normalizedBuffer = Buffer.concat(keptSegments);

  return {
    width,
    height,
    pixelCount,
    normalizedBuffer,
    metadataStripped
  };
}

function validateAndNormalizeWebp(
  buf: Buffer,
  fileName: string
): { width: number; height: number; pixelCount: number; normalizedBuffer: Buffer; metadataStripped: boolean } {
  if (
    buf.length < 20 ||
    buf.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    buf.subarray(8, 12).toString('ascii') !== 'WEBP'
  ) {
    throw new ImageValidationError({
      message: `WebP image "${fileName}" has an invalid RIFF/WEBP header.`,
      statusCode: 400,
      errorCode: 'INVALID_IMAGE',
      reasonCode: 'INVALID_WEBP_HEADER'
    });
  }

  const riffPayloadSize = buf.readUInt32LE(4);
  if (riffPayloadSize + 8 !== buf.length) {
    throw new ImageValidationError({
      message: `WebP image "${fileName}" length does not match RIFF container size (truncated or corrupted).`,
      statusCode: 400,
      errorCode: 'INVALID_IMAGE',
      reasonCode: 'TRUNCATED_WEBP'
    });
  }

  let offset = 12;
  let width = 0;
  let height = 0;
  let sawImageBitstream = false;
  let sawDimensions = false;
  let metadataStripped = false;
  const keptChunks: Buffer[] = [];

  while (offset < buf.length) {
    if (offset + 8 > buf.length) {
      throw new ImageValidationError({
        message: `WebP image "${fileName}" has a truncated chunk header.`,
        statusCode: 400,
        errorCode: 'INVALID_IMAGE',
        reasonCode: 'TRUNCATED_WEBP_CHUNK'
      });
    }

    const fourCc = buf.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = buf.readUInt32LE(offset + 4);
    const paddedSize = chunkSize + (chunkSize % 2);
    const dataStart = offset + 8;
    const dataEnd = dataStart + chunkSize;
    const nextOffset = dataStart + paddedSize;

    if (nextOffset > buf.length) {
      throw new ImageValidationError({
        message: `WebP image "${fileName}" chunk "${fourCc}" extends past end of file.`,
        statusCode: 400,
        errorCode: 'INVALID_IMAGE',
        reasonCode: 'TRUNCATED_WEBP_DATA'
      });
    }

    if (fourCc === 'ANIM' || fourCc === 'ANMF') {
      throw new ImageValidationError({
        message: `Animated WebP files are not supported ("${fileName}"). Submit a static JPEG, PNG, or WebP.`,
        statusCode: 415,
        errorCode: 'UNSUPPORTED_MEDIA_TYPE',
        reasonCode: 'ANIMATED_WEBP_REJECTED'
      });
    }

    if (fourCc === 'VP8X') {
      if (chunkSize < 10) {
        throw new ImageValidationError({
          message: `WebP image "${fileName}" has a malformed VP8X header.`,
          statusCode: 400,
          errorCode: 'INVALID_IMAGE',
          reasonCode: 'INVALID_WEBP_VP8X'
        });
      }
      const flags = buf[dataStart];
      if ((flags & 0x02) !== 0) {
        throw new ImageValidationError({
          message: `Animated WebP files are not supported ("${fileName}"). Submit a static JPEG, PNG, or WebP.`,
          statusCode: 415,
          errorCode: 'UNSUPPORTED_MEDIA_TYPE',
          reasonCode: 'ANIMATED_WEBP_REJECTED'
        });
      }
      width = 1 + (buf[dataStart + 4] | (buf[dataStart + 5] << 8) | (buf[dataStart + 6] << 16));
      height = 1 + (buf[dataStart + 7] | (buf[dataStart + 8] << 8) | (buf[dataStart + 9] << 16));
      assertDimensionsWithinLimits(width, height, fileName);
      sawDimensions = true;

      // Clear EXIF (bit 3 = 0x08) and XMP (bit 2 = 0x04) flags in normalized VP8X copy
      const chunkCopy = Buffer.from(buf.subarray(offset, nextOffset));
      if ((flags & 0x0c) !== 0) {
        chunkCopy[8] = flags & ~0x0c;
        metadataStripped = true;
      }
      keptChunks.push(chunkCopy);
      offset = nextOffset;
      continue;
    }

    if (fourCc === 'VP8 ') {
      if (chunkSize < 10) {
        throw new ImageValidationError({
          message: `WebP image "${fileName}" has a truncated VP8 frame header.`,
          statusCode: 400,
          errorCode: 'INVALID_IMAGE',
          reasonCode: 'INVALID_WEBP_VP8'
        });
      }
      // Keyframe start code 0x9D 0x01 0x2A
      if (buf[dataStart + 3] !== 0x9d || buf[dataStart + 4] !== 0x01 || buf[dataStart + 5] !== 0x2a) {
        throw new ImageValidationError({
          message: `WebP image "${fileName}" failed VP8 keyframe signature validation (corrupted bitstream).`,
          statusCode: 400,
          errorCode: 'INVALID_IMAGE',
          reasonCode: 'CORRUPTED_WEBP_VP8'
        });
      }
      width = buf.readUInt16LE(dataStart + 6) & 0x3fff;
      height = buf.readUInt16LE(dataStart + 8) & 0x3fff;
      assertDimensionsWithinLimits(width, height, fileName);
      sawDimensions = true;
      sawImageBitstream = true;
    } else if (fourCc === 'VP8L') {
      if (chunkSize < 5 || buf[dataStart] !== 0x2f) {
        throw new ImageValidationError({
          message: `WebP image "${fileName}" failed VP8L lossless signature validation (corrupted bitstream).`,
          statusCode: 400,
          errorCode: 'INVALID_IMAGE',
          reasonCode: 'CORRUPTED_WEBP_VP8L'
        });
      }
      const bits = buf.readUInt32LE(dataStart + 1);
      width = (bits & 0x3fff) + 1;
      height = ((bits >> 14) & 0x3fff) + 1;
      assertDimensionsWithinLimits(width, height, fileName);
      sawDimensions = true;
      sawImageBitstream = true;
    } else if (fourCc === 'EXIF' || fourCc === 'XMP ') {
      metadataStripped = true;
      offset = nextOffset;
      continue;
    }

    keptChunks.push(buf.subarray(offset, nextOffset));
    offset = nextOffset;
  }

  if (!sawDimensions || !sawImageBitstream) {
    throw new ImageValidationError({
      message: `WebP image "${fileName}" is missing a valid VP8 or VP8L image bitstream.`,
      statusCode: 400,
      errorCode: 'INVALID_IMAGE',
      reasonCode: 'INCOMPLETE_WEBP'
    });
  }

  const pixelCount = assertDimensionsWithinLimits(width, height, fileName);
  const body = Buffer.concat(keptChunks);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(4 + body.length, 4);
  header.write('WEBP', 8, 'ascii');

  return {
    width,
    height,
    pixelCount,
    normalizedBuffer: Buffer.concat([header, body]),
    metadataStripped
  };
}

/**
 * Detects real image format solely from file binary signature (ignoring client-supplied MIME or extension),
 * enforces all size/dimension/pixel/corruption/bomb limits, and strips EXIF/text metadata.
 */
export function validateAndNormalizeImageBuffer(params: {
  buffer: Buffer;
  fileName: string;
  suppliedMimeType?: string;
  imageIndex: number;
}): ValidatedNormalizedImage {
  const { buffer, fileName, imageIndex } = params;

  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new ImageValidationError({
      message: `Uploaded image "${fileName}" is empty (0 bytes).`,
      statusCode: 400,
      errorCode: 'VALIDATION_ERROR',
      reasonCode: 'EMPTY_UPLOAD'
    });
  }

  if (buffer.length > VISION_IMAGE_LIMITS.maxFileBytes) {
    throw new ImageValidationError({
      message: `Uploaded image "${fileName}" (${buffer.length} bytes) exceeds maximum compressed limit of ${VISION_IMAGE_LIMITS.maxFileBytes} bytes (8 MiB).`,
      statusCode: 413,
      errorCode: 'PAYLOAD_TOO_LARGE',
      reasonCode: 'OVERSIZED_FILE'
    });
  }

  rejectDisallowedSignatures(buffer, fileName);

  let detectedFormat: SupportedVisionMimeType | null = null;
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    detectedFormat = 'image/png';
  } else if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    detectedFormat = 'image/jpeg';
  } else if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    detectedFormat = 'image/webp';
  }

  if (!detectedFormat) {
    throw new ImageValidationError({
      message: `File "${fileName}" does not match a valid JPEG, PNG, or WebP file signature.`,
      statusCode: 415,
      errorCode: 'UNSUPPORTED_MEDIA_TYPE',
      reasonCode: 'INVALID_FILE_SIGNATURE'
    });
  }

  const normalized =
    detectedFormat === 'image/png'
      ? validateAndNormalizePng(buffer, fileName)
      : detectedFormat === 'image/jpeg'
        ? validateAndNormalizeJpeg(buffer, fileName)
        : validateAndNormalizeWebp(buffer, fileName);

  const sha256 = crypto.createHash('sha256').update(normalized.normalizedBuffer).digest('hex');

  return {
    imageId: `img_${imageIndex + 1}_${sha256.slice(0, 10)}`,
    fileName,
    detectedFormat,
    width: normalized.width,
    height: normalized.height,
    pixelCount: normalized.pixelCount,
    originalSizeBytes: buffer.length,
    normalizedSizeBytes: normalized.normalizedBuffer.length,
    sha256,
    normalizedBuffer: normalized.normalizedBuffer,
    metadataStripped: normalized.metadataStripped
  };
}

export interface ScopedVisionWorkspace {
  readonly tempDir: string;
  stageNormalizedImage(image: ValidatedNormalizedImage): string;
}

const TEMP_BASE_DIR = path.resolve(os.tmpdir(), 'patroner-vision-work');

/**
 * Executes an async vision processing task inside a confined, per-request temporary directory
 * with guaranteed recursive cleanup on both success, validation failure, provider failure, and abort.
 */
export async function withScopedVisionTempWorkspace<T>(
  requestId: string,
  task: (workspace: ScopedVisionWorkspace) => Promise<T>,
  baseDirOverride?: string
): Promise<T> {
  const baseDir = path.resolve(baseDirOverride ?? TEMP_BASE_DIR);
  fs.mkdirSync(baseDir, { recursive: true, mode: 0o700 });

  const safeFolderName = `${requestId.replace(/[^a-zA-Z0-9_-]/g, '') || 'req'}_${crypto.randomBytes(6).toString('hex')}`;
  const tempDir = path.resolve(baseDir, safeFolderName);
  if (!tempDir.startsWith(baseDir + path.sep)) {
    throw new Error('Temporary workspace path escaped confined base directory.');
  }

  fs.mkdirSync(tempDir, { recursive: true, mode: 0o700 });
  const trackedBuffers: Buffer[] = [];

  const workspace: ScopedVisionWorkspace = {
    tempDir,
    stageNormalizedImage(image: ValidatedNormalizedImage): string {
      const ext =
        image.detectedFormat === 'image/png'
          ? 'png'
          : image.detectedFormat === 'image/jpeg'
            ? 'jpg'
            : 'webp';
      const safeFile = `${image.imageId.replace(/[^a-zA-Z0-9_-]/g, '')}.${ext}`;
      const targetPath = path.resolve(tempDir, safeFile);
      if (!targetPath.startsWith(tempDir + path.sep)) {
        throw new Error('Staged image path escaped confined request directory.');
      }
      fs.writeFileSync(targetPath, image.normalizedBuffer, { mode: 0o600 });
      trackedBuffers.push(image.normalizedBuffer);
      return targetPath;
    }
  };

  try {
    return await task(workspace);
  } finally {
    for (const buf of trackedBuffers) {
      buf.fill(0);
    }
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup; directory removal never throws over original outcome
    }
  }
}
