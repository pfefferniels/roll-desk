#!/usr/bin/env bash
#
# Compiles roll-image-parser to WebAssembly, with parser/analyse.cpp as
# its way in, into public/roll-image-parser/. Needs Emscripten (em++ on
# the PATH, e.g. after `source emsdk_env.sh`) and git.
#
# The parser is fetched at a fixed commit rather than vendored: it is
# licensed CC BY-NC-SA 4.0, not MIT like the desk, and its build output
# is not committed either.
#
set -euo pipefail

REPOSITORY=https://github.com/pfefferniels/roll-image-parser
COMMIT=5647afd071a13328067206c5d649b6e699dadcf3   # tracker-spacing-band

here="$(cd "$(dirname "$0")" && pwd)"
source_dir="$here/.source"
out_dir="$here/../public/roll-image-parser"

if [ "$(git -C "$source_dir" rev-parse HEAD 2>/dev/null)" != "$COMMIT" ]; then
	rm -rf "$source_dir"
	git init -q "$source_dir"
	git -C "$source_dir" fetch -q --depth 1 "$REPOSITORY" "$COMMIT"
	git -C "$source_dir" checkout -q FETCH_HEAD
fi

# The parser's flood fills recurse once per pixel of a hole, deeper than
# a browser lets a worker's stack go; the patch makes them iterate in the
# same order, so that the analysis comes out the same to the byte.
git -C "$source_dir" reset -q --hard "$COMMIT"
git -C "$source_dir" apply "$here/iterative-fill.patch"

mkdir -p "$out_dir"

# The library, as the parser's Makefile builds it: src/frameduplicates.cpp
# is a program of its own that lies there.
sources=()
for file in "$source_dir"/src/*.cpp "$source_dir"/external/midifile/src/*.cpp; do
	[ "$(basename "$file")" = frameduplicates.cpp ] || sources+=("$file")
done

# The parser is written against glibc and a 64-bit long: `uint` comes
# from <sys/types.h> and qsort from <stdlib.h> as glibc's headers pull
# them in, and the MD5 tables narrow to a 32-bit long without changing
# their bits.
em++ -O3 -std=c++14 -D_GNU_SOURCE -include sys/types.h -include stdlib.h -Wno-c++11-narrowing \
	-I"$source_dir/include" -I"$source_dir/external/midifile/include" \
	"${sources[@]}" "$here/analyse.cpp" \
	-sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createRollImageParser \
	-sENVIRONMENT=web,worker,node \
	-sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=4GB \
	-sEXPORTED_RUNTIME_METHODS=HEAPU8,UTF8ToString \
	-o "$out_dir/roll-image-parser.mjs"

cp "$source_dir/LICENSE.md" "$out_dir/LICENSE.md"
echo "Built $out_dir/roll-image-parser.{mjs,wasm}"
