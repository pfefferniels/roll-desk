import { ExpandLess, ExpandMore } from "@mui/icons-material";
import { Alert, Box, Button, CircularProgress, DialogTitle, DialogContent, Dialog, DialogActions, FormControl, InputLabel, LinearProgress, MenuItem, Select, TextField, Typography, Stack, ToggleButton, ToggleButtonGroup } from "@mui/material";
import { useContext, useEffect, useRef, useState } from "react";
import { AnalysedBox, addCopy, alignCopy, alignmentFor, assignObject, clearSource, createVersion, EditionOp, KeeperAssignment, Millimeters, mm, nameCopy, ObjectAssumption, PaperSpeed, paperSpeedOfSpencerAnn, pixelsPerInch, readFromPhillipsEroll, readFromSpencerBar, readFromStanfordAton, readSpencerAnn, Edition, RollCopy, Seconds, SourceKind, sourceLabels, stateSource, systemOf, TrackerBar, welteLicensee, welteT100 } from "linked-rolls";
import { paperAt, WELTE_SPOOL } from "welte-mignon-emulator";
import { EditionContext } from "../edition/EditionContext";
import { useSnackbar } from "../desk/SnackbarContext";
import { standingAsSentence, standingOf } from "./alignmentStanding";
import { v4 } from "uuid";
import { noSpeed, PaperSpeedFields, paperSpeedOf, SpeedInput, speedInputOf, SystemSelect } from "./ProductionFields";
import { featureSourceOf, noSource, SourceFields, SourceInput, sourceInputOf } from "./SourceFields";
import { ReservationList } from "../accounts/Reservations";
import { CarriedVersions } from "./CarriedVersions";
import { assumedResolution } from "../facsimile/scanResolution";
import { isScanFile, progressLabel, readScan, scanFileOf, scanKindOf, scanSourceOf } from "../scan/scanCopy";
import type { CisOrientation } from "../scan/cis";
import type { AnalysisProgress } from "../scan/rollImageParser";
import { HoleStream } from "../scan/HoleStream";
import { FileDrop } from "./FileDrop";
import { withoutMidiFiles } from "./stanfordAnalysis";

interface RollCopyDialogProps {
    open: boolean
    copy?: RollCopy
    onClose: () => void
    onDone?: (copyId: string) => void
}

/** A speed the upload suggests, and where it comes from. */
interface Suggestion {
    speed: PaperSpeed
    source: string
}

export const isRollFile = (file: File) =>
    file.name.endsWith('.bar') || file.name.endsWith('.txt') || file.name.endsWith('.mid')
const isAnnFile = (file: File) => file.name.endsWith('.ann')

/**
 * Where the paper had run after so many seconds on a roll reader,
 * which is what a Phillips e-roll times its perforations by. The
 * take-up spool accelerates the paper as it fills, after Gottschewski;
 * a copy cut for another system winds on a spool whose constants
 * nobody has measured, so its places come out to scale and aligning it
 * against another copy says by how much.
 */
export const placeOnPaper = (elapsed: Seconds): Millimeters => mm(paperAt(WELTE_SPOOL, elapsed) * 10)

/**
 * How the seconds of an e-roll are put onto the paper. A pneumatic
 * reader such as Phillips's times the perforations as they pass on a
 * take-up spool, which accelerates; an e-roll written from a scan, as
 * those of the Hochschule der Künste Bern are, runs at one speed from
 * end to end. Read on the wrong one, a roll comes out bent against every
 * other copy, and an alignment finds a tenth of its notes.
 */
export type Placement = 'spool' | 'constant'

export const placementLabels: Record<Placement, string> = {
    spool: 'A roll reader: the paper accelerates on the spool',
    constant: 'A scan: the paper runs at one speed'
}

/** An e-roll read as a copy, its seconds put onto the paper one way or the other. */
export const readEroll = (bytes: ArrayBuffer, system: TrackerBar, placement: Placement): RollCopy =>
    readFromPhillipsEroll(bytes, { system, ...(placement === 'spool' && { placeAt: placeOnPaper }) })

