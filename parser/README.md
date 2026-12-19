# roll-image-parser in the browser

The desk finds the holes in a scan itself, rather than being handed an
analysis file.
[roll-image-parser](https://github.com/pfefferniels/roll-image-parser) is
compiled to WebAssembly and runs in a worker, fed the scan's green channel
a row at a time. It returns the analysis as JSON, which linked-rolls'
`readFromHoleAnalysis` reads as a copy.

```
TIFF (File) ──┐
              ├─► worker: green channel, in bands ─► parser (WASM) ─► HoleAnalysis (JSON) ─► readFromHoleAnalysis
IIIF service ─┘
```

| File | Content |
|---|---|
| `build.sh` | Fetches the parser at a fixed commit and runs its `wasm/build.sh` into `public/roll-image-parser/` |
| `../src/scan/` | Reading the scan (`tiff.ts`, `iiif.ts`), driving the parser (`rollImageParser.ts`), the worker (`analyseScan.ts`), the copy (`scanCopy.ts`) |
| `../src/copy/RollCopyDialog.tsx` | Add Roll Copy: a TIFF, or the URL of an IIIF image service, analysed on Save |

```
source emsdk/emsdk_env.sh
parser/build.sh
```

Neither the parser's source nor the build is committed: the parser is
licensed CC BY-NC-SA 4.0, the desk MIT. The deploy workflow builds it
(Emscripten 7.0.5) and serves it beside the desk, with its licence.

## Inputs

| Source | Requirement |
|---|---|
| TIFF | Uncompressed, 8 bits a sample, RGB or grey, in strips (as Stanford's). Read slice by slice from the file, never held whole |
| IIIF | Tiles at full size (scale factor 1). PNG where the server renders tiles (level 1/2); a JPEG blurs hole edges across the threshold |
| Resolution | 300 dpi along and across, which the parser assumes |

## Checked on

Stanford's `gg384dv5303` (red Welte, 4096×164,167 px), against the native
`tiff2holes -r` on the TIFF:

| Run | Holes matched | Chains matched (linked-rolls) | Max Δ chain | Time | Memory |
|---|---|---|---|---|---|
| Native `tiff2holes` | reference | reference | – | 7.5 s | |
| WASM, TIFF, Node | 11,516 / 11,516, identical | 2,262 / 2,262 | 0 mm | 18 s | 0.8 GB |
| WASM, TIFF, Add Roll Copy in Chromium | identical | 2,262 / 2,262 | 0 mm | 26 s | |
| WASM, IIIF PNG tiles, Add Roll Copy in Chromium | | | | 61 s | |
| WASM, IIIF PNG tiles, Chromium worker | 11,516 / 11,516 | 2,262 / 2,262 | 0.08 mm | 115 s* | |
| WASM, IIIF JPEG tiles, Chromium worker | 9,601 / 11,516; 1,936 bad holes (12) | 2,260 / 2,262 | 0.25 mm | 54 s* | |

\* before the margins were filled row by row, which took the analysis
itself from 32 s to 10 s.

JSON against the parser's own ATON of the same run: every hole, set-aside
hole and tear agrees; the copies' chains are identical. The punch diameter
differs (1.83 mm against 1.87 mm), as the ATON rounds circularity to two
places.
