# roll-image-parser in the browser

A proof of concept: the desk finds the holes in a scan itself, rather than
being handed an analysis file.
[roll-image-parser](https://github.com/pfefferniels/roll-image-parser)
(branch `tracker-spacing-band`) is compiled to WebAssembly and runs in a
worker, fed the scan's green channel one band of rows at a time. Its output
is the ATON text that `readFromStanfordAton` already reads.

```
TIFF (File) ──┐
              ├─► worker: green channel, in bands ─► parser (WASM) ─► ATON ─► readFromStanfordAton
IIIF service ─┘
```

| File | Content |
|---|---|
| `analyse.cpp` | The way in: the scan from memory instead of a TIFF on disk |
| `iterative-fill.patch` | The parser's flood fills, iterating instead of recursing once per pixel, which overflows a worker's stack. Same order, same output to the byte |
| `build.sh` | Fetches the parser at a fixed commit, applies the patch, compiles with Emscripten into `public/roll-image-parser/` |
| `../src/scan/` | Reading the scan (`tiff.ts`, `iiif.ts`), driving the parser (`rollImageParser.ts`), the worker (`analyseScan.ts`) |

```
source emsdk/emsdk_env.sh
parser/build.sh
```

Neither the parser's source nor the build is committed: the parser is
licensed CC BY-NC-SA 4.0, the desk MIT. `iterative-fill.patch` changes the
parser's code, falls under the parser's licence, and belongs upstream.
The deploy workflow does not build it yet, and no dialog calls
`analyseScan` yet.

## Inputs

| Source | Requirement |
|---|---|
| TIFF | Uncompressed, 8 bits a sample, RGB or grey, in strips (as Stanford's). Read slice by slice from the file, never held whole |
| IIIF | Tiles at full size (scale factor 1). PNG where the server renders tiles (level 1/2); a JPEG blurs hole edges across the threshold |
| Resolution | 300 dpi along and across, which the parser assumes |

## Checked on

Stanford's `gg384dv5303` (red Welte, 4096×164,167 px), against the native
`tiff2holes -r` of the same commit on the TIFF:

| Run | Holes matched | Chains matched (linked-rolls) | Max Δ chain | Time |
|---|---|---|---|---|
| WASM, TIFF, Node | 11,516 / 11,516, identical | 2,262 / 2,262 | 0 mm | 35 s |
| WASM, TIFF, Chromium worker | identical to the above | 2,262 / 2,262 | 0 mm | 41 s |
| WASM, IIIF PNG tiles, Chromium worker | 11,516 / 11,516 | 2,262 / 2,262 | 0.08 mm | 115 s |
| WASM, IIIF JPEG tiles, Chromium worker | 9,601 / 11,516; 1,936 bad holes (12) | 2,260 / 2,262 | 0.25 mm | 54 s |

Native takes 57 s and 1.3 GB; the WASM in Node 2.6 GB resident.
