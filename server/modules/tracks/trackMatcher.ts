import type { MediaStreamRecord, PreferenceScope, SubtitleSidecarRecord } from '../../types.ts';
import { normalizeLanguageCode } from '../scanner/filenameParser.ts';
import { isPseudoNoSubtitleTitle } from '../media_analysis/ffprobe.ts';

export interface TrackPreferenceInput {
  scopeType: PreferenceScope;
  scopeId: string;
  streamType: 'AUDIO' | 'SUBTITLE';
  preferredLanguages: string[];
  preferSdh: boolean;
  preferForced: boolean;
  preferredChannels: number | null;
  preferredTitlePattern: string | null;
  /** Position among same-type streams (0-based); used only when preferredLanguages is empty. */
  preferredTrackOrdinal?: number | null;
}

/** Tests a stored title pattern without letting an invalid regex break track selection. */
function titleMatches(pattern: string | null, title: string | null | undefined): boolean {
  if (!pattern || !title) return false;
  try {
    return new RegExp(pattern, 'i').test(title);
  } catch {
    return false;
  }
}

/**
 * For a track without a language tag the preference stores no language, only its title and position.
 * Picks by title first, then by position, so a series with the same track layout keeps the choice.
 */
function pickUnlabeledByTitleOrOrdinal<T extends { title: string | null }>(
  ordered: T[],
  pref: TrackPreferenceInput,
): { item: T; by: 'TITLE' | 'ORDINAL' } | null {
  if (pref.preferredTitlePattern) {
    const byTitle = ordered.find((s) => titleMatches(pref.preferredTitlePattern, s.title));
    if (byTitle) return { item: byTitle, by: 'TITLE' };
  }
  const ordinal = pref.preferredTrackOrdinal;
  if (ordinal !== null && ordinal !== undefined && ordinal >= 0 && ordinal < ordered.length) {
    return { item: ordered[ordinal], by: 'ORDINAL' };
  }
  return null;
}

export interface TrackSelectionResult {
  audioStream: MediaStreamRecord | null;
  subtitleSelection:
    | { kind: 'EMBEDDED'; stream: MediaStreamRecord }
    | { kind: 'SIDECAR'; sidecar: SubtitleSidecarRecord }
    | null;
  reason: string;
}

const SCOPE_PRECEDENCE: Record<PreferenceScope, number> = {
  EPISODE: 4,
  MOVIE: 3,
  SERIES: 3,
  GLOBAL: 1,
};

function selectEffectivePreference(
  preferences: TrackPreferenceInput[],
  streamType: 'AUDIO' | 'SUBTITLE',
  ids: { episodeId?: string | null; seriesId?: string | null; movieId?: string | null },
): TrackPreferenceInput | null {
  const candidates = preferences.filter((p) => {
    if (p.streamType !== streamType) return false;
    if (p.scopeType === 'GLOBAL') return true;
    if (p.scopeType === 'EPISODE' && ids.episodeId && p.scopeId === ids.episodeId) return true;
    if (p.scopeType === 'SERIES' && ids.seriesId && p.scopeId === ids.seriesId) return true;
    if (p.scopeType === 'MOVIE' && ids.movieId && p.scopeId === ids.movieId) return true;
    return false;
  });

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => SCOPE_PRECEDENCE[b.scopeType] - SCOPE_PRECEDENCE[a.scopeType]);
  return candidates[0];
}

