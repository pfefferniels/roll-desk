import { Button, IconButton, Stack, Tooltip } from "@mui/material"
import { Add, BrokenImage, Delete, GroupAdd, Layers } from "@mui/icons-material"
import { FeatureOrPatch, RollCopy, mergeFeatures, removeFeatures, stateFeatureCondition } from "linked-rolls"
import { useContext, useState } from "react"
import { useHotkeys } from "react-hotkeys-hook"
import type { EventDimension } from "../desk/RollDesk"
import { useSelection } from "../desk/SelectionContext"
import { EditionContext } from "../edition/EditionContext"
import { contentsOf } from "../facsimile/modificationLayout"
import { AddFeatureDialog } from "./AddFeatureDialog"
import { FeatureConditionDialog } from "./FeatureConditionDialog"
import { LayerDialog } from "./LayerDialog"
import { mergeObstacleFor, mergeObstacleNote } from "./mergeObstacleNote"

interface FeatureActionsProps {
    copy: RollCopy
    /** The area drawn on the copy, where a new feature goes. */
    band?: EventDimension
    features: readonly FeatureOrPatch[]
}

/**
 * What can be done with what is selected on a copy, next to it: add a
 * feature where an area was drawn, put the features into a layer, merge,
 * state a condition or remove them. Delete or Backspace removes them too.
 */
export const FeatureActions = ({ copy, band, features }: FeatureActionsProps) => {
    const { edition, apply } = useContext(EditionContext)
    const { setSelection } = useSelection()
    const [open, setOpen] = useState<'add' | 'layer' | 'condition'>()

    const remove = () => {
        if (features.length === 0) return
        apply(removeFeatures(copy.id, features.map(feature => feature.id)))
        setSelection([])
    }
    useHotkeys(['delete', 'backspace'], remove, { enabled: features.length > 0 && open === undefined }, [features, copy.id])

    if (!edition) return null

    const obstacle = features.length > 1 ? mergeObstacleFor(features, edition) : 'fewer-than-two'
    const sole = features.length === 1 ? features[0] : undefined

    return (
        <Stack direction='row' spacing={0.5} alignItems='center'>
            {band && (
                <Button size='small' variant='contained' startIcon={<Add />} onClick={() => setOpen('add')}>
                    Add…
                </Button>
            )}
            {features.length > 0 && (
                <>
                    <Button size='small' variant={band ? 'outlined' : 'contained'} startIcon={<Layers />} onClick={() => setOpen('layer')}>
                        Layer…
                    </Button>
                    <Tooltip title={obstacle ? `Merge: ${mergeObstacleNote(obstacle).toLowerCase()}` : `Merge ${contentsOf(features)} into one`}>
                        <span>
                            <IconButton size='small' aria-label='Merge' disabled={obstacle !== undefined} onClick={() => {
                                apply(mergeFeatures(copy.id, features.map(feature => feature.id)))
                                setSelection([])
                            }}>
                                <GroupAdd fontSize='small' />
                            </IconButton>
                        </span>
                    </Tooltip>
                    <Tooltip title={sole ? 'Condition…' : 'Condition: select one feature'}>
                        <span>
                            <IconButton size='small' aria-label='Condition' disabled={!sole} onClick={() => setOpen('condition')}>
                                <BrokenImage fontSize='small' />
                            </IconButton>
                        </span>
                    </Tooltip>
                    <Tooltip title={`Remove ${contentsOf(features)} (Delete)`}>
                        <IconButton size='small' aria-label='Remove' aria-keyshortcuts='Delete' onClick={remove}>
                            <Delete fontSize='small' />
                        </IconButton>
                    </Tooltip>
                </>
            )}

            {band && open === 'add' && (
                <AddFeatureDialog copy={copy} band={band} open onClose={() => setOpen(undefined)} />
            )}
            {open === 'layer' && (
                <LayerDialog copy={copy} features={features} onClose={() => setOpen(undefined)} />
            )}
            {sole && (
                <FeatureConditionDialog
                    open={open === 'condition'}
                    feature={sole}
                    onClose={() => setOpen(undefined)}
                    onDone={condition => {
                        apply(stateFeatureCondition(copy.id, sole.id, condition))
                        setOpen(undefined)
                    }}
                />
            )}
        </Stack>
    )
}
