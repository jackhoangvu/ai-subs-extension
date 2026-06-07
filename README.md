# YouTube Modern Overhaul

A personal Chrome Manifest V3 extension that restyles YouTube and adds frontend-only quality-of-life controls inspired by the redesign transcript.

## What It Does

- Applies a modern visual system across YouTube pages.
- Adds local feed filtering, density modes, hide Shorts, and loaded-content sorting.
- Adds persistent search helper controls on results pages.
- Adds watch-page tools, sticky video mode, and loaded-comment search/sorting.
- Adds channel shortcuts for loaded channel content, About, and Channels.
- Adds a frontend-only TV mode that queues currently visible video links.
- Stores all settings in `chrome.storage.local`.

## Limits

This extension intentionally does not use YouTube APIs, private endpoints, a backend, fake dislike counts, or server-side recommendation controls. It only enhances the current YouTube DOM and visible loaded content.
