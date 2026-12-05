import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TmdbProvider, isReadAccessToken } from '../server/modules/metadata/tmdbProvider.ts';
import { ConfigManager } from '../server/config.ts';

const V3_KEY = '0123456789abcdef0123456789abcdef';
const V4_TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJ4In0.c2lnbmF0dXJl';

function makeProvider(key: string): TmdbProvider {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmdb-test-'));
  return new TmdbProvider(() => key, dir, path.join(dir, 'posters'), path.join(dir, 'backdrops'));
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('TmdbProvider', () => {
  it('tells a v4 read access token from a v3 key', () => {
    expect(isReadAccessToken(V4_TOKEN)).toBe(true);
    expect(isReadAccessToken(V3_KEY)).toBe(false);
  });

  it('sends a v3 key as api_key and a v4 token as a Bearer header', async () => {
    const calls: Array<{ url: string; auth: string | undefined }> = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const headers = (init?.headers || {}) as Record<string, string>;
      calls.push({ url, auth: headers.authorization });
      return jsonResponse({ results: [] });
    });

    await makeProvider(V3_KEY).search('x', 'MOVIE');
    await makeProvider(V4_TOKEN).search('x', 'MOVIE');

    expect(new URL(calls[0].url).searchParams.get('api_key')).toBe(V3_KEY);
    expect(calls[0].auth).toBeUndefined();
    expect(new URL(calls[1].url).searchParams.has('api_key')).toBe(false);
    expect(calls[1].auth).toBe(`Bearer ${V4_TOKEN}`);
  });

  it("searches movies and series for 'ANY', most popular first", async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      const u = new URL(url);
      if (u.pathname.endsWith('/search/movie')) {
        return jsonResponse({
          results: [{ id: 629542, title: 'The Bad Guys', release_date: '2022-03-17', genre_ids: [16], popularity: 50 }],
        });
      }
      return jsonResponse({
        results: [{ id: 999, name: 'The Bad Guys', first_air_date: '2025-01-01', genre_ids: [16], popularity: 5 }],
      });
    });

    const results = await makeProvider(V3_KEY).search('The Bad Guys', 'ANY');
    expect(results.map((r) => [r.mediaType, r.tmdbId])).toEqual([
      ['MOVIE', 629542],
      ['SERIES', 999],
    ]);
    expect(results[0].isAnimation).toBe(true);
  });

  it('remembers that TMDB rejected the key until a request succeeds', async () => {
    let status = 401;
    vi.stubGlobal('fetch', async () => jsonResponse({ results: [] }, status));
    const provider = makeProvider(V3_KEY);

    expect(await provider.search('x', 'ANY')).toEqual([]);
    expect(provider.lastAuthError).toMatch(/401/);

    status = 200;
    await provider.search('x', 'MOVIE');
    expect(provider.lastAuthError).toBeNull();
  });
});

describe('TMDB key in settings', () => {
  it('refuses a value that is not a TMDB key, such as an autofilled password', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmdb-cfg-'));
    const config = new ConfigManager(dir);
    const savedEnvKey = process.env.TMDB_API_KEY;
    delete process.env.TMDB_API_KEY;
    try {
      expect(() => config.updateConfig({ tmdbApiKey: 'MyLoginPassword123' })).toThrow(/TMDB key/);
      config.updateConfig({ tmdbApiKey: ` ${V3_KEY} ` });
      expect(config.getConfig().tmdbApiKey).toBe(V3_KEY);
      expect(config.getRedactedConfig().tmdbKeyFormatValid).toBe(true);
      config.updateConfig({ tmdbApiKey: V4_TOKEN });
      expect(config.getRedactedConfig().tmdbKeyFormatValid).toBe(true);
    } finally {
      if (savedEnvKey !== undefined) process.env.TMDB_API_KEY = savedEnvKey;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
