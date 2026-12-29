# MiroFish changes

This file records any change we make to MiroFish, and how Regulars uses it.

## Upstream

- Project: MiroFish
- Source: https://github.com/666ghj/MiroFish
- Licence: AGPL-3.0 (copy in vendor/mirofish/LICENSE)
- Location: vendor/mirofish, a git submodule
- Pinned commit: 7657031ac01184afe2cb220f5ee3545573b5e843 (dated 2026-10-02)

## Changes made

None. Our copy is the pinned upstream commit with no edits.

## Change log

| Date | Files | Reason |
|------|-------|--------|
| none | none | No changes made to MiroFish |

Rule: any future change must be added to this table, with its date, the files it touches and the reason. Keep each change small.

## How Regulars uses MiroFish

- It does not use it today. Nothing runs or calls MiroFish, here or on the web.
- No Regulars code imports or copies MiroFish code.
- Result summaries come from a template, or from a language model called directly (the owner's choice, 2026-12-29).
- If it is ever wired in: as a separate service called over HTTP, for persona and narrative work only, never for numbers.

Checked on 2026-12-29 for the first deployment: the production build of the web app contains no MiroFish file or code.

## AGPL position

- Section 13 of the AGPL applies only if we modify MiroFish.
- A modified MiroFish run as a network service that others use must offer its Corresponding Source to those users, at no charge.
- Whether calling an unmodified MiroFish over HTTP makes Regulars itself a combined work is a legal question. This document does not settle it.
- Get legal advice before any hosted or commercial release.

## Rules

- No hosted deployment until the AGPL position is written down and the owner has been told.
- Keep the submodule unmodified unless a change is logged above.

## How to check MiroFish is unmodified

1. Run `git -C vendor/mirofish status --porcelain`. It should print nothing.
2. Run `git submodule status`. The line for vendor/mirofish should show commit 7657031ac01184afe2cb220f5ee3545573b5e843.
