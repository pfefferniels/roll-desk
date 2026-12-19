import { MenuItem, TextField, Typography } from "@mui/material"
import { Modification, RollCopy, featuresMadeBy, stateAuthorisation } from "linked-rolls"
import { useContext } from "react"
import { EditionContext } from "../edition/EditionContext"
import { AuthorisationChoice, authorisationChoices, authorisationOf, authorisedAs, authorisingAgentOf } from "./layers"

interface AuthorisationSelectProps {
    value: AuthorisationChoice
    onChange: (choice: AuthorisationChoice) => void
    disabled?: boolean
}

/** Whether a layer held so enters the text read from the copy: held true or likely. */
const entersText = (choice: AuthorisationChoice) => choice === 'true' || choice === 'likely'

/**
 * How sure the edition is that the manufacturer authorised a layer. The
 * choices that put the layer into the text read from the copy say so.
 */
export const AuthorisationSelect = ({ value, onChange, disabled }: AuthorisationSelectProps) => (
    <TextField
        select
        size='small'
        label='Authorisation'
        value={value}
        disabled={disabled}
        onChange={e => onChange(e.target.value as AuthorisationChoice)}
        sx={{ minWidth: '11rem' }}
        slotProps={{
            select: {
                renderValue: selected => {
                    const choice = selected as AuthorisationChoice
                    const label = authorisationChoices.find(option => option.value === choice)?.label
                    return entersText(choice) ? `✓ ${label}` : label
                }
            }
        }}
    >
        {authorisationChoices.map(choice => (
            <MenuItem key={choice.value} value={choice.value} sx={{ justifyContent: 'space-between', gap: 2 }}>
                {choice.label}
                {entersText(choice.value) && (
                    <Typography variant='caption' color='success.main'>✓ in the text</Typography>
                )}
            </MenuItem>
        ))}
    </TextField>
)

/** A feature that names the act to the library: one it made, or for a removal one it took off. */
export const featureNamingAct = (act: Modification): string | undefined =>
    featuresMadeBy(act)[0]?.id ?? (act.type === 'Removal' ? act.removed[0] : undefined)

/** The authorisation of a later act of the copy, to be changed in place. */
export const LayerAuthorisation = ({ copy, index }: { copy: RollCopy, index: number }) => {
    const { edition, apply, viewOnly } = useContext(EditionContext)
    const act = copy.modifications[index]
    const naming = act && featureNamingAct(act)
    if (!edition || !act || !naming) return null

    return (
        <AuthorisationSelect
            value={authorisationOf(act)}
            disabled={viewOnly}
            onChange={choice => apply(stateAuthorisation(
                copy.id,
                naming,
                authorisedAs(choice, authorisingAgentOf(edition, copy), act.authorisedBy)
            ))}
        />
    )
}
