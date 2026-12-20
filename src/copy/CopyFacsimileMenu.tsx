import { Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Stack, Tooltip } from "@mui/material"
import { FeatureOrPatch, addGeneralCondition, assignObject, featuresOf, isRollFeature, referenceCopyOf, removeCopy, symbolsCarriedOnlyBy, unalignCopy } from "linked-rolls"
import { EventDimension } from "../desk/RollDesk"
import { AddFeatureDialog } from "./AddFeatureDialog"
import { isBand } from "./picking"
import { useContext, useState } from "react"
import { ProductionEventDialog } from "./ProductionEventDialog"
import { Ribbon } from "../desk/Ribbon"
import { Add, BrokenImage, Delete, Description, Deselect, Edit as EditIcon, SelectAll } from "@mui/icons-material"
import { AlignmentDialog } from "./AlignmentDialog"
import { EditString } from "../fields/EditString"
import { EditionContext } from "../edition/EditionContext"
import { useSelection } from "../desk/SelectionContext"
import { whichCopy } from "../edition/names"
import { RollCopyDialog } from "./RollCopyDialog"

export type FacsimileSelection = EventDimension | FeatureOrPatch

interface MenuProps {
    copyId: string
}

export const CopyFacsimileMenu = ({ copyId }: MenuProps) => {
    const { selection, setSelection } = useSelection((item): item is FacsimileSelection => isRollFeature(item) || ('horizontal' in item && 'vertical' in item))

    const { edition, apply } = useContext(EditionContext)

    const [addFeatureOpen, setAddFeatureOpen] = useState(false)
    const [reportRollCondition, setReportRollCondition] = useState(false)
    const [editProduction, setEditProduction] = useState(false)
    const [showAlignment, setShowAlignment] = useState(false)
    const [confirmRemove, setConfirmRemove] = useState(false)
    const [showDetails, setShowDetails] = useState(false)

    if (!edition) return null

    const copy = edition.copies.find(c => c.id === copyId)
    if (!copy) return null

    const isReference = referenceCopyOf(edition)?.id === copyId
    const carriedAlone = symbolsCarriedOnlyBy(edition, copyId).length
    const band = selection.find(isBand)
    const allSelected = selection.filter(isRollFeature).length === featuresOf(copy).length

    return (
        <>
            <Stack direction='row' spacing={1}>
                <Ribbon title='Copy'>
                    <Button
                        onClick={() => setShowDetails(true)}
                        startIcon={<Description />}
                    >
                        Details
                    </Button>
                    <Button
                        onClick={() => setEditProduction(true)}
                        startIcon={<EditIcon />}
                    >
                        Production
                    </Button>
                    <Button
                        startIcon={<BrokenImage />}
                        onClick={() => setReportRollCondition(true)}
                    >
                        Condition
                    </Button>
                    <Button
                        startIcon={<Delete />}
                        onClick={() => setConfirmRemove(true)}
                    >
                        Remove
                    </Button>
                </Ribbon>
                <Ribbon title='Alignment'>
                    <Button
                        onClick={() => setShowAlignment(true)}
                    >
                        {isReference ? 'Reference' : copy.measurements.alignment ? 'Aligned' : 'Align...'}
                    </Button>
                    {copy.measurements.alignment && (
                        <Button
                            onClick={() => {
                                apply(unalignCopy(copyId))
                            }}
                        >
                            Remove Alignment
                        </Button>
                    )}
                </Ribbon>
                <Ribbon title='Features'>
                    <Button
                        onClick={() => setSelection(allSelected ? [] : featuresOf(copy))}
                        startIcon={allSelected ? <Deselect /> : <SelectAll />}
                        size='small'
                    >
                        {allSelected ? 'Deselect' : 'Select'} all
                    </Button>
                    <Tooltip title={band ? 'Add a patch, writing, mark or hole chain in the area drawn' : 'Drag across the copy to draw an area first'}>
                        <span>
                            <Button
                                onClick={() => setAddFeatureOpen(true)}
                                disabled={!band}
                                size='small'
                                startIcon={<Add />}
                            >
                                Add…
                            </Button>
                        </span>
                    </Tooltip>
                </Ribbon>
            </Stack>

            {band && addFeatureOpen && (
                <AddFeatureDialog
                    copy={copy}
                    band={band}
                    open
                    onClose={() => setAddFeatureOpen(false)}
                />
            )}

            <EditString
                open={reportRollCondition}
                label='General condition'
                long
                value=''
                onClose={() => setReportRollCondition(false)}
                onDone={(value) => {
                    apply(addGeneralCondition(copyId, assignObject({
                        conditionType: 'general',
                        description: value
                    })))
                    setReportRollCondition(false)
                }}
            />

            <ProductionEventDialog
                open={editProduction}
                event={copy.production}
                onClose={() => setEditProduction(false)}
                onDone={(event) => {
                    apply(draft => {
                        const copy = draft.copies.find(c => c.id === copyId)
                        if (!copy) return

                        copy.production = event
                    })
                    setEditProduction(false)
                }}
            />

            <Dialog open={confirmRemove} onClose={() => setConfirmRemove(false)}>
                <DialogTitle>Remove Copy</DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        {carriedAlone > 0
                            ? `Removing the copy ${whichCopy(copy)} also removes the ${carriedAlone} symbol(s) only this copy carries from the versions.`
                            : `No symbol of the versions depends on the copy ${whichCopy(copy)} alone.`}
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setConfirmRemove(false)}>Cancel</Button>
                    <Button onClick={() => {
                        apply(removeCopy(copyId))
                        setSelection([])
                        setConfirmRemove(false)
                    }}>
                        Remove
                    </Button>
                </DialogActions>
            </Dialog>

            {showDetails && (
                <RollCopyDialog
                    open
                    copy={copy}
                    onClose={() => setShowDetails(false)}
                />
            )}

            <AlignmentDialog
                copy={copy}
                open={showAlignment}
                onClose={() => setShowAlignment(false)}
            />
        </>
    )
}