/**
 * Which way an e-roll lies better on the edition's reference copy, with
 * how many of its notes each way finds there. Nothing where there is no
 * copy to try it against, or where neither way finds one.
 */
export const suggestedPlacement = (
    bytes: ArrayBuffer,
    system: TrackerBar,
    edition: Edition
): { placement: Placement, matched: Record<Placement, number> } | undefined => {
    const matchedBy = (placement: Placement): number => {
        try {
            return alignmentFor(edition, readEroll(bytes, system, placement))?.matched ?? 0
        } catch {
            return 0
        }
    }
    const matched = { spool: matchedBy('spool'), constant: matchedBy('constant') }
    if (matched.spool === 0 && matched.constant === 0) return undefined
    return { placement: matched.constant > matched.spool ? 'constant' : 'spool', matched }
}

/**
 * Puts a copy read from a file into the edition, with a version of its
 * own, named and aligned with the reference copy straight away, which
 * leaves it as it was read where it is the first copy or shares no
 * notes. The copy is taken afresh every time the operation runs: under
 * React's strict mode the reducer runs it twice, and what the first run
 * put into the edition is frozen there.
 */
export const addingCopy = (rollCopy: RollCopy, siglum: string): EditionOp => draft => {
    const copy = structuredClone(rollCopy)
    createVersion(copy)(draft)
    nameCopy(copy.id, siglum)(draft)
    alignCopy(copy.id)(draft)
}

/**
 * The speed the upload suggests: the tempo in the .ann beside a Spencer
 * file, which is the tempo printed on the roll. Nothing else is suggested.
 * A speed stated for a copy sets where its versions start when they are
 * played, so the speed the literature documents for a system is not
 * written onto a copy whose label states none: the red rolls carry no
 * tempo, and the emulation runs them on a spool calibrated for the system.
 */
const suggestedSpeed = async (files: File[]): Promise<Suggestion | undefined> => {
    const ann = files.find(isAnnFile)
    if (!ann) return undefined
    const speed = paperSpeedOfSpencerAnn(readSpencerAnn(await ann.text()))
    return speed && { speed, source: `the roll tempo in ${ann.name}` }
}

/** A speed taken over from a suggestion, with the suggestion's source as the reason for believing it. */
const adopted = (suggestion: Suggestion): ObjectAssumption<PaperSpeed> => ({
    ...suggestion.speed,
    '@annotation': {
        id: v4(),
        belief: {
            type: 'belief',
            id: v4(),
            certainty: 'likely',
            reasons: [{ type: 'beliefAdoption', note: suggestion.source }]
        }
    }
})

/** Where a new copy is read from: a file, a scan on an image service, or nothing at all. */
export type ReadMode = 'file' | 'iiif' | 'none'

const readModeLabels: Record<ReadMode, string> = {
    file: 'File',
    iiif: 'IIIF scan',
    none: 'No file'
}

/**
 * The kind of source a new copy is prefilled with until the editor
 * states one: a hole analysis where its holes come from a scan or from
 * a list somebody measured on one, a recording where it has no file.
 * An e-roll says for itself how it was read, so nothing is prefilled.
 */
export const prefilledSourceKind = (mode: ReadMode, files: readonly File[], url: string): SourceKind | '' => {
    if (mode === 'none') return 'recording'
    if (mode === 'iiif') return url.trim() ? 'analysis' : ''
    const read = files.find(isRollFile) ?? files.find(isScanFile)
    return read && !read.name.endsWith('.mid') ? 'analysis' : ''
}

type ScanResolution = RollCopy['measurements']['scanResolution']

/** The resolution stated along the roll, keeping any belief the measurement carries. */
export const statedResolution = (text: string, before?: ScanResolution): ScanResolution => {
    const value = Number(text)
    if (!Number.isFinite(value) || value <= 0) return undefined
    if (before?.value === value) return before
    return { ...before, value: pixelsPerInch(value), unit: 'px/in' }
}

/** A heading over a group of fields. */
const Section = ({ title }: { title: string }) => (
    <Typography variant='overline' color='text.secondary' sx={{ lineHeight: 1.5 }}>{title}</Typography>
)

