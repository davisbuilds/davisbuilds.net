---
title: Svg Comment
description: A published fixture that hides a note in an HTML comment inside an inline SVG.
created: 2026-02-01
updated: 2026-02-01
status: notes
confidence: possible
importance: 2
tags: [fixtures]
published: 2026-02-01
---

This fixture exists to make the build fail.

<svg viewBox="0 0 10 10" role="img">

<title><!-- SVG-COMMENT-MARKER: a private aside that must never ship --></title>

</svg>

Neither the page nor its Markdown copy may carry the comment above.
