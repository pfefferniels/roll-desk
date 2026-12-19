import { FormControlLabel, Stack, Switch, Typography } from "@mui/material"
import { Modification, RollCopy, featuresMadeBy, isAuthorised, pathIn, stateAuthorisation } from "linked-rolls"
import { useContext } from "react"
import { Arguable } from "../accounts/Arguable"
import { EditionContext } from "../edition/EditionContext"
import { authorisingAgentOf } from "./layers"

interface AuthorisationSwitchProps {
    /** Who would authorise the layer: the manufacturer. */
    by: string
    checked: boolean
    onChange: (checked: boolean) => void
    disabled?: boolean
}

/** States that the manufacturer authorised a layer, or takes the statement back. */
export const AuthorisationSwitch = ({ by, checked, onChange, disabled }: AuthorisationSwitchProps) => (
    <FormControlLabel
        control={<Switch size='small' checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />}
        label={<Typography variant='body2'>Authorised by {by}</Typography>}
        sx={{ mr: 0 }}
    />
)

/** A feature that names the act to the library: one it made, or for a removal one it took off. */
export const featureNamingAct = (act: Modification): string | undefined =>
    featuresMadeBy(act)[0]?.id ?? (act.type === 'Removal' ? act.removed[0] : undefined)

/**
 * The authorisation of a later act of the copy, to be changed in place:
 * stated or not with the switch, and, once stated, held as certain as the
 * mark beside it says, with the reasons it opens, as any statement of the
 * edition is. Held less than likely, the act stays out of the text.
 */
export const LayerAuthorisation = ({ copy, index }: { copy: RollCopy, index: number }) => {
    const { edition, apply, viewOnly } = useContext(EditionContext)
    const act = copy.modifications[index]
    const naming = act && featureNamingAct(act)
    const copyPath = edition && pathIn(edition, copy.id)
    if (!edition || !act || !naming || !copyPath) return null

    const { authorisedBy } = act
    const by = authorisedBy?.name ?? authorisingAgentOf(edition, copy).name

    return (
        <Stack direction='row' alignItems='center' spacing={0.5}>
            <AuthorisationSwitch
                by={by}
                checked={!!authorisedBy}
                disabled={viewOnly}
                onChange={checked => apply(stateAuthorisation(
                    copy.id,
                    naming,
                    checked ? authorisingAgentOf(edition, copy) : undefined
                ))}
            />
            {authorisedBy && <Arguable path={[...copyPath, 'modifications', index, 'authorisedBy']}>{null}</Arguable>}
            {authorisedBy && !isAuthorised(act) && (
                <Typography variant='caption' color='text.secondary'>not in the text</Typography>
            )}
        </Stack>
    )
}
