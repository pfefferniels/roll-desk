import {
    Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField,
    ToggleButton, ToggleButtonGroup, Tooltip, Typography
} from "@mui/material"
import { Gesture, Healing, MoreHoriz, TextFields } from "@mui/icons-material"
import { FeatureType, Medium, RollCopy, Technique, barOf, media, techniques } from "linked-rolls"
import { useContext, useState } from "react"
import type { EventDimension } from "../desk/RollDesk"
import { EditionContext } from "../edition/EditionContext"
import { useSelection } from "../desk/SelectionContext"
import { useImageService } from "../facsimile/Facsimile"
import { scanRegionOf, selectionAsIIIFLink } from "../facsimile/RollGrid"
import { meaningWords, spanWords, trackWords } from "./describe"
import { LayerChoice } from "./layers"
import { LayerPicker, NewLayer, firstChoiceFor, purposeFor } from "./LayerPicker"
import { FeatureFields, addingTo, featureFrom } from "./newFeature"
import { ScanPreview } from "./ScanPreview"

/** The kinds in the order they are offered, what an editor adds most often first. */
const kinds: readonly FeatureType[] = ['Patch', 'Writing', 'Mark', 'HoleChain']

const kindLabels: Record<FeatureType, string> = {
    Patch: 'Patch',
    Writing: 'Writing',
    Mark: 'Mark',
    HoleChain: 'Hole chain'
}

const kindIcons: Record<FeatureType, React.ReactElement> = {
    Patch: <Healing fontSize='small' />,
    Writing: <TextFields fontSize='small' />,
    Mark: <Gesture fontSize='small' />,
    HoleChain: <MoreHoriz fontSize='small' />
}

/** What each kind of feature is, as the pointer is told on its button. */
const kindHints: Record<FeatureType, string> = {
    Patch: 'Paper or tape glued on: a label, a strip covering perforations, a repair. It may bear text.',
    Writing: 'Text put on the paper: a date, a name, a note.',
    Mark: 'A line, circle or stroke that says no text.',
    HoleChain: 'A perforation: one the reading of the scan missed, or one punched by hand later.'
}

/** Most of what is written on these rolls is written by hand, a label's text printed. */
const techniqueFor = (type: FeatureType): Technique =>
    techniques.find(name => name === (type === 'Patch' ? 'print' : 'handwriting')) ?? techniques[0]

interface AddFeatureDialogProps {
    copy: RollCopy
    band: EventDimension
    open: boolean
    onClose: () => void
}

/**
 * States a feature where a band was drawn on the copy: a patch, a
 * writing, a mark or a chain of holes, with what the edition says of each
 * kind (material, face, technique, medium, rotation, text), and the layer
 * of work it belongs to.
 */
