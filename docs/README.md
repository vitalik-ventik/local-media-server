# Local Media Server — Project Specification

**Document set:** 1.0  
**Status:** Baseline product and engineering specification  
**Purpose:** Canonical source of truth for AI-assisted implementation.

This repository contains the requirements and architectural decisions for a private, LAN-only media server and Android TV client. The documents are intentionally split by concern so they can be committed to the source repository, reviewed independently, and updated without rewriting one enormous prompt.

## Document map

| File | Purpose |
|---|---|
| `00-product-overview.md` | Product goals, scope, users, operating assumptions |
| `01-requirements.md` | Functional and non-functional requirements with IDs |
| `02-architecture.md` | Components, boundaries, deployment, runtime architecture |
| `03-domain-and-data-model.md` | Domain entities, relationships, persistence requirements |
| `04-library-scanning-and-metadata.md` | Libraries, scanning, matching, TMDB, missing files |
| `05-playback-and-transcoding.md` | Direct Play, remux, transcoding, sessions, FFmpeg |
| `06-audio-subtitles-and-preferences.md` | Track analysis and selection rules |
| `07-android-tv-app-and-localization.md` | TV UX, remote navigation, language selection, translations |
| `08-web-admin-and-server-operations.md` | Admin UI, configuration, Windows operation, diagnostics |
| `09-api-contract.md` | API conventions and initial endpoint contract |
| `10-security-reliability-and-testing.md` | LAN security, failure handling, test strategy, acceptance |
| `11-implementation-plan.md` | Recommended phased delivery and Definition of Done |
| `12-ai-studio-development-instructions.md` | Instructions for Google AI Studio / coding agents |
| `DECISIONS.md` | Confirmed architectural decisions and open questions |

## How to use this specification

1. Put this `docs/` directory in the project repository and commit it.
2. Treat these documents as the requirements source of truth. Code must conform to them; do not silently redefine requirements to fit generated code.
3. Before implementation, ask the coding agent to inspect the existing repository and propose a plan. Do not ask it to generate the entire application in one pass.
4. Implement one vertical slice at a time: server health and discovery, library scanning, metadata, playback, then Android UI.
5. When a requirement changes, update the relevant document and `DECISIONS.md` in the same change.
6. Keep implementation details that are not yet decided explicitly marked as open decisions. Do not invent user preferences.

## Normative language

- **MUST / MUST NOT**: mandatory requirement.
- **SHOULD / SHOULD NOT**: recommended unless a documented reason justifies otherwise.
- **MAY**: optional capability.

A requirement marked `MVP` is required for the first usable release. `Later` means it should be considered in the architecture but need not block the MVP.

## Current product constraints

- Server runs on a Windows 11 laptop.
- Client runs on Android TV / Android TV boxes.
- Primary use is within one home LAN; no cloud account or internet connection is required for playback.
- Server-side source media is read-only from the application's perspective.
- UI languages: Russian, Ukrainian, and English. The user must be able to choose the language in the Android app.
- The server's internal identifiers, API fields, code symbols, and database names should be English.
