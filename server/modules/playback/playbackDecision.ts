import type { ClientCapabilityProfile, MediaStreamRecord, PlaybackMode } from '../../types.ts';

export const DEFAULT_BROWSER_CAPABILITY: ClientCapabilityProfile = {
  supportedContainers: ['mp4', 'mov', 'webm', 'm4v'],
  supportedVideoCodecs: ['h264', 'avc', 'vp8', 'vp9'],
  maxVideoBitDepth: 8,
  maxWidth: 1920,
  maxHeight: 1080,
  supportedAudioCodecs: ['aac', 'mp3', 'opus', 'vorbis'],
  maxAudioChannels: 2,
  supportedTextSubtitles: ['srt', 'subrip', 'vtt', 'webvtt', 'tx3g'],
  supportsBitmapSubtitles: false,
  supportsHls: true,
};

export const DEFAULT_ANDROID_TV_CAPABILITY: ClientCapabilityProfile = {
  supportedContainers: ['mp4', 'mkv', 'matroska', 'mov', 'webm', 'ts'],
  supportedVideoCodecs: ['h264', 'avc', 'hevc', 'h265', 'vp9'],
  maxVideoBitDepth: 10,
  maxWidth: 3840,
  maxHeight: 2160,
  // No AC3/E-AC3: the TV player has no decoder of its own for them (no sound or stuttering), so the
  // server converts them to AAC. Keep in step with the Android app's registerClient.
  supportedAudioCodecs: ['aac', 'mp3', 'flac', 'opus'],
  maxAudioChannels: 6,
  supportedTextSubtitles: ['srt', 'subrip', 'ass', 'ssa', 'tx3g', 'webvtt'],
  supportsBitmapSubtitles: true,
  supportsHls: true,
};

export interface PlaybackPlan {
  selectedMode: Exclude<PlaybackMode, 'AUTO'>;
  transcodeVideo: boolean;
  transcodeAudio: boolean;
  remuxContainer: boolean;
  reason: string;
}

/** Above this overall bitrate a file tends to stutter over home Wi-Fi even when it plays directly. */
export const HEAVY_BITRATE_BPS = 40_000_000;

/**
 * Why an original file will likely play poorly on the TV, or null when it should play fine: the TV would
 * have to transcode it on the fly (video it cannot decode, or any audio track it cannot play, such as
 * AC3, E-AC3 or DTS: the one picked by language preference may be any of them), it has 10-bit video
 * (allowed, but in practice it stutters on the TV), or it is so heavy that the network may not keep up.
 * An optimized copy (8-bit H.264, AAC stereo, MP4) fixes all of them.
 */
export type OptimizationReason = 'TRANSCODE_VIDEO' | 'TRANSCODE_AUDIO' | 'VIDEO_10BIT' | 'HEAVY_BITRATE';

export function optimizationReasons(
  container: string | null,
  streams: MediaStreamRecord[],
  fileSizeBytes: number,
  durationSeconds: number | null,
): OptimizationReason[] {
  const reasons: OptimizationReason[] = [];
  const plan = decidePlaybackPlan('AUTO', container, streams, null, DEFAULT_ANDROID_TV_CAPABILITY);
  const video = streams.find((s) => s.stream_type === 'VIDEO');
  if (plan.transcodeVideo) reasons.push('TRANSCODE_VIDEO');
  else if (video && video.bit_depth !== null && video.bit_depth > 8) reasons.push('VIDEO_10BIT');
  const tv = DEFAULT_ANDROID_TV_CAPABILITY;
  const playableAudio = new Set(tv.supportedAudioCodecs.map((c) => c.toLowerCase()));
  const audioTrackUnplayable = streams.some(
    (s) =>
      s.stream_type === 'AUDIO' &&
      (!playableAudio.has(s.codec.toLowerCase()) || (s.channels !== null && s.channels > tv.maxAudioChannels)),
  );
  if (plan.transcodeAudio || audioTrackUnplayable) reasons.push('TRANSCODE_AUDIO');
  if (durationSeconds && durationSeconds > 0 && (fileSizeBytes * 8) / durationSeconds > HEAVY_BITRATE_BPS) {
    reasons.push('HEAVY_BITRATE');
  }
  return reasons;
}

