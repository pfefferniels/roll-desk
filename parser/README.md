# roll-image-parser in the browser

The desk finds the holes in a scan itself, rather than being handed an
analysis file.
[roll-image-parser](https://github.com/pfefferniels/roll-image-parser) is
compiled to WebAssembly and runs in a worker, fed the scan's green channel
a row at a time. It returns the analysis as JSON, which linked-rolls'
`readFromHoleAnalysis` reads as a copy.

```
TIFF (File) ───────────────────────────────┐
MRS, MRSC, CIS (File) ─► put on 300 dpi ───┼─► worker: green channel, in bands ─► parser (WASM) ─► HoleAnalysis (JSON) ─► readFromHoleAnalysis
IIIF service ──────────────────────────────┘
   ├─ the TIFF the library offers beside it, by HTTP ranges
   └─ else its tiles at full size
```

| File | Content |
|---|---|
| `build.sh` | Fetches the parser at a fixed commit and runs its `wasm/build.sh` into `public/roll-image-parser/` |
| `../src/scan/` | Reading the scan (`tiff.ts`, `iiif.ts`, `mrs.ts`, `cis.ts`), driving the parser (`rollImageParser.ts`), the worker (`analyseScan.ts`), the copy (`scanCopy.ts`) |
| `../src/copy/RollCopyDialog.tsx` | Add Roll Copy: a scan file, or the URL of an IIIF image service, analysed on Save |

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
| IIIF, as a file | Where the manifest of the object offers a TIFF of the scan (`rendering`; Stanford's offer the green channel), that file is read instead of the tiles: the scanner's own pixels, half the bytes, nothing for the server to render or the desk to decode. The server must send byte ranges and allow the desk to ask (CORS). The file is taken only if it has the size of the service's image and shows what two bands of its tiles show, so that a file lying mirrored is not read. Stanford is the one library whose manifest is found from the address of the image service |
| IIIF, as tiles | Otherwise: tiles at full size (scale factor 1). PNG where the server renders tiles (level 1/2); a JPEG blurs hole edges across the threshold |
| MRS | The transmitted-light `.mrs` of the Berner Fachhochschule's scanner. Measured by the roll type its trailer names, or without one by the tracks of the system chosen in the dialog |
| MRSC | The same scanner's `.mrsc`, in reflected light and colour; its green is read. It names no roll type, so it is measured by the system chosen. Dropped together with its `.mrs`, the `.mrs` is read: there a hole is plainly a hole |
| CIS | The rollscanners group's `.CIS`, header of 2002 or 2003; the holes channel. Leader first and bass on the left, or said otherwise in the dialog |
| Resolution | 300 dpi along and across, which the parser assumes. An MRS, MRSC or CIS scan is put on that grid first |

## Scanner files

`mrs.ts` and `cis.ts` are ports of
[rollscan2image](https://github.com/pfefferniels/rollscan2image)'s
`mrs2roll.py` and `cis2roll.py`, which give the reasons: the scan is
resampled to square pixels of 300 dpi and the paper centred on 4096
columns.

| | MRS | CIS |
|---|---|---|
| Scale across | Measured: the roll's own tracker grid (comb fit) against the track pitch of the trailer | The header's dpi |
| Scale along | 0.2 mm a line | The header's lines per inch, by the encoder division |
| Besides | The camera's cubic distortion across the roll is undone | Speckles dropped (3×3 opening), the scanner bed painted out |
| Left out | Skew, which the Python tools report and do not correct | The same, and the pitch check |

An `.mrsc` goes the way of the `.mrs`, after one step of its own: its
holes are told from its paper. Nothing in the file says how bright
either is, and `mrs2roll.py` leaves that to two thresholds given by
hand, so both are measured on the scan.

| Step | How |
|---|---|
| Edges of the paper | Where the median brightness of a column steps most, and at the other end the other way |
| Paper | A parabola fitted to the paper's brightness across the roll, as the scanner's own correction is one: the camera sees less light towards the ends of its line |
| What lies behind it | By how much the margins beside the paper differ from that parabola; a hole shows the same |
| Each pixel | Placed between the two, 0 the paper and 255 what lies behind it; after the resampling, halfway is the edge of a hole |
| Track pitch | That of the system: the scanner's own for the red Welte (315.5 mm over 99 tracks), nine to the inch for T98 and Licensee |

Checked against the Python tools, pixel for pixel:

| Scans | Result |
|---|---|
| Synthetic `.mrs` (three: with and without a measurable distortion) | identical to `mrs2roll.py` |
| Synthetic `.CIS` (both headers, bi-colour, twin, turned, mirrored, shrunk either way) | identical to `cis2roll.py`, but for the last line of a punch that ends on one of its blocks of 4000 rows: its opening looks one line beyond a block where it needs two, which is put right here |
| `WR0225_02` (`.mrs`, red Welte, 2048×44,000 px to 4096×103,937) | identical |
| Twelve `.CIS` of [PlaySK](https://github.com/nai-kon/PlaySK-Piano-Roll-Reader) (Welte Licensee rolls and its test scans: both headers, bi-colour, twin, turned, mirrored, stretched up to tenfold along) | identical to `cis2roll.py` with two lines beyond a block |

In Chromium, Add Roll Copy reads `WR0225_02.mrs` in 15 s and a Welte
Licensee `.CIS` scanned from the end (3648×153,921 px) in 23 s.

No `.mrsc` was at hand, so that way is checked on two made from
`WR0225_02.mrs`: 2098 pixels of colour to a line, the paper 1371 wide,
the scanner's brightness curve, green and red recorded 9 and 18 lines
after blue, as rollscan2image's notes describe the real one. How bright
paper and backing are is assumed. The holes the parser then finds,
against those of the `.mrs` itself (10,448):

| `.mrsc` made with | Holes | Matched | Place of a hole, sd | Track separation |
|---|---|---|---|---|
| paper 42 % as bright as the backing in green, noise of 1.5 levels | 10,456 | 10,447 | 0.6 px along, 0.3 px across | 37.655 px against 37.661 |
| paper 70 %, noise of 3 levels, a shadow along one edge of every hole | 10,456 | 10,439 | 0.5 px along, 0.5 px across | 37.675 px |

In Chromium the second is added in 18 s. What a real `.mrsc` shows in a
hole, on tape or at the leader is not checked by this.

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
| WASM, IIIF PNG tiles, Chromium worker† | | | | ≈ 51 s | |
| WASM, IIIF as the green TIFF, Chromium worker† | the JSON of WASM on the TIFF as a file | | | 28 s | |

\* before the margins were filled row by row, which took the analysis
itself from 32 s to 10 s.

† on another machine and line than the rows above, and with the parser
searching rows a word at a time, which takes the analysis itself to 2 s.
Of the tiles, 146 of 161 bands were read in 45 s and the rest reckoned.

JSON against the parser's own ATON of the same run: every hole, set-aside
hole and tear agrees; the copies' chains are identical. The punch diameter
differs (1.83 mm against 1.87 mm), as the ATON rounds circularity to two
places.
