# 05 — Playback and Transcoding

## 1. Playback decision model

The server must support the following modes:

1. **Automatic** — choose the least expensive compatible delivery method.
2. **Direct Play** — serve the original file unchanged.
3. **Direct Stream / Remux** — repackage compatible streams into a client-compatible container without re-encoding those streams.
4. **Transcode** — use FFmpeg to convert only the incompatible stream(s), or both audio and video when necessary.

Automatic mode should prefer:
- Direct Play;
- then remux/direct stream;
- then audio-only transcoding if video is compatible;
- then video transcoding;
- then full transcoding.

This ordering is a policy, not a promise that every file can be remuxed. The server must validate actual stream/container compatibility and report failures.

## 2. User-controlled mode selection

The Android player MUST expose a playback mode menu:
- Automatic;
- Original (Direct Play);
- Direct Stream / Remux;
- Transcode on the fly.

The default is Automatic.

The user must be able to switch from Direct Play to Transcode during playback when the original stream is stuttering, unsupported, or otherwise problematic.

Do not require automatic failure diagnosis for this feature.

## 3. Mid-playback switch workflow

A seamless transition is not required for the MVP. A controlled short pause/rebuffer is acceptable.

Recommended sequence:

1. Android client records the current playback position.
2. Client sends a mode-change request referencing the active playback session.
3. Request includes media file ID, desired mode, current position, selected audio/subtitle preferences, and client capability profile.
4. Server validates the request and resource limits.
5. Server creates a new transcode session and starts FFmpeg near the requested timestamp.
6. Server prepares a usable playlist and initial segments.
7. Server returns the new playback URL and readiness state.
8. Android client prepares the new Media3 media source, seeks to the corresponding position, and resumes.
9. After successful switch, the old delivery/transcode session is closed.
10. If preparation fails, the app reports the error and offers to return to the previous source.

The implementation must account for keyframe boundaries. Starting at an exact arbitrary timestamp may require seeking to a preceding keyframe and applying timestamp offsets. The app should tolerate a small position difference.

Avoid starting a second transcode until the server has validated available CPU capacity.

## 4. HTTP Direct Play

Direct media endpoints must implement:
- `GET`;
- `HEAD`;
- `Range`;
- `206 Partial Content`;
- `Content-Range`;
- `Accept-Ranges`;
- correct content length/type;
- correct behavior for invalid and unsatisfiable ranges.

Support seeking and reconnects. Do not read an entire large media file into memory.

## 5. Live transcoding protocol

HLS is the initial preferred candidate for FFmpeg-to-Media3 live playback. Validate the chosen HLS variant/container on the actual Android TV box.

Requirements:
- per-session unique output directory;
- playlist and segment lifecycle management;
- bounded segment cache;
- seeking strategy;
- cancellation;
- idle timeout;
- client disconnect handling;
- FFmpeg stderr capture;
- process exit monitoring;
- cleanup after completion or timeout.

The server must not expose arbitrary filesystem paths through HLS URLs. Use opaque session identifiers and validate ownership.

## 6. FFmpeg process management

- Invoke FFmpeg using argument arrays.
- Never construct shell commands from untrusted filenames or request parameters.
- Track PID/process handle and session ownership.
- Apply startup timeout and inactivity timeout.
- Capture stderr to a bounded log.
- Terminate gracefully, then force-kill only after a timeout.
- Clean temporary files only when no active session references them.
- Limit concurrent jobs.
- Do not let a client request arbitrary FFmpeg filters or command-line arguments.

## 7. Transcoding profiles

Keep the profile configurable. Do not hard-code one output profile as universally optimal.

Initial compatibility profile candidate, subject to device testing:
- container: MP4 or fragmented MP4/HLS-compatible output;
- video: H.264 AVC, 8-bit, `yuv420p`;
- resolution: preserve original up to 1920×1080 unless the user chooses a lower target;
- frame rate: preserve source frame rate where practical;
- audio: AAC-LC stereo as a broad-compatibility fallback;
- subtitles: deliver separately where possible rather than burning into video.

The user's known successful HandBrake output was:
- H.264 Main, 1920×960, 24 fps, about 3147 kbps;
- AAC stereo, 48 kHz, about 157 kbps;
- text subtitles reported as TX3G;
- source HEVC Main 10 was converted to H.264 8-bit;
- source E-AC3 5.1 was converted to AAC stereo;
- resolution and frame rate were preserved.

This is evidence that this particular H.264/AAC output played correctly on the target setup. It does not prove that resolution was the cause of the original issue, nor that every H.264/AAC file will work. The original sample changed several variables simultaneously.

Do not prescribe a fixed bitrate without testing. For software x264, test CRF values and presets. For AMD hardware encoding, benchmark quality, speed, and stability separately. CPU/GPU encoder choice is an implementation/configuration decision, not yet fixed.

## 8. Pre-optimization

Pre-optimization creates a persistent derived file in a configurable directory separate from source roots.

Modes:
- Off;
- Manual;
- Automatic when needed.

Do not automatically transcode all imported media.

A generated file must:
- be linked to its source MediaFile;
- have its own FFprobe analysis;
- preserve required audio/subtitle tracks where feasible;
- be marked as generated/optimized;
- be removable only through an explicit user action or configured cleanup policy.

If an original is removed, the optimized copy remains unless the user explicitly deletes it.

## 9. Resource and performance policy

The server must:
- enforce maximum concurrent live transcodes;
- enforce maximum concurrent optimization jobs;
- allow scan/metadata jobs to yield to active playback;
- report FFmpeg progress where possible;
- detect a transcode that cannot sustain real-time playback;
- surface a useful warning if the server cannot keep up.

A previous 50-minute episode reportedly took about 20 minutes to convert with HandBrake (approximately 2.5× real time). This suggests live software transcoding may be feasible for some content, but it is not a performance guarantee. Benchmark representative media on the actual laptop and selected FFmpeg settings.

## 10. Failure cases

Handle explicitly:
- FFmpeg not installed or wrong version;
- unsupported input codec/profile;
- corrupted source;
- insufficient disk space;
- concurrent transcode limit reached;
- process crash;
- client disconnect;
- seek request outside valid duration;
- temporary output cleanup failure;
- source drive disconnected during playback.

The app must distinguish server-side conversion errors from network/player errors where possible.
