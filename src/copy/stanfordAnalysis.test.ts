import { describe, expect, it } from 'vitest'
import { holeAnalysisOfAton } from 'linked-rolls'
import { withoutMidiFiles } from './stanfordAnalysis'

const hole = (row: number) => `
@@BEGIN: HOLE
@ORIGIN_ROW:	${row}px
@ORIGIN_COL:	237px
@WIDTH_ROW:	55px
@WIDTH_COL:	25px
@CENTROID_ROW:	${row + 27}px
@CENTROID_COL:	249.25px
@AREA:		1158px
@PERIMETER:	144.777px
@CIRCULARITY:	0.69
@NOTE_ATTACK:	${row}px
@OFF_TIME:	${row + 55}px
@TRACKER_HOLE:	7
@@END: HOLE
`

/** The MIDI files as Stanford's analyses of 2019 carry them: closed, but not opened as blocks. */
const midiFiles = `
@@BEGIN: MIDIFILES

@MIDIFILE:
"MThd"
4'6
v0	ff 2f v0

@@END: MIDIFILE

@BEGIN:	HOLE_MIDIFILE:
"MThd"
4'6
v0	ff 2f v0

@@END:	HOLE_MIDIFILE

@@END: MIDIFILES
`

const analysis = (between: string) => `
@@BEGIN: ROLLINFO
@DRUID:			ng103jj1150
@LENGTH_DPI:		300.25ppi
@IMAGE_WIDTH:		4096px
@IMAGE_LENGTH:		198600px
@ROLL_WIDTH:		3897.24px
@HARD_MARGIN_BASS:	37px
@HARD_MARGIN_TREBLE:	147px
@HOLE_SEPARATION:	37.7474px

@@BEGIN: HOLES
${hole(7679)}${hole(7800)}
@@END: HOLES
${between}
@@BEGIN: DEBUGGING
@@END: DEBUGGING

@@END: ROLLINFO
`

describe('an analysis as Stanford offers it beside a scan', () => {
    it('is given up by the reader for the MIDI files it carries', () => {
        expect(() => holeAnalysisOfAton(analysis(midiFiles))).toThrow()
    })

    it('is read once the MIDI files are left out', () => {
        const read = holeAnalysisOfAton(withoutMidiFiles(analysis(midiFiles)))
        expect(read.druid).toBe('ng103jj1150')
        expect(read.holes.map(hole => hole.row)).toEqual([7679, 7800])
    })

    it('keeps what follows the MIDI files', () => {
        expect(withoutMidiFiles(analysis(midiFiles))).toContain('@@BEGIN: DEBUGGING')
    })

    it('is left as it came where it carries none, or never closes them', () => {
        expect(withoutMidiFiles(analysis(''))).toBe(analysis(''))
        const open = analysis(midiFiles).replace('@@END: MIDIFILES', '')
        expect(withoutMidiFiles(open)).toBe(open)
    })

    it('is told from its line ends either way', () => {
        const dos = analysis(midiFiles).replace(/\n/g, '\r\n')
        expect(holeAnalysisOfAton(withoutMidiFiles(dos)).holes).toHaveLength(2)
    })
})
