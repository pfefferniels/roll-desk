import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from "@mui/material"
import { FeatureOrPatch, RollCopy } from "linked-rolls"
import { useContext, useState } from "react"
import { EditionContext } from "../edition/EditionContext"
import { contentsOf } from "../facsimile/modificationLayout"
import { LayerChoice, layerOf } from "./layers"
import { LayerPicker, NewLayer, firstChoiceFor, purposeFor } from "./LayerPicker"
import { movingTo } from "./newFeature"

interface LayerDialogProps {
    copy: RollCopy
    features: readonly FeatureOrPatch[]
    onClose: () => void
}

/**
 * Puts the selected features into another layer of work on the copy: one
 * it has, a new one, or the punching. Features of one kind may go to any
 * layer of that kind; patches and other features together go to new
 * layers, an attachment and an alteration.
 */
export const LayerDialog = ({ copy, features, onClose }: LayerDialogProps) => {
    const { edition, apply } = useContext(EditionContext)
    const kinds = new Set(features.map(feature => feature.type))
    const mixed = kinds.has('Patch') && kinds.size > 1
    const type = mixed ? undefined : features[0]?.type

    // Where the features stand now, where they all stand in one layer.
    const layers = new Set(features.map(feature => layerOf(copy, feature.id)))
    const [current] = layers.size === 1 ? [...layers] : []
    const currentChoice: LayerChoice | undefined = current === 'punched'
        ? { kind: 'punched' }
        : typeof current === 'number' ? { kind: 'existing', index: current } : undefined

    // Features punched with the copy are most often taken for later work, so a new layer is offered first.
    const [choice, setChoice] = useState<LayerChoice>(
        mixed || current === 'punched' ? { kind: 'new' } : currentChoice ?? firstChoiceFor(type))
    const unchanged = currentChoice !== undefined && JSON.stringify(currentChoice) === JSON.stringify(choice)
    const [layer, setLayer] = useState<NewLayer>({ purpose: purposeFor(type), authorisation: 'unstated' })

    if (!edition || features.length === 0) return null

    return (
        <Dialog open onClose={onClose} maxWidth='sm' fullWidth>
            <DialogTitle>Assign to a layer</DialogTitle>
            <DialogContent>
                <Stack spacing={2} sx={{ pt: 1 }}>
                    <Typography variant='body2'>{contentsOf(features)} of {copy.siglum ?? 'the copy'}</Typography>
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
                    disabled={unchanged}
                    onClick={() => {
                        apply(movingTo(edition, copy, features, choice, layer))
                        onClose()
                    }}
                >
                    Assign
                </Button>
            </DialogActions>
        </Dialog>
    )
}