function containerMatches(rawContainer: string | null, supported: string[]): boolean {
  if (!rawContainer) return false;
  const parts = rawContainer.toLowerCase().split(',').map((s) => s.trim());
  const supportedSet = new Set(supported.map((s) => s.toLowerCase()));
  return parts.some((p) => supportedSet.has(p) || (p === 'matroska' && supportedSet.has('mkv')));
}

export function decidePlaybackPlan(
  requestedMode: PlaybackMode,
  container: string | null,
  streams: MediaStreamRecord[],
  selectedAudioStreamIndex: number | null,
  profile: ClientCapabilityProfile,
): PlaybackPlan {
  const videoStream = streams.find((s) => s.stream_type === 'VIDEO') || null;
  const audioStream =
    streams.find(
      (s) =>
        s.stream_type === 'AUDIO' &&
        (selectedAudioStreamIndex === null || s.stream_index === selectedAudioStreamIndex),
    ) ||
    streams.find((s) => s.stream_type === 'AUDIO') ||
    null;

  if (requestedMode === 'DIRECT_PLAY') {
    return {
      selectedMode: 'DIRECT_PLAY',
      transcodeVideo: false,
      transcodeAudio: false,
      remuxContainer: false,
      reason: 'USER_REQUESTED_DIRECT_PLAY',
    };
  }

  const videoCodecOk = videoStream
    ? profile.supportedVideoCodecs.map((c) => c.toLowerCase()).includes(videoStream.codec.toLowerCase()) &&
      (videoStream.bit_depth === null || videoStream.bit_depth <= profile.maxVideoBitDepth)
    : true;

  const audioCodecOk = audioStream
    ? profile.supportedAudioCodecs.map((c) => c.toLowerCase()).includes(audioStream.codec.toLowerCase()) &&
      (audioStream.channels === null || audioStream.channels <= profile.maxAudioChannels)
    : true;

  const containerOk = containerMatches(container, profile.supportedContainers);

  if (requestedMode === 'DIRECT_STREAM') {
    if (videoCodecOk && audioCodecOk) {
      return {
        selectedMode: 'DIRECT_STREAM',
        transcodeVideo: false,
        transcodeAudio: false,
        remuxContainer: true,
        reason: 'USER_REQUESTED_DIRECT_STREAM_REMUX',
      };
    }
    return {
      selectedMode: 'TRANSCODE',
      transcodeVideo: !videoCodecOk,
      transcodeAudio: !audioCodecOk,
      remuxContainer: true,
      reason: 'DIRECT_STREAM_INCOMPATIBLE_FALLBACK_TRANSCODE',
    };
  }

  if (requestedMode === 'TRANSCODE') {
    // Preserve compatible video stream when only audio requires conversion (PLAY-010) unless forced
    return {
      selectedMode: 'TRANSCODE',
      transcodeVideo: !videoCodecOk ? true : true, // Explicit on-the-fly transcode ensures clean H.264/AAC HLS segments
      transcodeAudio: true,
      remuxContainer: true,
      reason: 'USER_REQUESTED_TRANSCODE',
    };
  }

  // AUTO policy: Direct Play -> Direct Stream (remux) -> Audio-only transcode -> Video/Full transcode
  if (containerOk && videoCodecOk && audioCodecOk) {
    return {
      selectedMode: 'DIRECT_PLAY',
      transcodeVideo: false,
      transcodeAudio: false,
      remuxContainer: false,
      reason: 'AUTO_DIRECT_PLAY_COMPATIBLE',
    };
  }

  if (!containerOk && videoCodecOk && audioCodecOk) {
    return {
      selectedMode: 'DIRECT_STREAM',
      transcodeVideo: false,
      transcodeAudio: false,
      remuxContainer: true,
      reason: 'AUTO_REMUX_CONTAINER_ONLY',
    };
  }

  if (videoCodecOk && !audioCodecOk) {
    return {
      selectedMode: 'TRANSCODE',
      transcodeVideo: false,
      transcodeAudio: true,
      remuxContainer: true,
      reason: 'AUTO_AUDIO_ONLY_TRANSCODE',
    };
  }

  return {
    selectedMode: 'TRANSCODE',
    transcodeVideo: !videoCodecOk,
    transcodeAudio: !audioCodecOk,
    remuxContainer: true,
    reason: 'AUTO_FULL_TRANSCODE_REQUIRED',
  };
}
