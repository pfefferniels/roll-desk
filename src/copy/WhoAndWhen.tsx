import { Edit } from "@mui/icons-material"
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from "@mui/material"
import { RollCopy, pathIn } from "linked-rolls"
import { ReactNode, useContext, useState } from "react"
import { Arguable } from "../accounts/Arguable"
import { Name } from "../accounts/Name"
import { ToolButton } from "../desk/ToolButton"
import { dateStatement } from "../edition/dateStatement"
import { EditionContext } from "../edition/EditionContext"
import { purposeOf } from "../facsimile/modificationLayout"
import { DateStatementField } from "../fields/DateStatementField"
import { featureNamingAct } from "./AuthorisationField"
import { WhoAndWhen, actorStated, stateWhoAndWhen } from "./layers"

interface WhoAndWhenDialogProps {
    title: string
    value: WhoAndWhen
    onClose: () => void
    onDone: (stated: WhoAndWhen) => void
}

/**
 * Asks who carried a layer of work out and when. Either may be left
 * empty, and how certain a statement is, and why, is said once it
 * stands, with the mark every statement of the edition has.
 */
export const WhoAndWhenDialog = ({ title, value, onClose, onDone }: WhoAndWhenDialogProps) => {
    const [name, setName] = useState(value.actor?.name ?? '')
    const [authority, setAuthority] = useState(value.actor?.sameAs[0] ?? '')
    const [date, setDate] = useState(value.date)

    return (
        <Dialog open onClose={onClose} fullWidth maxWidth='sm'>
            <DialogTitle>{title}</DialogTitle>
            <DialogContent>
                <Stack spacing={2} sx={{ mt: 1 }}>
                    <TextField
                        autoFocus
                        label='Carried out by'
                        value={name}
                        onChange={event => setName(event.target.value)}
                    />
                    <TextField
                        label='Authority record'
                        value={authority}
                        onChange={event => setAuthority(event.target.value)}
                    />
                    <DateStatementField label='Date' value={date} onChange={setDate} fullWidth />
                </Stack>
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>Cancel</Button>
                <Button
                    variant='contained'
                    onClick={() => {
                        const actor = actorStated(name, authority, value.actor)
                        onDone({ ...(actor && { actor }), ...(date && { date }) })
                        onClose()
                    }}
                >
                    Save
                </Button>
            </DialogActions>
        </Dialog>
    )
}

interface LayerProps {
    copy: RollCopy
    /** Where the layer stands among the copy's later acts. */
    index: number
}

/**
 * Who carried a later act of the copy out and when, as far as the
 * edition states it, each with the mark its certainty and reasons are
 * given at. Nothing where neither is stated.
 */
export const LayerWhoAndWhen = ({ copy, index }: LayerProps) => {
    const { edition } = useContext(EditionContext)
    const act = copy.modifications[index]
    if (!act || !(act.actor || act.date)) return null

    const { actor, date } = act
    const copyPath = edition && pathIn(edition, copy.id)
    const held = (statement: 'actor' | 'date', words: ReactNode) => copyPath
        ? <Arguable path={[...copyPath, 'modifications', index, statement]}>{words}</Arguable>
        : words

    return (
        <Typography variant='body2' component='div'>
            {actor && held('actor', <>by <Name named={actor} /></>)}
            {actor && date && ', '}
            {date && held('date', dateStatement(date))}
        </Typography>
    )
}

/** Opens what the edition states of who carried a later act out and when, to state or change it. */
export const WhoAndWhenButton = ({ copy, index }: LayerProps) => {
    const { apply, viewOnly } = useContext(EditionContext)
    const [open, setOpen] = useState(false)
    const act = copy.modifications[index]
    const naming = act && featureNamingAct(act)
    if (viewOnly || !act || !naming) return null

    return (
        <>
            <ToolButton label='Who did this, and when' size='small' onClick={() => setOpen(true)}>
                <Edit fontSize='small' />
            </ToolButton>
            {open && (
                <WhoAndWhenDialog
                    title={`Layer ${index + 1}: ${purposeOf(act)}`}
                    value={act}
                    onClose={() => setOpen(false)}
                    onDone={stated => apply(stateWhoAndWhen(copy.id, naming, stated))}
                />
            )}
        </>
    )
}
