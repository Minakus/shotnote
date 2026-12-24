# Changelog

## 0.1.0 (unreleased)

First version: recipes in Markdown comments, image titles or `data-shot`; element, window and full-page
shots; click, type and wait steps; light/dark `<picture>` pairs; terminal images from text files;
`--check` for CI.

`--check` compares exactly: any changed pixel is stale. `--threshold` and `--tolerance` loosen it.

Markdown that is not UTF-8 or changed during a run is never written. Each shot starts with a clean
browser context. Code blocks are skipped, unusable recipes are errors. A server that never answers is an
error after `--timeout`, and terminal text that is too long for a picture says so.

Edge no longer returns tiled pictures: it starts without sync, so its favourites bar stays closed, and the
window is made larger than the picture before each capture.
