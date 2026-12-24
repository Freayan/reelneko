# Design audit: MeguPhone (MeguPhone-modern) to ReelNeko

| Reference (source file) | Web version |
|---|---|
| FloatingBottomBar.kt: pill, 19dp gutter, 4dp inset, 14% accent highlight | Floating nav with sliding pill; moves to top on desktop |
| FrostedTopBar.kt, top and bottom fades | Blurred sticky header |
| Theme: black / #0D0D0F / #1C1C1E, light #F7F7F9 | CSS tokens, dark and light |
| Type: 34/30/22/20/16/14, tight tracking | Same scale in Space Grotesk + DM Sans |
| PAGE_GUTTER 16dp, 2:3 posters, 10-12dp corners, 128dp shelf cards | Cards, shelves, grids |
| AnimeDetailPage.kt: pill buttons, poster and episode list | Details and episodes |
| Sheets and dialogs | Native dialog bottom sheet |

Not copied: backend, Android logic, images or branding. The nav motion (stretch 0.16, squash 0.5, drag to switch), fades and details behaviour are adapted from MeguPhone, a GPL-3.0 fork of BitChord, so ReelNeko is GPL-3.0 too. See LICENSE and NOTICE.

## Planned, hidden for now

A Community tab (Reddit-like discussion and chat) may take the old Catalogue slot. It needs accounts, storage and moderation, so it waits for the backend decision.

## Data

Titles, artwork and episode metadata come from the AniList public API (`src/anilist.ts`), read-only with no login. Episode playback resolves provider streams through the configurable Anivexa-compatible API (`src/stream.ts`) and relays HLS playlists and segments through a Cloudflare Pages Function at `/api/proxy`. Configure `VITE_ANIVEXA_API` for the resolver; its default is an explicit placeholder. Accounts and saved lists are still not connected.
