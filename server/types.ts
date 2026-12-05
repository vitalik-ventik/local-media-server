export type ContentHint = 'AUTO' | 'MOVIES' | 'SERIES' | 'ANIMATION';
export type MediaType = 'MOVIE' | 'SERIES';
export type FileKind = 'ORIGINAL' | 'OPTIMIZED';
export type Availability = 'AVAILABLE' | 'MISSING' | 'UNAVAILABLE' | 'ANALYSIS_FAILED';
export type MatchStatus = 'MATCHED' | 'UNCERTAIN' | 'MANUAL' | 'UNMATCHED';
export type StreamType = 'VIDEO' | 'AUDIO' | 'SUBTITLE' | 'DATA' | 'UNKNOWN';
export type PlaybackMode = 'AUTO' | 'DIRECT_PLAY' | 'DIRECT_STREAM' | 'TRANSCODE';
export type SessionState = 'PREPARING' | 'READY' | 'PLAYING' | 'PAUSED' | 'ERROR' | 'ENDED';
export type PreferenceScope = 'GLOBAL' | 'SERIES' | 'MOVIE' | 'EPISODE';
export type JobType = 'SCAN' | 'FFPROBE' | 'METADATA' | 'OPTIMIZE';
export type JobStatus = 'QUEUED' | 'RUNNING' | 'CANCELLING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
export type OptimizationMode = 'OFF' | 'MANUAL' | 'AUTO_IF_NEEDED';

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'FORBIDDEN'
  | 'PATH_NOT_FOUND'
  | 'PATH_INACCESSIBLE'
  | 'UNSUPPORTED_API_VERSION'
  | 'TRANSCODE_LIMIT_REACHED'
  | 'FFMPEG_NOT_AVAILABLE'
  | 'FFMPEG_FAILED'
  | 'PLAYBACK_NOT_AVAILABLE'
  | 'INVALID_RANGE'
  | 'JOB_CONFLICT'
  | 'METADATA_PROVIDER_ERROR'
  | 'INTERNAL_ERROR';

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;
  public readonly details: Record<string, unknown>;

  constructor(
    code: ErrorCode,
    message: string,
    statusCode = 400,
    details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export interface ServerConfig {
  serverName: string;
  host: string;
  port: number;
  dataDir: string;
  /** Where optimized copies are written; empty means `<dataDir>/optimized`. */
  optimizedDir: string;
  ffmpegPath: string;
  ffprobePath: string;
  tmdbApiKey: string;
  maxScanWorkers: number;
  maxFfprobeWorkers: number;
  maxLiveTranscodes: number;
  maxOptimizationJobs: number;
  transcodeTempTtlMinutes: number;
  completionThreshold: number;
  optimizationMode: OptimizationMode;
  optimizationProfile: {
    videoCodec: 'h264';
    crf: number;
    preset: string;
    maxWidth: number;
    audioCodec: 'aac';
    audioBitrateKbps: number;
  };
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  adminPin: string;
  bindWarningAcknowledged: boolean;
  uiLanguage: 'en' | 'ru' | 'uk';
}

export interface ClientCapabilityProfile {
  supportedContainers: string[];
  supportedVideoCodecs: string[];
  maxVideoBitDepth: number;
  maxWidth: number;
  maxHeight: number;
  supportedAudioCodecs: string[];
  maxAudioChannels: number;
  supportedTextSubtitles: string[];
  supportsBitmapSubtitles: boolean;
  supportsHls: boolean;
}

export interface MediaStreamRecord {
  id: string;
  media_file_id: string;
  stream_index: number;
  stream_type: StreamType;
  codec: string;
  profile: string | null;
  language: string | null;
  title: string | null;
  channels: number | null;
  sample_rate: number | null;
  bit_rate: number | null;
  width: number | null;
  height: number | null;
  frame_rate: string | null;
  pixel_format: string | null;
  bit_depth: number | null;
  color_transfer: string | null;
  is_hdr: number;
  disposition_json: string;
  is_text_subtitle: number;
  is_bitmap_subtitle: number;
  is_sdh: number;
  is_commentary: number;
  is_default: number;
  is_forced: number;
}

export interface SubtitleSidecarRecord {
  id: string;
  media_file_id: string;
  file_path: string;
  file_name: string;
  language: string | null;
  format: string;
  is_sdh: number;
  is_forced: number;
  availability: Availability;
}