export function matchAudioTrack(
  streams: MediaStreamRecord[],
  pref: TrackPreferenceInput | null,
): { stream: MediaStreamRecord | null; reason: string } {
  const audioStreams = streams.filter((s) => s.stream_type === 'AUDIO');
  if (audioStreams.length === 0) {
    return { stream: null, reason: 'NO_AUDIO_STREAMS' };
  }

  if (audioStreams.length === 1) {
    return { stream: audioStreams[0], reason: 'ONLY_AUDIO_TRACK' };
  }

  if (pref && pref.preferredLanguages.length > 0) {
    for (const langRaw of pref.preferredLanguages) {
      const targetLang = normalizeLanguageCode(langRaw);
      const matchingLang = audioStreams.filter(
        (s) => normalizeLanguageCode(s.language) === targetLang,
      );
      if (matchingLang.length > 0) {
        // Score matching candidates by commentary avoidance, title pattern, channels, default
        const scored = [...matchingLang].sort((a, b) => {
          let scoreA = 0;
          let scoreB = 0;
          if (!a.is_commentary) scoreA += 20;
          if (!b.is_commentary) scoreB += 20;
          if (titleMatches(pref.preferredTitlePattern, a.title)) scoreA += 15;
          if (titleMatches(pref.preferredTitlePattern, b.title)) scoreB += 15;
          if (pref.preferredChannels) {
            if (a.channels === pref.preferredChannels) scoreA += 10;
            if (b.channels === pref.preferredChannels) scoreB += 10;
          }
          if (a.is_default) scoreA += 5;
          if (b.is_default) scoreB += 5;
          return scoreB - scoreA;
        });
        return { stream: scored[0], reason: `MATCHED_PREFERENCE_${pref.scopeType}_${targetLang}` };
      }
    }
  }

  // Preference saved for a track without a language tag: match by title, then by position
  if (pref && pref.preferredLanguages.length === 0) {
    const ordered = [...audioStreams].sort((a, b) => a.stream_index - b.stream_index);
    const picked = pickUnlabeledByTitleOrOrdinal(ordered, pref);
    if (picked) {
      return { stream: picked.item, reason: `MATCHED_PREFERENCE_${pref.scopeType}_${picked.by}` };
    }
  }

  // Fallback to declared default non-commentary track, else first stream
  const defaultTrack = audioStreams.find((s) => s.is_default === 1 && s.is_commentary === 0);
  if (defaultTrack) {
    return { stream: defaultTrack, reason: 'FILE_DEFAULT_AUDIO' };
  }

  return { stream: audioStreams[0], reason: 'FIRST_AVAILABLE_AUDIO' };
}

interface SubCandidate {
  kind: 'EMBEDDED' | 'SIDECAR';
  language: string | null;
  title: string | null;
  isSdh: boolean;
  isForced: boolean;
  isDefault: boolean;
  isText: boolean;
  isBitmap: boolean;
  stream?: MediaStreamRecord;
  sidecar?: SubtitleSidecarRecord;
}

