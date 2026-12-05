export type PlaybackMode = 'AUTO' | 'DIRECT_PLAY' | 'DIRECT_STREAM' | 'TRANSCODE';

export interface LibraryRootDto {
  id: string;
  library_id: string;
  path: string;
  content_hint: 'AUTO' | 'MOVIES' | 'SERIES' | 'ANIMATION';
  max_depth: number;
  excludePatterns: string[];
  is_enabled: boolean;
  last_scan_at: string | null;
  existsOnDisk: boolean;
}

export interface LibraryDto {
  id: string;
  name: string;
  description: string;
  is_enabled: boolean;
  roots: LibraryRootDto[];
}

export interface MediaStreamDto {
  id: string;
  stream_index: number;
  stream_type: 'VIDEO' | 'AUDIO' | 'SUBTITLE' | 'DATA' | 'UNKNOWN';
  codec: string;
  profile: string | null;
  language: string | null;
  title: string | null;
  channels: number | null;
  sample_rate: number | null;
  width: number | null;
  height: number | null;
  frame_rate: string | null;
  pixel_format: string | null;
  bit_depth: number | null;
  is_hdr: number;
  is_text_subtitle: number;
  is_bitmap_subtitle: number;
  is_sdh: number;
  is_commentary: number;
  is_default: number;
  is_forced: number;
}

export interface SubtitleSidecarDto {
  id: string;
  file_name: string;
  language: string | null;
  format: string;
  is_sdh: number;
  is_forced: number;
  availability: string;
}

export interface MediaFileDto {
  id: string;
  media_item_id: string | null;
  episode_id: string | null;
  file_path: string;
  file_name: string;
  file_size: number;
  duration_seconds: number | null;
  container: string | null;
  file_kind: 'ORIGINAL' | 'OPTIMIZED';
  availability: 'AVAILABLE' | 'MISSING' | 'UNAVAILABLE' | 'ANALYSIS_FAILED';
  derived_from_media_file_id: string | null;
  analysis_error: string | null;
  media_title?: string;
  media_type?: 'MOVIE' | 'SERIES';
  /** Filled by /admin/media-items/:id/files */
  season_number?: number | null;
  episode_number?: number | null;
  episode_title?: string | null;
  has_optimized_copy?: boolean;
  streams: MediaStreamDto[];
  sidecars: SubtitleSidecarDto[];
}

/** A catalog item none of whose original files is left on disk (GET /admin/cleanup/missing-items). */
export interface MissingItemDto {
  id: string;
  type: 'MOVIE' | 'SERIES';
  title: string;
  year: number | null;
  missingFileCount: number;
  optimizedCopyCount: number;
  optimizedCopyBytes: number;
}

export interface MediaItemDto {
  id: string;
  type: 'MOVIE' | 'SERIES';
  title: string;
  original_title: string | null;
  overview: string;
  year: number | null;
  runtime_seconds: number | null;
  posterUrl: string | null;
  backdropUrl: string | null;
  is_animation: boolean;
  genres: string[];
  tmdb_id: number | null;
  match_status: string;
  manual_lock: boolean;
  fileCount: number;
  availableFileCount: number;
  optimizedFileCount: number;
}

export interface CastMemberDto {
  id: string;
  name: string;
  character?: string | null;
  profileUrl: string | null;
}

export interface SeasonDto {
  id: string;
  series_id: string;
  season_number: number;
  name: string;
}

export interface EpisodeDto {
  id: string;
  series_id: string;
  season_id: string;
  episode_number: number;
  season_number?: number;
  title: string;
  overview: string;
  runtime_seconds: number | null;
  files: MediaFileDto[];
  progress: {
    position_ms: number;
    duration_ms: number;
    is_completed: number;
  } | null;
}

export interface BackgroundJobDto {
  id: string;
  job_type: 'SCAN' | 'FFPROBE' | 'METADATA' | 'OPTIMIZE';
  status: 'QUEUED' | 'RUNNING' | 'CANCELLING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  progress: number;
  message: string;
  parameters: Record<string, unknown>;
  result: Record<string, unknown>;
  error_code: string | null;
  error_details: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface PlaybackSessionDto {
  sessionId: string;
  clientId: string;
  mediaFileId: string;
  selectedMode: Exclude<PlaybackMode, 'AUTO'>;
  state: string;
  positionMs: number;
  playbackUrl: string;
  protocol: 'HLS' | 'HTTP_DIRECT';
  selectedAudioStreamIndex: number | null;
  selectedSubtitleRef: string | null;
  fallbackReason: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  trackSelectionReason: string | null;
}

export interface ClientDeviceDto {
  id: string;
  installation_id: string;
  friendly_name: string;
  client_type: string;
  app_version: string;
  capabilityProfile: Record<string, unknown>;
  last_seen_at: string;
}

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const adminPin = localStorage.getItem('lms_admin_pin') || '';
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (adminPin) {
    headers['X-Admin-Pin'] = adminPin;
  }
  const res = await fetch(url, { ...init, headers });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    const errMsg = data?.error?.message || `HTTP ${res.status}`;
    const errCode = data?.error?.code || 'HTTP_ERROR';
    const error = new Error(errMsg) as Error & { code?: string };
    error.code = errCode;
    throw error;
  }
  return data as T;
}
