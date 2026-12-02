# 08 — Web Administration and Server Operations

## 1. Dashboard

Show:
- server status;
- LAN address/port;
- active clients;
- active playback sessions;
- active transcodes;
- scan/optimization jobs;
- library item counts;
- recent errors.

## 2. Library management

Users can:
- create/edit/delete a library configuration (deleting a library configuration must not delete source files);
- add/remove root paths;
- configure content hint and scan depth;
- configure exclusions;
- start/cancel scans;
- inspect scan progress and logs.

Clearly distinguish removing a root from deleting media. Removing a root only removes its library configuration/association; it never deletes files.

## 3. Media management

Provide searchable views for movies, series, seasons, episodes, and physical files.

Show technical details from FFprobe, file availability, metadata match confidence/status, and source/optimized relationships.

Manual actions:
- rematch metadata;
- edit metadata;
- attach/detach file;
- merge/split logical items;
- reanalyse file;
- mark/resolve incorrect association.

## 4. Optimization management

Show:
- optimization mode;
- profile;
- queued/running/completed/failed jobs;
- source and destination;
- estimated/actual size where available;
- progress;
- cancellation;
- explicit delete action for generated files.

Never provide a UI action that implies deleting the source file as part of optimization cleanup.

## 5. Settings

Configurable:
- server port;
- application data directory;
- FFmpeg/FFprobe paths;
- metadata provider key;
- scan worker limits;
- FFprobe concurrency;
- maximum concurrent live transcodes;
- optimization concurrency;
- temporary cache limits and TTL;
- startup behavior;
- log level and retention.

Validate settings before applying them. Back up configuration and database before destructive migrations.

## 6. Windows operation

The server should be installable or runnable as a normal Windows application/process. Windows service support may be considered later; do not make it a prerequisite for MVP.

Provide:
- first-run setup;
- clear firewall guidance for private LAN;
- startup/auto-start option;
- graceful shutdown;
- log directory;
- diagnostics bundle export (without secrets);
- database backup and restore instructions.

## 7. Operational safety

- Bind to LAN/private interfaces only by default, or provide an explicit host binding setting.
- Do not expose the server to public networks automatically.
- Warn before binding to all interfaces.
- Do not store provider secrets in logs.
- Restrict media endpoints to indexed file IDs and validated session IDs; do not accept arbitrary filesystem paths from clients.
