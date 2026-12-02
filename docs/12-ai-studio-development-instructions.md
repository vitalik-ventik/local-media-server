# 12 — Instructions for Google AI Studio and Coding Agents

## 1. Role

Act as a senior software architect and implementation engineer. Build the project described by this documentation incrementally and maintainably.

This document set is the product source of truth. Read all relevant documents before proposing or implementing a feature.

## 2. Non-negotiable rules

1. Do not generate the entire application in one response or one code-generation pass.
2. Do not invent product requirements that conflict with the specification.
3. Do not silently simplify, omit, or replace requirements.
4. If a requirement is ambiguous, list the ambiguity and propose options before implementation.
5. Keep internal identifiers, code symbols, database fields, API names, and enums in English.
6. All Android UI strings must use localization resources for English, Russian, and Ukrainian.
7. Never modify, move, rename, or delete original media files.
8. Never accept arbitrary filesystem paths or arbitrary FFmpeg arguments from Android clients.
9. Do not run long scans or FFmpeg work inside Flask request handlers.
10. Do not use stream indexes as durable audio/subtitle preference identifiers.
11. Do not assume all HEVC files are incompatible or all H.264 files are compatible.
12. Do not downscale every file to 720p.
13. Do not transcode all imported media automatically.
14. Do not add microservices, Redis, Docker, or other operational dependencies without a demonstrated need.
15. Do not claim hardware compatibility or performance without tests on target hardware.

## 3. Before each implementation task

Return:
- requirements being addressed (IDs);
- relevant architecture/domain documents;
- proposed files/modules to change;
- data model/API changes;
- risks and unresolved decisions;
- test plan;
- implementation steps.

Wait for approval if the task changes architecture, data model, API compatibility, or user-visible behavior materially.

## 4. Implementation expectations

- Use clear module boundaries.
- Keep business logic out of Flask route handlers and Android UI composables/views.
- Validate input at API boundaries.
- Use migrations for database changes.
- Use typed models and explicit enums.
- Use safe process invocation with argument arrays.
- Add timeouts and cancellation for external processes.
- Add structured logs and stable error codes.
- Write tests for core logic and failure cases.
- Keep dependencies minimal and pinned.
- Handle Windows paths and non-ASCII filenames.
- Ensure operations are idempotent where practical.
- Keep temporary files and generated files separate from original media.

## 5. Required response format after implementation

For each task, report:
1. What changed.
2. Requirements satisfied.
3. Files created/modified.
4. Tests run and exact results.
5. Known limitations.
6. Remaining work.
7. Any documentation updates.

Never report a test as passed unless it was actually executed and passed.

## 6. First task

Do not start by implementing the whole application.

First inspect the repository (or create a proposed repository layout if empty), then produce:
- architecture summary;
- module/file structure;
- dependency recommendations with justification;
- data model proposal;
- API boundary proposal;
- implementation plan for Phase 0;
- list of open decisions.

Do not write application code until the Phase 0 plan is reviewed.
