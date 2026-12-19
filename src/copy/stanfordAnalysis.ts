const opensMidiFiles = /^@@BEGIN:\s*MIDIFILES\s*$/
const closesMidiFiles = /^@@END:\s*MIDIFILES\s*$/

/**
 * An analysis of Stanford's as the reader can take it. The analyses the
 * library offers beside its scans (`…-analysis.txt.bz2`, written in
 * 2019) carry the roll as two MIDI files as well, in blocks that are
 * closed without having been opened (`@MIDIFILE:` … `@@END: MIDIFILE`),
 * and the reader gives a file up at the first block that does not close
 * as it opened. A copy is read from the holes alone, so the MIDI files
 * are left out before the file is read. A file without them, or one
 * that never closes them, is returned as it came.
 */
export const withoutMidiFiles = (aton: string): string => {
    const lines = aton.split('\n')
    const from = lines.findIndex(line => opensMidiFiles.test(line))
    if (from < 0) return aton
    const to = lines.findIndex((line, at) => at > from && closesMidiFiles.test(line))
    if (to < 0) return aton
    return [...lines.slice(0, from), ...lines.slice(to + 1)].join('\n')
}
