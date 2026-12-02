import path from 'node:path';
import type { ContentHint, MediaType } from '../../types.ts';

export const VIDEO_EXTENSIONS = new Set([
  '.mkv',
  '.mp4',
  '.m4v',
  '.avi',
  '.mov',
  '.ts',
  '.m2ts',
  '.webm',
  '.mpg',
  '.mpeg',
  '.wmv',
  '.flv',
]);

export const SUBTITLE_EXTENSIONS = new Set(['.srt', '.ass', '.ssa', '.vtt']);

export interface ParsedMediaFilename {
  mediaType: MediaType;
  title: string;
  normalizedTitle: string;
  year: number | null;
  seasonNumber: number | null;
  episodeNumber: number | null;
  episodeTitle: string | null;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
}

export interface ParsedSidecar {
  baseStem: string;
  language: string | null;
  format: string;
  isSdh: boolean;
  isForced: boolean;
}

const RELEASE_NOISE_REGEX =
  /\b(2160p|1080p|720p|480p|4k|uhd|hdr|hdr10|dv|dolby\.?vision|web-?dl|webrip|bluray|blu-ray|bdrip|brrip|dvdrip|hdtv|remux|x264|x265|h\.?264|h\.?265|hevc|avc|10bit|8bit|aac|ac3|eac3|dts|truehd|atmos|flac|mp3|multi|dual|sub|subs|repack|proper)\b/gi;

export function normalizePathForCompare(rawPath: string): string {
  // Handle Windows paths & backslashes cleanly even when tested on Linux
  const hasWindowsDrive = /^[a-zA-Z]:[\\/]/.test(rawPath);
  const replaced = rawPath.replace(/\\/g, '/').replace(/\/+$/, '');
  if (hasWindowsDrive) {
    return replaced.toLowerCase();
  }
  return path.posix.normalize(replaced);
}

export function isVideoFile(fileName: string): boolean {
  const ext = path.extname(fileName).toLowerCase();
  return VIDEO_EXTENSIONS.has(ext);
}

export function isSubtitleFile(fileName: string): boolean {
  const ext = path.extname(fileName).toLowerCase();
  return SUBTITLE_EXTENSIONS.has(ext);
}

export function cleanTitleTokens(raw: string): string {
  let cleaned = raw
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*\b(?:1080p|720p|2160p|x264|x265|hevc|bluray|web)\b[^)]*\)/gi, ' ')
    .replace(/[._]+/g, ' ')
    .replace(RELEASE_NOISE_REGEX, ' ');

  // Remove trailing release group like "-SPARKS" or "-NTb"
  cleaned = cleaned.replace(/\s+-\s*[A-Za-z0-9]{2,12}$/, '');
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  // Remove stray trailing hyphens
  cleaned = cleaned.replace(/[-\s]+$/, '').trim();
  return cleaned;
}

