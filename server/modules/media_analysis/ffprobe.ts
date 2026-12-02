import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { StreamType } from '../../types.ts';
import { normalizeLanguageCode } from '../scanner/filenameParser.ts';

const execFileAsync = promisify(execFile);

const TEXT_SUBTITLE_CODECS = new Set([
  'subrip',
  'srt',
  'ass',
  'ssa',
  'mov_text',
  'tx3g',
  'webvtt',
  'text',
  'utf8',
]);

const BITMAP_SUBTITLE_CODECS = new Set([
  'hdmv_pgs_subtitle',
  'pgssub',
  'dvd_subtitle',
  'vobsub',
  'dvb_subtitle',
  'xsub',
]);

export interface ProbedStream {
  streamIndex: number;
  streamType: StreamType;
  codec: string;
  profile: string | null;
  language: string | null;
  title: string | null;
  channels: number | null;
  sampleRate: number | null;
  bitRate: number | null;
  width: number | null;
  height: number | null;
  frameRate: string | null;
  pixelFormat: string | null;
  bitDepth: number | null;
  colorTransfer: string | null;
  isHdr: boolean;
  disposition: Record<string, number>;
  isTextSubtitle: boolean;
  isBitmapSubtitle: boolean;
  isSdh: boolean;
  isCommentary: boolean;
  isDefault: boolean;
  isForced: boolean;
  isPseudoNoSubtitle: boolean;
}

export interface ProbedMedia {
  container: string | null;
  durationSeconds: number | null;
  bitRate: number | null;
  streams: ProbedStream[];
  rawFormat: Record<string, unknown>;
}

function inferBitDepth(pixFmt: string | null | undefined, bitsPerRawSample?: string): number | null {
  if (bitsPerRawSample && /^\d+$/.test(bitsPerRawSample)) {
    return Number(bitsPerRawSample);
  }
  if (!pixFmt) return null;
  if (/10le|10be|p010|10bit/i.test(pixFmt)) return 10;
  if (/12le|12be|12bit/i.test(pixFmt)) return 12;
  return 8;
}

export function isPseudoNoSubtitleTitle(title: string | null | undefined): boolean {
  if (!title) return false;
  const t = title.trim().toLowerCase();
  return (
    t === 'no subtitles' ||
    t === 'no subtitle' ||
    t === 'none' ||
    t === 'disabled' ||
    t === 'off' ||
    t === 'без субтитров' ||
    t === 'без субтитрів'
  );
}

export function parseFfprobeJson(raw: any): ProbedMedia {
  const format = raw?.format || {};
  const rawStreams: any[] = Array.isArray(raw?.streams) ? raw.streams : [];

  const streams: ProbedStream[] = rawStreams.map((s) => {
    const codecType = String(s.codec_type || '').toLowerCase();
    let streamType: StreamType = 'UNKNOWN';
    if (codecType === 'video') streamType = 'VIDEO';
    else if (codecType === 'audio') streamType = 'AUDIO';
    else if (codecType === 'subtitle') streamType = 'SUBTITLE';
    else if (codecType === 'data') streamType = 'DATA';

    const codec = String(s.codec_name || 'unknown').toLowerCase();
    const tags = s.tags || {};
    const disposition: Record<string, number> = s.disposition || {};
    const title = tags.title ? String(tags.title) : null;
    const rawLang = tags.language ? String(tags.language) : null;
    const isPseudoNoSub = streamType === 'SUBTITLE' && isPseudoNoSubtitleTitle(title);

    // Language is stripped if pseudo "No subtitles" track
    const language = isPseudoNoSub ? null : normalizeLanguageCode(rawLang);

    const pixelFormat = s.pix_fmt ? String(s.pix_fmt) : null;
    const bitDepth =
      streamType === 'VIDEO'
        ? inferBitDepth(pixelFormat, s.bits_per_raw_sample ? String(s.bits_per_raw_sample) : undefined)
        : null;
    const colorTransfer = s.color_transfer ? String(s.color_transfer) : null;
    const colorPrimaries = s.color_primaries ? String(s.color_primaries) : null;
    const isHdr =
      streamType === 'VIDEO' &&
      (colorTransfer === 'smpte2084' ||
        colorTransfer === 'arib-std-b67' ||
        colorPrimaries === 'bt2020' ||
        (bitDepth !== null && bitDepth >= 10 && colorPrimaries === 'bt2020'));

    const titleLower = (title || '').toLowerCase();
    const isSdh =
      Boolean(disposition.hearing_impaired) ||
      /\b(sdh|hi|cc|hearing impaired)\b/i.test(titleLower);
    const isCommentary =
      Boolean(disposition.comment) ||
      /\b(commentary|director|cast)\b/i.test(titleLower);
    const isDefault = Boolean(disposition.default);
    const isForced = Boolean(disposition.forced) || /\bforced\b/i.test(titleLower);

    const isTextSubtitle = streamType === 'SUBTITLE' && TEXT_SUBTITLE_CODECS.has(codec);
    const isBitmapSubtitle = streamType === 'SUBTITLE' && BITMAP_SUBTITLE_CODECS.has(codec);

    return {
      streamIndex: Number(s.index ?? 0),
      streamType,
      codec,
      profile: s.profile ? String(s.profile) : null,
      language,
      title,
      channels: typeof s.channels === 'number' ? s.channels : null,
      sampleRate: s.sample_rate ? Number(s.sample_rate) : null,
      bitRate: s.bit_rate ? Number(s.bit_rate) : null,
      width: typeof s.width === 'number' ? s.width : null,
      height: typeof s.height === 'number' ? s.height : null,
      frameRate: s.avg_frame_rate || s.r_frame_rate || null,
      pixelFormat,
      bitDepth,
      colorTransfer,
      isHdr,
      disposition,
      isTextSubtitle,
      isBitmapSubtitle,
      isSdh,
      isCommentary,
      isDefault,
      isForced,
      isPseudoNoSubtitle: isPseudoNoSub,
    };
  });

  return {
    container: format.format_name ? String(format.format_name) : null,
    durationSeconds: format.duration ? Number(format.duration) : null,
    bitRate: format.bit_rate ? Number(format.bit_rate) : null,
    streams,
    rawFormat: format,
  };
}

export async function runFfprobe(
  ffprobePath: string,
  filePath: string,
  timeoutMs = 20000,
): Promise<ProbedMedia> {
  const args = [
    '-v',
    'quiet',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    filePath,
  ];

  const { stdout } = await execFileAsync(ffprobePath, args, {
    timeout: timeoutMs,
    maxBuffer: 10 * 1024 * 1024,
  });

  const parsed = JSON.parse(stdout);
  return parseFfprobeJson(parsed);
}