/** The operations applied as one, so that undoing takes them back together. */
const together = (...ops: EditionOp[]): EditionOp => draft => ops.forEach(op => op(draft))

export const RollCopyDialog = ({ open, copy, onClose, onDone }: RollCopyDialogProps) => {
    const { edition, apply } = useContext(EditionContext)
    // A copy is read by the bar it was cut for; naming none, it is read by the T-100.
    const editionBar = welteT100
    const [files, setFiles] = useState<File[]>([]);
    const [keeper, setKeeper] = useState('')
    const [keeperAuthority, setKeeperAuthority] = useState('')
    const [copySiglum, setCopySiglum] = useState('')
    const [resolutionText, setResolutionText] = useState('')
    const [system, setSystem] = useState<TrackerBar>(editionBar)
    const [speed, setSpeed] = useState<SpeedInput>(noSpeed)
    const [speedTyped, setSpeedTyped] = useState(false)
    const [suggestion, setSuggestion] = useState<Suggestion>()
    const [source, setSource] = useState<SourceInput>(noSource)
    const [sourceTyped, setSourceTyped] = useState(false)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState<string>()
    const [placement, setPlacement] = useState<Placement>('spool')
    const [placementChosen, setPlacementChosen] = useState(false)
    const [tried, setTried] = useState<{ file: File, found: ReturnType<typeof suggestedPlacement> }>()
    const [mode, setMode] = useState<ReadMode>('file')
    const [scanUrl, setScanUrl] = useState('')
    const [sourceShown, setSourceShown] = useState(false)
    // Which way a CIS scan was made, where not leader first with the bass on the left.
    const [orientation, setOrientation] = useState<CisOrientation>({})
    const [progress, setProgress] = useState<AnalysisProgress>()
    // The holes found while a scan is read, and how far it is read.
    const [stream, setStream] = useState<{ holes: readonly AnalysedBox[], read: number, cols: number }>()
    // Stops an analysis of a scan still running when the dialog is left.
    const analysis = useRef<AbortController>(undefined)
    const { setMessage } = useSnackbar()

    useEffect(() => {
        if (!copy) return
        setKeeper(copy.keeper?.name ?? '')
        setKeeperAuthority(copy.keeper?.sameAs[0] ?? '')
        setCopySiglum(copy.siglum ?? '')
        setResolutionText(String(copy.measurements.scanResolution?.value ?? ''))
        setSource(sourceInputOf(copy.readFrom))
    }, [copy])

    useEffect(() => {
        if (!open) {
            setFiles([])
            setKeeper(copy?.keeper?.name ?? '')
            setKeeperAuthority(copy?.keeper?.sameAs[0] ?? '')
            setCopySiglum(copy?.siglum ?? '')
            setResolutionText(String(copy?.measurements.scanResolution?.value ?? ''))
            setSystem(editionBar)
            setSpeed(noSpeed)
            setSpeedTyped(false)
            setSuggestion(undefined)
            setSource(sourceInputOf(copy?.readFrom))
            setSourceTyped(false)
            setError(undefined)
            setLoading(false)
            setPlacement('spool')
            setPlacementChosen(false)
            setTried(undefined)
            setMode('file')
            setScanUrl('')
            setSourceShown(false)
            setOrientation({})
            setProgress(undefined)
            setStream(undefined)
            analysis.current?.abort()
        }
    }, [open, copy, editionBar])

    useEffect(() => {
        let stale = false
        suggestedSpeed(mode === 'file' ? files : [])
            .then(found => {
                if (stale) return
                setSuggestion(found)
                if (!speedTyped) setSpeed(found ? speedInputOf(found.speed) : noSpeed)
            })
            // A speed that cannot be read leaves the field as the user typed it.
            .catch((error: unknown) => console.warn('No speed could be suggested:', error))
        return () => { stale = true }
    }, [files, mode, speedTyped])

    // Only what the chosen way of reading gives counts.
    const chosen = mode === 'file' ? files : []
    const url = mode === 'iiif' ? scanUrl.trim() : ''
    const rollFile = chosen.find(isRollFile)
    const scanFile = scanFileOf(chosen)
    const erollFile = rollFile?.name.endsWith('.mid') ? rollFile : undefined

    // An e-roll is tried both ways against the reference copy, and the
    // way that finds more of its notes there is prefilled, unless the
    // editor has chosen.
    useEffect(() => {
        if (!erollFile || !edition) return
        let stale = false
        erollFile.arrayBuffer()
            .then(bytes => {
                if (stale) return
                const found = suggestedPlacement(bytes, system, edition)
                setTried({ file: erollFile, found })
                if (found && !placementChosen) setPlacement(found.placement)
            })
            .catch((error: unknown) => console.warn('The e-roll could not be tried against the reference copy:', error))
        return () => { stale = true }
    }, [erollFile, edition, system, placementChosen])

    // The source as the editor stated it, or as the way of reading prefills it.
    const shownSource: SourceInput = copy || sourceTyped
        ? source
        : { ...source, kind: prefilledSourceKind(mode, files, scanUrl) }
    const sourceOpen = Boolean(copy) || mode === 'none' || sourceShown

    const placementHint = !erollFile || tried?.file !== erollFile
        ? undefined
        : tried.found
            ? `Notes matched on the reference copy: reader ${tried.found.matched.spool}, scan ${tried.found.matched.constant}.`
            : 'Nothing to compare with yet; Phillips\u2019s e-rolls come from a roll reader.'

    /**
     * The keeper as typed, or nothing where no name is given. A belief the
     * keeper carries stays on it, since it is cleared where it is read, in
     * the copy's account.
     */
    const keeperStated = (held?: KeeperAssignment): KeeperAssignment | undefined => {
        const name = keeper.trim()
        if (!name) return undefined
        const annotation = held?.['@annotation']
        return {
            name,
            sameAs: keeperAuthority.trim() ? [keeperAuthority.trim()] : [],
            ...(annotation && { '@annotation': annotation })
        }
    }

    /** The speed as typed, taken over with its reason where it came from a suggestion. */
    const speedStated = (): ObjectAssumption<PaperSpeed> | undefined => {
        const paperSpeed = paperSpeedOf(speed)
        if (!paperSpeed) return undefined
        return !speedTyped && suggestion ? adopted(suggestion) : assignObject(paperSpeed)
    }

    const resolution = statedResolution(resolutionText, copy?.measurements.scanResolution)
    const invalidResolution = resolutionText.trim() !== '' && !resolution

    const handleUpload = async () => {
        if (!edition || invalidResolution) return

        // A copy already in the edition is described again without
        // reading its file in again.
        if (copy) {
            const stated = featureSourceOf(shownSource, copy.readFrom)
            const keeperOfCopy = keeperStated(copy.keeper)
            apply(together(
                stated ? stateSource(copy.id, stated) : clearSource(copy.id),
                nameCopy(copy.id, copySiglum),
                draft => {
                    const edited = draft.copies.find(candidate => candidate.id === copy.id)
                    if (!edited) return
                    if (keeperOfCopy) edited.keeper = keeperOfCopy
                    else delete edited.keeper
                    if (resolution) edited.measurements.scanResolution = resolution
                    else delete edited.measurements.scanResolution
                }
            ))
            onDone?.(copy.id)
            onClose()
            return
        }

        // A copy nobody can reach, known only from a recording, has no
        // file to read and no version of its own; what it carries is stated.
        if (mode === 'none') {
            const stated = featureSourceOf(shownSource)
            if (!stated) {
                setError('Please state the source of a copy known without a file.')
                return
            }
            const speedOfCopy = speedStated()
            const keeperOfCopy = keeperStated()
            const known: RollCopy = {
                type: 'RollCopy',
                id: v4(),
                measurements: {},
                conditions: [],
                modifications: [],
                production: { system: systemOf(system), ...(speedOfCopy && { speed: speedOfCopy }) },
                readFrom: stated,
                ...(keeperOfCopy && { keeper: keeperOfCopy })
            }
            // Taken afresh every time the operation runs, as `addingCopy` does.
            apply(draft => together(addCopy(structuredClone(known)), nameCopy(known.id, copySiglum))(draft))
            onDone?.(known.id)
            onClose()
            return
        }

        if (mode === 'file' && !rollFile && !scanFile) {
            setError('Please choose a scan (.tif, .mrs, .mrsc, .cis), an analysis (.txt), a Spencer e-roll (.bar) or an e-roll (.mid).')
            return
        }
        if (mode === 'iiif' && !url) {
            setError('Please give the address of the scan\u2019s IIIF image service.')
            return
        }

        setError(undefined)
        setLoading(true)

        try {
            let rollCopy: RollCopy

            if (!rollFile) {
                // A scan, whose holes the desk finds itself.
                analysis.current = new AbortController()
                // Said at once: until the first rows are read the scan is only
                // being found, which takes a while on a slow line, and the
                // form would stand there as if nothing had been asked.
                setProgress({ stage: 'opening' })
                // Grows as the holes are found; the stream draws it as it stands.
                const streamed: AnalysedBox[] = []
                rollCopy = await readScan(
                    scanFile ? scanSourceOf(scanFile, orientation) : { kind: 'iiif', url },
                    system,
                    found => {
                        if (found.stage === 'reading') {
                            streamed.push(...found.holes)
                            setStream({ holes: streamed, read: found.rows, cols: found.cols })
                        }
                        setProgress(found)
                    },
                    analysis.current.signal
                )
            }
            else if (rollFile.name.endsWith('.bar')) {
                rollCopy = readFromSpencerBar(await rollFile.arrayBuffer(), { system });
            }
            else if (rollFile.name.endsWith('.txt')) {
                rollCopy = readFromStanfordAton(withoutMidiFiles(await rollFile.text()), { system });
            }
            else if (rollFile.name.endsWith('.mid')) {
                rollCopy = readEroll(await rollFile.arrayBuffer(), system, placement);
                // The reader says of every e-roll that Phillips read it on
                // his roll reader. One written from a scan is not his.
                if (placement === 'constant') delete rollCopy.readFrom
            }
            else {
                throw new Error('Expected a Stanford analysis (.txt), a Spencer e-roll (.bar) or an e-roll as MIDI (.mid).')
            }

            const speedOfCopy = speedStated()
            if (speedOfCopy) rollCopy.production = { ...rollCopy.production, speed: speedOfCopy }

            const keeperOfCopy = keeperStated()
            if (keeperOfCopy) rollCopy.keeper = keeperOfCopy

            // A reader that knows how it read the roll says so itself;
            // the dialog only overrides that where the editor stated one,
            // and keeps who read it.
            const stated = featureSourceOf(shownSource, rollCopy.readFrom) ?? rollCopy.readFrom
            if (stated) rollCopy.readFrom = stated

            // How the copy will lie on the reference copy is said once it is
            // in, so that a copy read off its tracks or on the wrong clock is
            // noticed here and not when its readings are collated.
            const named: RollCopy = { ...rollCopy, ...(copySiglum.trim() && { siglum: copySiglum.trim() }) }
            const standing = standingOf(edition, named, alignmentFor(edition, rollCopy))

            apply(addingCopy(rollCopy, copySiglum))
            if (standing) setMessage(standingAsSentence(standing))
            onDone?.(rollCopy.id)
            onClose()
        } catch (e) {
            if (e instanceof DOMException && e.name === 'AbortError') return
            setError(e instanceof Error ? e.message : 'Failed to parse the uploaded file.')
        } finally {
            setLoading(false)
            setProgress(undefined)
            setStream(undefined)
        }
    };

    const speedHint = speedTyped
        ? undefined
        : suggestion
            ? `From ${suggestion.source}.`
            : system.id !== editionBar.id
                ? 'Another system: state the tempo its label gives.'
                : undefined

    const close = () => {
        analysis.current?.abort()
        onClose()
    }

    return (
        <Dialog open={open} onClose={close} maxWidth='sm' fullWidth>
            <DialogTitle>{copy ? 'Edit Roll Copy' : 'Add Roll Copy'}</DialogTitle>
            <DialogContent>
                {progress ? (
                    // While a scan is analysed, the holes found take the place of the form.
                    <Stack spacing={1.5} sx={{ pt: 1 }}>
                        {stream && (
                            <HoleStream holes={stream.holes} read={stream.read} cols={stream.cols} whole={progress.stage === 'analysing'} />
                        )}
                        <LinearProgress
                            variant={progress.stage === 'reading' ? 'determinate' : 'indeterminate'}
                            value={progress.stage === 'reading' ? 100 * progress.rows / Math.max(progress.of, 1) : undefined}
                        />
                        <Typography variant='caption' color='text.secondary'>{progressLabel(progress)}</Typography>
                    </Stack>
                ) : (
                    <Stack spacing={2} sx={{ pt: 1 }}>
                        {error && <Alert severity="error">{error}</Alert>}

                        {!copy && (
                            <Stack spacing={1}>
                                <ToggleButtonGroup
                                    exclusive
                                    fullWidth
                                    size='small'
                                    value={mode}
                                    onChange={(_, next: ReadMode | null) => {
                                        if (next) setMode(next)
                                        setError(undefined)
                                    }}
                                >
                                    {(Object.keys(readModeLabels) as ReadMode[]).map(way => (
                                        <ToggleButton key={way} value={way}>{readModeLabels[way]}</ToggleButton>
                                    ))}
                                </ToggleButtonGroup>
                                {mode === 'file' && (
                                    <FileDrop
                                        files={files}
                                        accept='.tif,.tiff,.mrs,.mrsc,.cis,.txt,.bar,.ann,.mid'
                                        hint='.tif, .mrs, .mrsc or .cis scan · .txt analysis · .bar with .ann · .mid'
                                        onChange={chosenFiles => {
                                            setFiles(chosenFiles)
                                            // Spencer's Welte e-rolls are Licensee rolls
                                            if (chosenFiles.some(file => file.name.endsWith('.bar'))) setSystem(welteLicensee)
                                        }}
                                    />
                                )}
                                {mode === 'iiif' && (
                                    <TextField
                                        size='small'
                                        value={scanUrl}
                                        onChange={e => setScanUrl(e.target.value)}
                                        placeholder='e. g. https://stacks.stanford.edu/image/iiif/…/info.json'
                                        label='Image service of the scan'
                                    />
                                )}
                                {mode === 'none' && (
                                    <Typography variant='caption' color='text.secondary'>
                                        Known only from a recording: state its source.
                                    </Typography>
                                )}
                                {(scanFile || url) && (
                                    <Typography variant='caption' color='text.secondary'>
                                        Analysed in the browser by roll-image-parser (CC BY-NC-SA 4.0), in 1–2 min.
                                    </Typography>
                                )}
                                {scanFile && scanKindOf(scanFile) === 'cis' && (
                                    <ToggleButtonGroup
                                        fullWidth
                                        size='small'
                                        value={(['fromEnd', 'bassOnRight'] as const).filter(way => orientation[way])}
                                        onChange={(_, ways: (keyof CisOrientation)[]) => setOrientation({
                                            fromEnd: ways.includes('fromEnd'),
                                            bassOnRight: ways.includes('bassOnRight')
                                        })}
                                    >
                                        <ToggleButton value='fromEnd'>Scanned from the end</ToggleButton>
                                        <ToggleButton value='bassOnRight'>Bass on the right</ToggleButton>
                                    </ToggleButtonGroup>
                                )}
                                {erollFile && (
                                    <>
                                        <FormControl size='small' fullWidth>
                                            <InputLabel id='eroll-placement'>The e-roll was written from</InputLabel>
                                            <Select
                                                labelId='eroll-placement'
                                                label='The e-roll was written from'
                                                value={placement}
                                                onChange={event => {
                                                    setPlacement(event.target.value)
                                                    setPlacementChosen(true)
                                                }}
                                            >
                                                {(Object.keys(placementLabels) as Placement[]).map(way => (
                                                    <MenuItem key={way} value={way}>{placementLabels[way]}</MenuItem>
                                                ))}
                                            </Select>
                                        </FormControl>
                                        {placementHint && (
                                            <Typography variant='caption' color='text.secondary'>{placementHint}</Typography>
                                        )}
                                    </>
                                )}
                            </Stack>
                        )}

                        <Stack spacing={1}>
                            <Section title='Copy' />
                            <Stack direction='row' spacing={1}>
                                <TextField
                                    size='small'
                                    value={copySiglum}
                                    onChange={e => setCopySiglum(e.target.value)}
                                    placeholder='e. g. W1'
                                    label='Siglum'
                                    sx={{ width: 120, flexShrink: 0 }}
                                />
                                <TextField
                                    size='small'
                                    value={keeper}
                                    onChange={e => setKeeper(e.target.value)}
                                    placeholder='e. g. Stanford University Libraries'
                                    label='Holding institution'
                                    fullWidth
                                />
                            </Stack>
                            <TextField
                                size='small'
                                value={keeperAuthority}
                                onChange={e => setKeeperAuthority(e.target.value)}
                                placeholder='e. g. https://d-nb.info/gnd/…'
                                label='Authority record of the institution (GND, Wikidata, ISIL)'
                            />
                            {copy && (
                                <TextField
                                    size='small'
                                    label='Scan resolution (px/in)'
                                    value={resolutionText}
                                    onChange={event => setResolutionText(event.target.value)}
                                    slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                                    error={invalidResolution}
                                    helperText={invalidResolution
                                        ? 'Enter a number greater than zero or leave the field blank.'
                                        : `Along the roll. Leave blank to use ${assumedResolution} px/in.`}
                                />
                            )}
                        </Stack>

                        {!copy && (
                            <Stack spacing={1}>
                                <Section title='Production' />
                                <Stack direction='row' spacing={1}>
                                    <Box sx={{ flex: 3 }}>
                                        <SystemSelect value={system} onChange={setSystem} />
                                    </Box>
                                    <Box sx={{ flex: 2 }}>
                                        <PaperSpeedFields
                                            value={speed}
                                            onChange={input => {
                                                setSpeed(input)
                                                setSpeedTyped(true)
                                            }}
                                        />
                                    </Box>
                                </Stack>
                                {speedHint && (
                                    <Typography variant='caption' color='text.secondary'>{speedHint}</Typography>
                                )}
                            </Stack>
                        )}

                        <Stack spacing={1}>
                            {copy || mode === 'none'
                                ? <Section title='Source of the features' />
                                : (
                                    <Button
                                        size='small'
                                        color='inherit'
                                        onClick={() => setSourceShown(shown => !shown)}
                                        endIcon={sourceOpen ? <ExpandLess /> : <ExpandMore />}
                                        sx={{ alignSelf: 'flex-start', color: 'text.secondary', px: 0 }}
                                    >
                                        Source of the features: {shownSource.kind ? sourceLabels[shownSource.kind] : 'not stated'}
                                    </Button>
                                )}
                            {sourceOpen && (
                                <SourceFields
                                    value={shownSource}
                                    onChange={input => {
                                        setSource(input)
                                        setSourceTyped(true)
                                    }}
                                />
                            )}
                            {copy && <ReservationList copy={{ ...copy, readFrom: featureSourceOf(shownSource, copy.readFrom) }} />}
                        </Stack>

                        {copy && <CarriedVersions copyId={copy.id} />}
                    </Stack>
                )}
            </DialogContent>
            <DialogActions>
                <Button onClick={close} disabled={loading && !progress}>Cancel</Button>
                <Button
                    variant='contained'
                    disabled={loading || invalidResolution}
                    onClick={() => void handleUpload()}
                    startIcon={loading ? <CircularProgress size={16} /> : undefined}
                >
                    {copy ? 'Save' : 'Add'}
                </Button>
            </DialogActions>
        </Dialog>
    );
};