export const AddFeatureDialog = ({ copy, band, open, onClose }: AddFeatureDialogProps) => {
    const { edition, apply } = useContext(EditionContext)
    const { setSelection } = useSelection()

    // How far the scan runs across the roll, so that a band in the margin is cut off where the scan ends.
    const service = useImageService(copy.scan, open)
    const scan = service && { columns: service.width }
    const depiction = selectionAsIIIFLink(band, copy, scan)
    const region = scanRegionOf(band, copy, scan)
    const [fields, setFields] = useState<FeatureFields>({
        type: 'Patch',
        technique: techniqueFor('Patch'),
        material: 'tape',
        side: 'recto',
        rotation: 0,
        text: ''
    })
    const [choice, setChoice] = useState<LayerChoice>(firstChoiceFor('Patch'))
    const [layer, setLayer] = useState<NewLayer>({ purpose: purposeFor('Patch'), authorised: false })

    if (!edition) return null

    const set = (more: Partial<FeatureFields>) => setFields(current => ({ ...current, ...more }))
    const changeType = (type: FeatureType) => {
        set({ type, technique: techniqueFor(type) })
        setChoice(firstChoiceFor(type))
        setLayer(current => ({ ...current, purpose: purposeFor(type) }))
    }

    const { type } = fields
    // What the bar reads in the area, which a chain of holes there is read as.
    const read = type === 'HoleChain' ? barOf(copy).meaningsOf(band.vertical).map(meaningWords) : []
    const isTrace = type === 'Writing' || type === 'Mark'

    const done = () => {
        const feature = featureFrom({ ...fields, depiction }, band)
        apply(addingTo(edition, copy, feature, choice, layer))
        setSelection([feature])
        onClose()
    }

    return (
        <Dialog open={open} onClose={onClose} maxWidth='md' fullWidth>
            <DialogTitle>Add to {copy.siglum ?? 'the copy'}</DialogTitle>
            <DialogContent>
                <Stack spacing={2} sx={{ pt: 1 }}>
                    <Stack spacing={1}>
                        {copy.scan && region && region.width > 0 && region.height > 0 && (
                            <ScanPreview scan={copy.scan} region={region} />
                        )}
                        <Stack direction='row' spacing={2} alignItems='baseline' flexWrap='wrap'>
                            <Typography variant='body2'>{trackWords(band.vertical, barOf(copy).trackCount)}</Typography>
                            <Typography variant='body2'>{spanWords(band.horizontal)}</Typography>
                            {read.length > 0 && (
                                <Typography variant='body2' fontWeight='bold'>
                                    {read.length > 3 ? `${read.slice(0, 3).join(', ')} + ${read.length - 3} more` : read.join(', ')}
                                </Typography>
                            )}
                        </Stack>
                    </Stack>

                    <ToggleButtonGroup
                        exclusive
                        size='small'
                        value={type}
                        onChange={(_, value: FeatureType | null) => value && changeType(value)}
                        aria-label='Kind of feature'
                    >
                        {kinds.map(kind => (
                            <Tooltip key={kind} title={kindHints[kind]} describeChild>
                                <ToggleButton value={kind} sx={{ gap: 0.75, px: 1.5 }}>
                                    {kindIcons[kind]}{kindLabels[kind]}
                                </ToggleButton>
                            </Tooltip>
                        ))}
                    </ToggleButtonGroup>

                    {type === 'Patch' && (
                        <Stack direction='row' spacing={1}>
                            <TextField select size='small' label='Material' value={fields.material}
                                onChange={e => set({ material: e.target.value as FeatureFields['material'] })} sx={{ minWidth: '8rem' }}>
                                <MenuItem value='tape'>tape</MenuItem>
                                <MenuItem value='paper'>paper</MenuItem>
                            </TextField>
                            <SideField value={fields.side} onChange={side => set({ side })} />
                            <RotationField value={fields.rotation} onChange={rotation => set({ rotation })} />
                        </Stack>
                    )}

                    {isTrace && (
                        <Stack direction='row' spacing={1}>
                            <TextField select size='small' label='Technique' value={fields.technique}
                                onChange={e => set({ technique: e.target.value as Technique })} sx={{ minWidth: '9rem' }}>
                                {techniques.map(name => <MenuItem key={name} value={name}>{name}</MenuItem>)}
                            </TextField>
                            <MediumField value={fields.medium} onChange={medium => set({ medium })} />
                            <SideField value={fields.side} onChange={side => set({ side })} />
                            {type === 'Writing' && <RotationField value={fields.rotation} onChange={rotation => set({ rotation })} />}
                        </Stack>
                    )}

                    {(type === 'Writing' || type === 'Patch') && (
                        <Stack direction='row' spacing={1}>
                            {type === 'Patch' && (
                                <TextField select size='small' label='Its text is' value={fields.technique}
                                    onChange={e => set({ technique: e.target.value as Technique })} sx={{ minWidth: '9rem' }}>
                                    {techniques.map(name => <MenuItem key={name} value={name}>{name}</MenuItem>)}
                                </TextField>
                            )}
                            <TextField
                                multiline
                                minRows={2}
                                fullWidth
                                size='small'
                                label={type === 'Patch' ? 'Text on the patch (optional)' : 'Transcription'}
                                value={fields.text}
                                onChange={e => set({ text: e.target.value })}
                            />
                        </Stack>
                    )}

                    <LayerPicker
                        copy={copy}
                        type={type}
                        choice={choice}
                        onChoice={setChoice}
                        layer={layer}
                        onLayer={setLayer}
                    />
                </Stack>
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>Cancel</Button>
                <Button
                    variant='contained'
                    onClick={done}
                    disabled={type === 'Writing' && !fields.text.trim()}
                >
                    Add {kindLabels[type].toLowerCase()}
                </Button>
            </DialogActions>
        </Dialog>
    )
}

const SideField = ({ value, onChange }: { value?: 'recto' | 'verso', onChange: (side?: 'recto' | 'verso') => void }) => (
    <TextField select size='small' label='Side' value={value ?? ''}
        onChange={e => onChange((e.target.value || undefined) as 'recto' | 'verso' | undefined)} sx={{ minWidth: '7rem' }}>
        <MenuItem value=''>not stated</MenuItem>
        <MenuItem value='recto'>recto</MenuItem>
        <MenuItem value='verso'>verso</MenuItem>
    </TextField>
)

const MediumField = ({ value, onChange }: { value?: Medium, onChange: (medium?: Medium) => void }) => (
    <TextField select size='small' label='Medium' value={value ?? ''}
        onChange={e => onChange((e.target.value || undefined) as Medium | undefined)} sx={{ minWidth: '7rem' }}>
        <MenuItem value=''>not stated</MenuItem>
        {media.map(name => <MenuItem key={name} value={name}>{name}</MenuItem>)}
    </TextField>
)

const RotationField = ({ value, onChange }: { value: number, onChange: (rotation: number) => void }) => (
    <TextField
        size='small'
        type='number'
        label='Rotation (°)'
        value={value}
        onChange={e => onChange(Number(e.target.value) || 0)}
        sx={{ width: '7rem' }}
    />
)
