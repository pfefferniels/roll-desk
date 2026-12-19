#!/usr/bin/env bash
#
# Builds roll-image-parser's WebAssembly into public/roll-image-parser/,
# with the parser's own wasm/build.sh. Needs Emscripten (em++ on the
# PATH, e.g. after `source emsdk_env.sh`) and git.
#
# The parser is fetched at a fixed commit rather than vendored: it is
# licensed CC BY-NC-SA 4.0, not MIT like the desk, and its build output
# is not committed either.
#
set -euo pipefail

REPOSITORY=https://github.com/pfefferniels/roll-image-parser
COMMIT=156019a9e230f11a450a68a3ab4fc8740d884f03   # master

here="$(cd "$(dirname "$0")" && pwd)"
source_dir="$here/.source"

if [ "$(git -C "$source_dir" rev-parse HEAD 2>/dev/null)" != "$COMMIT" ]; then
	rm -rf "$source_dir"
	git init -q "$source_dir"
	git -C "$source_dir" fetch -q --depth 1 "$REPOSITORY" "$COMMIT"
	git -C "$source_dir" checkout -q FETCH_HEAD
fi

"$source_dir/wasm/build.sh" "$here/../public/roll-image-parser"
