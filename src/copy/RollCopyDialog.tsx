import { MusicNote } from "@mui/icons-material";
import { Alert, Button, CircularProgress, DialogTitle, DialogContent, Dialog, DialogActions, FormControl, InputLabel, LinearProgress, MenuItem, Select, TextField, Typography, Divider, Stack } from "@mui/material";
import { useContext, useEffect, useRef, useState } from "react";
import { addCopy, alignCopy, alignmentFor, assignObject, clearSource, createVersion, EditionOp, KeeperAssignment, Millimeters, mm, nameCopy, ObjectAssumption, PaperSpeed, paperSpeedOfSpencerAnn, readFromPhillipsEroll, readFromSpencerBar, readFromStanfordAton, readSpencerAnn, Edition, RollCopy, Seconds, stateSource, systemOf, TrackerBar, welteLicensee, welteT100 } from "linked-rolls";
import { paperAt, WELTE_SPOOL } from "welte-mignon-emulator";
import { EditionContext } from "../edition/EditionContext";
import { useSnackbar } from "../desk/SnackbarContext";
import { standingAsSentence, standingOf } from "./alignmentStanding";
import { v4 } from "uuid";
import { noSpeed, PaperSpeedFields, paperSpeedOf, SpeedInput, speedInputOf, SystemSelect } from "./ProductionFields";
import { featureSourceOf, noSource, SourceFields, SourceInput, sourceInputOf } from "./SourceFields";
import { ReservationList } from "../accounts/Reservations";
import { CarriedVersions } from "./CarriedVersions";
import { isScanFile, progressLabel, readScan } from "../scan/scanCopy";
import type { AnalysisProgress } from "../scan/rollImageParser";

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
    const [scanUrl, setScanUrl] = useState('')
    const [progress, setProgress] = useState<AnalysisProgress>()
    // Stops an analysis of a scan still running when the dialog is left.
    const analysis = useRef<AbortController>(undefined)
    const { setMessage } = useSnackbar()

    useEffect(() => {
        if (!copy) return
        setKeeper(copy.keeper?.name ?? '')
        setKeeperAuthority(copy.keeper?.sameAs[0] ?? '')
        setCopySiglum(copy.siglum ?? '')
        setSource(sourceInputOf(copy.readFrom))
    }, [copy])

    useEffect(() => {
        if (!open) {
            setFiles([])
            setKeeper(copy?.keeper?.name ?? '')
            setKeeperAuthority(copy?.keeper?.sameAs[0] ?? '')
            setCopySiglum(copy?.siglum ?? '')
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
            setScanUrl('')
            setProgress(undefined)
            analysis.current?.abort()
        }
    }, [open, copy, editionBar])

    useEffect(() => {
        let stale = false
        suggestedSpeed(files)
            .then(found => {
                if (stale) return
                setSuggestion(found)
                if (!speedTyped) setSpeed(found ? speedInputOf(found.speed) : noSpeed)
            })
            // A speed that cannot be read leaves the field as the user typed it.
            .catch((error: unknown) => console.warn('No speed could be suggested:', error))
        return () => { stale = true }
    }, [files, speedTyped])

    const rollFile = files.find(isRollFile)
    const scanFile = files.find(isScanFile)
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

    const placementHint = !erollFile || tried?.file !== erollFile
        ? undefined
        : tried.found
            ? `Tried against the reference copy: as from a roll reader ${tried.found.matched.spool} notes are found there, as from a scan ${tried.found.matched.constant}.`
            : 'There is no copy to try the file against yet. Phillips\u2019s e-rolls come from a roll reader.'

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

    const handleUpload = async () => {
        if (!edition) return

        // A copy already in the edition is described again without
        // reading its file in again.
        if (copy) {
            const stated = featureSourceOf(source, copy.readFrom)
            const keeperOfCopy = keeperStated(copy.keeper)
            apply(together(
                stated ? stateSource(copy.id, stated) : clearSource(copy.id),
                nameCopy(copy.id, copySiglum),
                draft => {
                    const edited = draft.copies.find(candidate => candidate.id === copy.id)
                    if (!edited) return
                    if (keeperOfCopy) edited.keeper = keeperOfCopy
                    else delete edited.keeper
                }
            ))
            onDone?.(copy.id)
            onClose()
            return
        }

        // A copy nobody can reach, known only from a recording, has no
        // file to read and no version of its own; what it carries is stated.
        if (!rollFile && !scanFile && !scanUrl.trim()) {
            const stated = featureSourceOf(source)
            if (!stated) {
                setError('Please select a roll file or a scan, or state the source of a copy known without one.')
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

        setError(undefined)
        setLoading(true)

        try {
            let rollCopy: RollCopy

            if (!rollFile) {
                // A scan, whose holes the desk finds itself.
                analysis.current = new AbortController()
                rollCopy = await readScan(
                    scanFile ? { kind: 'tiff', file: scanFile } : { kind: 'iiif', url: scanUrl.trim() },
                    system,
                    setProgress,
                    analysis.current.signal
                )
            }
            else if (rollFile.name.endsWith('.bar')) {
                rollCopy = readFromSpencerBar(await rollFile.arrayBuffer(), { system });
            }
            else if (rollFile.name.endsWith('.txt')) {
                rollCopy = readFromStanfordAton(await rollFile.text(), { system });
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
            const stated = featureSourceOf(source, rollCopy.readFrom) ?? rollCopy.readFrom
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
        }
    };

    const speedHint = speedTyped
        ? undefined
        : suggestion
            ? `Prefilled from ${suggestion.source}.`
            : system.id !== editionBar.id
                ? 'A copy cut for another system carries a tempo of its own; state it if the label or the file gives one.'
                : undefined

    const close = () => {
        analysis.current?.abort()
        onClose()
    }

    return (
        <Dialog open={open} onClose={close}>
            <DialogTitle>{copy ? 'Edit Roll Copy' : 'Add Roll Copy'}</DialogTitle>
            <DialogContent>
                <Stack spacing={1.5} sx={{ pt: 1 }}>
                    {error && <Alert severity="error">{error}</Alert>}

                    <TextField
                        size='small'
                        value={keeper}
                        onChange={e => setKeeper(e.target.value)}
                        placeholder='e. g. Stanford University Libraries'
                        label='Holding institution'
                    />
                    <TextField
                        size='small'
                        value={keeperAuthority}
                        onChange={e => setKeeperAuthority(e.target.value)}
                        placeholder='e. g. https://d-nb.info/gnd/…'
                        label='Authority record (GND, Wikidata, ISIL)'
                    />

                    <TextField
                        size='small'
                        value={copySiglum}
                        onChange={e => setCopySiglum(e.target.value)}
                        placeholder='e. g. W1'
                        label='Siglum of the copy'
                    />

                    {!copy && (
                        <>
                            <Typography variant='overline' color='text.secondary'>Production</Typography>
                            <SystemSelect value={system} onChange={setSystem} />
                            <PaperSpeedFields
                                value={speed}
                                onChange={input => {
                                    setSpeed(input)
                                    setSpeedTyped(true)
                                }}
                            />
                            {speedHint && (
                                <Typography variant='caption' color='text.secondary'>{speedHint}</Typography>
                            )}
                        </>
                    )}

                    <Divider flexItem />
                    <Typography variant='overline' color='text.secondary'>Source of the features</Typography>
                    <SourceFields
                        value={source}
                        onChange={input => {
                            setSource(input)
                            setSourceTyped(true)
                        }}
                    />
                    {copy && <ReservationList copy={{ ...copy, readFrom: featureSourceOf(source, copy.readFrom) }} />}
                    {copy && (
                        <>
                            <Divider flexItem />
                            <CarriedVersions copyId={copy.id} />
                        </>
                    )}

                    {!copy && (
                        <>
                            <Divider flexItem />
                            <Button variant="outlined" component="label" startIcon={<MusicNote />}>
                                {files.length > 0
                                    ? files.map(file => file.name).join(', ')
                                    : 'Upload a Scan (.tif), Roll Analysis (.txt), Spencer E-Roll (.bar with its .ann) or E-Roll MIDI (.mid)'}
                                <input
                                    type="file"
                                    hidden
                                    multiple
                                    accept=".tif,.tiff,.txt,.bar,.ann,.mid"
                                    onChange={(e) => {
                                        const chosen = Array.from(e.target.files ?? [])
                                        setFiles(chosen)
                                        // Spencer's Welte e-rolls are Licensee rolls
                                        if (chosen.some(file => file.name.endsWith('.bar'))) setSystem(welteLicensee)
                                        const roll = chosen.find(isRollFile) ?? chosen.find(isScanFile)
                                        // A hole list somebody measured on a scan. An
                                        // e-roll from a roll reader says for itself
                                        // that it was played on Phillips's, and says
                                        // who read it, so leaving the field empty
                                        // keeps the more it knows.
                                        if (roll && !roll.name.endsWith('.mid') && !sourceTyped) {
                                            setSource(current => ({ ...current, kind: 'analysis' }))
                                        }
                                    }}
                                />
                            </Button>
                            <TextField
                                size='small'
                                value={scanUrl}
                                onChange={e => {
                                    setScanUrl(e.target.value)
                                    if (e.target.value.trim() && !sourceTyped) {
                                        setSource(current => ({ ...current, kind: 'analysis' }))
                                    }
                                }}
                                disabled={files.some(file => isRollFile(file) || isScanFile(file))}
                                placeholder='e. g. https://stacks.stanford.edu/image/iiif/…/info.json'
                                label='Or analyse a scan from its IIIF image service'
                            />
                            {(scanFile || (!rollFile && scanUrl.trim())) && (
                                <Typography variant='caption' color='text.secondary'>
                                    The holes are found here, in the browser, by roll-image-parser (CC BY-NC-SA 4.0).
                                    A long roll takes a minute or two and most of a gigabyte of memory.
                                </Typography>
                            )}
                            {progress && (
                                <>
                                    <LinearProgress
                                        variant={progress.stage === 'reading' ? 'determinate' : 'indeterminate'}
                                        value={progress.stage === 'reading' ? 100 * progress.rows / Math.max(progress.of, 1) : undefined}
                                    />
                                    <Typography variant='caption' color='text.secondary'>{progressLabel(progress)}</Typography>
                                </>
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
                            <Typography variant='caption' color='text.secondary'>
                                A copy known only from a recording needs no file: state its source above
                                and save, then say which versions it carries.
                            </Typography>
                        </>
                    )}
                </Stack>
            </DialogContent>
            <DialogActions>
                <Button onClick={close} disabled={loading && !progress}>Cancel</Button>
                <Button
                    variant='contained'
                    disabled={loading}
                    onClick={() => void handleUpload()}
                    startIcon={loading ? <CircularProgress size={16} /> : undefined}
                >
                    Save
                </Button>
            </DialogActions>
        </Dialog >
    );
};