export function normalizeTitleKey(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function extractYear(raw: string): { year: number | null; withoutYear: string } {
  const match = raw.match(/(?:^|[\s.(_-])((?:19|20)\d{2})(?:$|[\s.)_-])/);
  if (!match) return { year: null, withoutYear: raw };
  const year = Number(match[1]);
  const idx = match.index ?? 0;
  const before = raw.slice(0, idx).trim();
  return {
    year,
    withoutYear: before.length >= 2 ? before : raw.replace(match[1], ' ').trim(),
  };
}

function extractSeasonFromFolder(folderName: string): number | null {
  const m =
    folderName.match(/^(?:season|сезон)\s*0*(\d{1,3})$/i) ||
    folderName.match(/^s0*(\d{1,3})$/i);
  return m ? Number(m[1]) : null;
}

export function parseMediaPath(
  filePath: string,
  rootPath: string,
  contentHint: ContentHint = 'AUTO',
): ParsedMediaFilename {
  const normalizedFile = filePath.replace(/\\/g, '/');
  const normalizedRoot = rootPath.replace(/\\/g, '/').replace(/\/+$/, '');
  const relative = normalizedFile.startsWith(normalizedRoot + '/')
    ? normalizedFile.slice(normalizedRoot.length + 1)
    : path.posix.basename(normalizedFile);

  const segments = relative.split('/').filter(Boolean);
  const fileName = segments[segments.length - 1] || path.posix.basename(normalizedFile);
  const ext = path.posix.extname(fileName);
  const stem = ext ? fileName.slice(0, -ext.length) : fileName;
  const parentFolders = segments.slice(0, -1);

  // 1. Check standard S01E01 / S01.E01 / 1x01 patterns in filename
  const sxeMatch =
    stem.match(/^(.*?)[.\s_-]+S(\d{1,3})[.\s_-]*E(\d{1,4})(?:[.\s_-]+(.*))?$/i) ||
    stem.match(/^(.*?)[.\s_-]+(\d{1,2})x(\d{1,4})(?:[.\s_-]+(.*))?$/i);

  if (sxeMatch) {
    let rawSeries = cleanTitleTokens(sxeMatch[1]);
    const seasonNumber = Number(sxeMatch[2]);
    const episodeNumber = Number(sxeMatch[3]);
    const rawEpisodeTitle = sxeMatch[4] ? cleanTitleTokens(sxeMatch[4]) : null;

    if (!rawSeries && parentFolders.length > 0) {
      // e.g. ShowName/S01/S01E01.mkv or ShowName/Season 01/S01E01.mkv
      const lastParent = parentFolders[parentFolders.length - 1];
      const folderSeason = extractSeasonFromFolder(lastParent);
      if (folderSeason !== null && parentFolders.length >= 2) {
        rawSeries = cleanTitleTokens(parentFolders[parentFolders.length - 2]);
      } else {
        rawSeries = cleanTitleTokens(lastParent);
      }
    }

    const { year, withoutYear } = extractYear(rawSeries);
    const finalTitle = cleanTitleTokens(withoutYear) || rawSeries || stem;

    return {
      mediaType: contentHint === 'MOVIES' ? 'MOVIE' : 'SERIES',
      title: finalTitle,
      normalizedTitle: normalizeTitleKey(finalTitle),
      year,
      seasonNumber,
      episodeNumber,
      episodeTitle: rawEpisodeTitle && rawEpisodeTitle.length > 0 ? rawEpisodeTitle : null,
      confidence: 'HIGH',
    };
  }

  // 2. Check S01E01 / E01 inside a Season folder (e.g. Show/Season 01/Episode 01.mkv or Show/S01/E01.mkv)
  const epOnlyMatch =
    stem.match(/^(?:episode|ep|e|серія|серия)[.\s_-]*0*(\d{1,4})(?:[.\s_-]+(.*))?$/i) ||
    stem.match(/^S(\d{1,3})[.\s_-]*E(\d{1,4})(?:[.\s_-]+(.*))?$/i);

  if (epOnlyMatch) {
    let seasonFromStem: number | null = null;
    let episodeNumber: number;
    let rawEpTitle: string | null = null;

    if (epOnlyMatch.length === 4 && stem.match(/^S\d/i)) {
      seasonFromStem = Number(epOnlyMatch[1]);
      episodeNumber = Number(epOnlyMatch[2]);
      rawEpTitle = epOnlyMatch[3] ? cleanTitleTokens(epOnlyMatch[3]) : null;
    } else {
      episodeNumber = Number(epOnlyMatch[1]);
      rawEpTitle = epOnlyMatch[2] ? cleanTitleTokens(epOnlyMatch[2]) : null;
    }

    let seasonNumber = seasonFromStem;
    let seriesCandidate = '';
    if (parentFolders.length > 0) {
      const lastParent = parentFolders[parentFolders.length - 1];
      const folderSeason = extractSeasonFromFolder(lastParent);
      if (folderSeason !== null) {
        seasonNumber = seasonNumber ?? folderSeason;
        seriesCandidate =
          parentFolders.length >= 2 ? parentFolders[parentFolders.length - 2] : '';
      } else {
        seriesCandidate = lastParent;
      }
    }

    const cleanedSeries = cleanTitleTokens(seriesCandidate) || 'Unknown Series';
    const { year, withoutYear } = extractYear(cleanedSeries);
    const finalTitle = cleanTitleTokens(withoutYear) || cleanedSeries;

    return {
      mediaType: contentHint === 'MOVIES' ? 'MOVIE' : 'SERIES',
      title: finalTitle,
      normalizedTitle: normalizeTitleKey(finalTitle),
      year,
      seasonNumber: seasonNumber ?? 1,
      episodeNumber,
      episodeTitle: rawEpTitle && rawEpTitle.length > 0 ? rawEpTitle : null,
      confidence: seasonNumber !== null ? 'HIGH' : 'MEDIUM',
    };
  }

  // 3. Movie or unmatched series fallback
  const { year, withoutYear } = extractYear(stem);
  let movieTitle = cleanTitleTokens(withoutYear);

  // If filename is generic (like "movie.mkv" or "video.mkv") and parent folder has title
  if ((!movieTitle || movieTitle.length < 2) && parentFolders.length > 0) {
    const parentClean = extractYear(parentFolders[parentFolders.length - 1]);
    movieTitle = cleanTitleTokens(parentClean.withoutYear) || movieTitle;
  }

  const finalTitle = movieTitle || cleanTitleTokens(stem) || stem;
  const inferredType: MediaType = contentHint === 'SERIES' ? 'SERIES' : 'MOVIE';

  return {
    mediaType: inferredType,
    title: finalTitle,
    normalizedTitle: normalizeTitleKey(finalTitle),
    year,
    seasonNumber: inferredType === 'SERIES' ? 1 : null,
    episodeNumber: inferredType === 'SERIES' ? 1 : null,
    episodeTitle: null,
    confidence: year ? 'HIGH' : contentHint === 'AUTO' ? 'MEDIUM' : 'HIGH',
  };
}

const LANG_TOKEN_MAP: Record<string, string> = {
  en: 'en',
  eng: 'en',
  english: 'en',
  ru: 'ru',
  rus: 'ru',
  russian: 'ru',
  uk: 'uk',
  ukr: 'uk',
  ua: 'uk',
  ukrainian: 'uk',
  fr: 'fr',
  fre: 'fr',
  fra: 'fr',
  de: 'de',
  ger: 'de',
  deu: 'de',
  es: 'es',
  spa: 'es',
  ja: 'ja',
  jpn: 'ja',
  pl: 'pl',
  pol: 'pl',
};

export function normalizeLanguageCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const lower = raw.trim().toLowerCase();
  if (!lower || lower === 'und' || lower === 'unknown' || lower === 'none') return null;
  return LANG_TOKEN_MAP[lower] || (lower.length === 2 ? lower : lower.slice(0, 2));
}

export function parseSubtitleSidecarName(fileName: string): ParsedSidecar {
  const ext = path.extname(fileName).toLowerCase();
  const format = ext.replace('.', '') || 'srt';
  const stem = ext ? fileName.slice(0, -ext.length) : fileName;
  const parts = stem.split('.');

  let isSdh = false;
  let isForced = false;
  let language: string | null = null;
  let consumedTrailing = 0;

  for (let i = parts.length - 1; i >= 1 && consumedTrailing < 2; i--) {
    const token = parts[i].toLowerCase().trim();
    if (token === 'sdh' || token === 'hi' || token === 'cc') {
      isSdh = true;
      consumedTrailing++;
      continue;
    }
    if (token === 'forced') {
      isForced = true;
      consumedTrailing++;
      continue;
    }
    const normalized = LANG_TOKEN_MAP[token];
    if (normalized) {
      language = normalized;
      consumedTrailing++;
      continue;
    }
    break;
  }

  const baseStem = parts.slice(0, parts.length - consumedTrailing).join('.');
  return {
    baseStem,
    language,
    format,
    isSdh,
    isForced,
  };
}