export function matchSubtitleTrack(
  streams: MediaStreamRecord[],
  sidecars: SubtitleSidecarRecord[],
  pref: TrackPreferenceInput | null,
): {
  selection:
    | { kind: 'EMBEDDED'; stream: MediaStreamRecord }
    | { kind: 'SIDECAR'; sidecar: SubtitleSidecarRecord }
    | null;
  reason: string;
} {
  const candidates: SubCandidate[] = [];

  for (const sc of sidecars) {
    if (sc.availability !== 'AVAILABLE') continue;
    candidates.push({
      kind: 'SIDECAR',
      language: normalizeLanguageCode(sc.language),
      title: sc.file_name,
      isSdh: sc.is_sdh === 1,
      isForced: sc.is_forced === 1,
      isDefault: false,
      isText: true,
      isBitmap: false,
      sidecar: sc,
    });
  }

  for (const s of streams) {
    if (s.stream_type !== 'SUBTITLE') continue;
    // TRACK-010: Never treat "No subtitles" pseudo-track as a real subtitle language track
    if (isPseudoNoSubtitleTitle(s.title)) continue;

    candidates.push({
      kind: 'EMBEDDED',
      language: normalizeLanguageCode(s.language),
      title: s.title,
      isSdh: s.is_sdh === 1,
      isForced: s.is_forced === 1,
      isDefault: s.is_default === 1,
      isText: s.is_text_subtitle === 1,
      isBitmap: s.is_bitmap_subtitle === 1,
      stream: s,
    });
  }

  if (candidates.length === 0) {
    return { selection: null, reason: 'NO_USABLE_SUBTITLES' };
  }

  // Preference saved for an embedded subtitle without a language tag: match by title, then by position
  // among all embedded subtitle streams. Without title or position an empty language list means "Off".
  if (
    pref &&
    pref.preferredLanguages.length === 0 &&
    (pref.preferredTitlePattern || (pref.preferredTrackOrdinal ?? null) !== null)
  ) {
    const ordered = streams
      .filter((s) => s.stream_type === 'SUBTITLE')
      .sort((a, b) => a.stream_index - b.stream_index);
    const picked = pickUnlabeledByTitleOrOrdinal(ordered, pref);
    if (picked && !isPseudoNoSubtitleTitle(picked.item.title)) {
      return {
        selection: { kind: 'EMBEDDED', stream: picked.item },
        reason: `MATCHED_SUBTITLE_${pref.scopeType}_${picked.by}`,
      };
    }
    return { selection: null, reason: 'NO_SUITABLE_SUBTITLE_DISABLED' };
  }

  // TRACK-006: If no preference or preferredLanguages is empty, remain disabled
  if (!pref || pref.preferredLanguages.length === 0) {
    return { selection: null, reason: 'NO_SUBTITLE_PREFERENCE_DISABLED' };
  }

  for (const langRaw of pref.preferredLanguages) {
    const targetLang = normalizeLanguageCode(langRaw);
    if (!targetLang) continue;
    const matching = candidates.filter((c) => c.language === targetLang);
    if (matching.length === 0) continue;

    const scored = [...matching].sort((a, b) => {
      let scoreA = 0;
      let scoreB = 0;

      // Prefer text subtitles over bitmap
      if (a.isText) scoreA += 30;
      if (b.isText) scoreB += 30;

      // TRACK-005: Normal subtitle preferred over SDH unless preferSdh is explicitly requested
      if (pref.preferSdh) {
        if (a.isSdh) scoreA += 25;
        if (b.isSdh) scoreB += 25;
      } else {
        if (!a.isSdh) scoreA += 25;
        if (!b.isSdh) scoreB += 25;
      }

      if (pref.preferForced) {
        if (a.isForced) scoreA += 15;
        if (b.isForced) scoreB += 15;
      } else {
        if (!a.isForced) scoreA += 10;
        if (!b.isForced) scoreB += 10;
      }

      if (titleMatches(pref.preferredTitlePattern, a.title)) scoreA += 12;
      if (titleMatches(pref.preferredTitlePattern, b.title)) scoreB += 12;

      // Prefer sidecar SRT if tied with embedded
      if (a.kind === 'SIDECAR') scoreA += 4;
      if (b.kind === 'SIDECAR') scoreB += 4;

      if (a.isDefault) scoreA += 2;
      if (b.isDefault) scoreB += 2;

      return scoreB - scoreA;
    });

    const winner = scored[0];
    if (winner.kind === 'SIDECAR' && winner.sidecar) {
      return {
        selection: { kind: 'SIDECAR', sidecar: winner.sidecar },
        reason: `MATCHED_SUBTITLE_${pref.scopeType}_${targetLang}_SIDECAR`,
      };
    }
    if (winner.kind === 'EMBEDDED' && winner.stream) {
      return {
        selection: { kind: 'EMBEDDED', stream: winner.stream },
        reason: `MATCHED_SUBTITLE_${pref.scopeType}_${targetLang}_EMBEDDED`,
      };
    }
  }

  // TRACK-006: If no suitable subtitle exists for preferred languages, subtitles remain disabled
  return { selection: null, reason: 'NO_SUITABLE_SUBTITLE_DISABLED' };
}

export function resolveTracksForMedia(
  streams: MediaStreamRecord[],
  sidecars: SubtitleSidecarRecord[],
  preferences: TrackPreferenceInput[],
  contextIds: { episodeId?: string | null; seriesId?: string | null; movieId?: string | null },
): TrackSelectionResult {
  const audioPref = selectEffectivePreference(preferences, 'AUDIO', contextIds);
  const subPref = selectEffectivePreference(preferences, 'SUBTITLE', contextIds);

  const audioResult = matchAudioTrack(streams, audioPref);
  const subResult = matchSubtitleTrack(streams, sidecars, subPref);

  return {
    audioStream: audioResult.stream,
    subtitleSelection: subResult.selection,
    reason: `audio=${audioResult.reason};subtitle=${subResult.reason}`,
  };
}
