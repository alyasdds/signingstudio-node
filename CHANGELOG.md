# Changelog

All notable changes to `@signingstudio/sdk` are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.0.0] — 2026-07-20

Initial public release. Covers 100% of the Signing Studio v1 REST API.

### Added
- `SigningStudio` client with `documents` and `templates` resources.
- Full TypeScript typings for every request and response shape.
- `Documents` resource: list, send, get, delete (soft + hard), restore, archive, unarchive, cancel, progress, download URL, download PDF, activity, remind.
- `Templates` resource: list, create (PDF upload), get, update, delete, PDF URL, download PDF, replace PDF, set fields, duplicate, archive, history, history-PDF download.
- `verifyWebhook` helper — constant-time HMAC-SHA256 signature check.
- Typed error hierarchy: `SigningStudioError` → `ApiError` → `AuthenticationError`, `NotFoundError`, `ValidationError`, `RateLimitError`.
- Bounded retry policy — 429 (with Retry-After ≤ 60s), 5xx, and transport errors are retried with exponential backoff.
- Dual ESM + CJS build with source maps.
- Vitest test suite covering the HTTP transport, resources, and webhook verifier.
- GitHub Actions CI on Node 18 / 20 / 22, publish workflow with npm provenance.
