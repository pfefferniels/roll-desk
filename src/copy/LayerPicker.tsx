import { MenuItem, Stack, TextField } from "@mui/material"
import { FeatureType, ModificationPurpose, RollCopy, modificationPurposes } from "linked-rolls"
import { AuthorisationChoice, LayerChoice, layersFor } from "./layers"
import { AuthorisationSelect } from "./AuthorisationField"

/** What a new layer is made with: the purpose, and how sure it is that it was authorised. */
export interface NewLayer {
    purpose: ModificationPurpose
    authorisation: AuthorisationChoice
}

/** The purpose a new layer is first given for a feature of the kind. */
export const purposeFor = (type: FeatureType | undefined): ModificationPurpose =>
    type === 'Writing' ? 'glossing' : type === 'Mark' ? 'control' : 'technical-improvement'

/** The layer a feature of the kind first goes to: a hole chain the scan missed was punched, anything else is later work. */
export const firstChoiceFor = (type: FeatureType | undefined): LayerChoice =>
    type === 'HoleChain' ? { kind: 'punched' } : { kind: 'new' }

const valueOf = (choice: LayerChoice): string =>
    choice.kind === 'existing' ? `layer-${choice.index}` : choice.kind

const choiceOf = (value: string): LayerChoice =>
    value.startsWith('layer-')
        ? { kind: 'existing', index: Number(value.slice('layer-'.length)) }
        : value === 'punched' ? { kind: 'punched' } : { kind: 'new' }

interface LayerPickerProps {
    copy: RollCopy
    /** The kind of feature to place, or nothing where features of several kinds are, which can only go to new layers. */
    type?: FeatureType
    choice: LayerChoice
    onChoice: (choice: LayerChoice) => void
    layer: NewLayer
    onLayer: (layer: NewLayer) => void
}

/**
 * Where a feature goes among the layers of work on the copy
 * (Bearbeitungsschichten): the punching, a later act the copy already
 * has, or a new act, for which the purpose and whether the manufacturer
 * authorised it are asked. A patch is glued on and never punched.
 */
export const LayerPicker = ({ copy, type, choice, onChoice, layer, onLayer }: LayerPickerProps) => {
    const existing = type ? layersFor(copy, type) : []

    return (
        <Stack spacing={1.5}>
            <TextField
                select
                size='small'
                label='Layer'
                value={valueOf(choice)}
                onChange={e => onChoice(choiceOf(e.target.value))}
            >
                {type && type !== 'Patch' && <MenuItem value='punched'>Punched with the copy</MenuItem>}
                {existing.map(layer => (
                    <MenuItem key={layer.index} value={`layer-${layer.index}`}>{layer.label}</MenuItem>
                ))}
                <MenuItem value='new'>{type ? 'New layer' : 'New layers: one for the patches, one for the rest'}</MenuItem>
            </TextField>

            {choice.kind === 'new' && (
                <Stack direction='row' spacing={1}>
                    <TextField
                        select
                        size='small'
                        label='Purpose'
                        value={layer.purpose}
                        onChange={e => onLayer({ ...layer, purpose: e.target.value as ModificationPurpose })}
                        sx={{ minWidth: '11rem' }}
                    >
                        {modificationPurposes.map(purpose => (
                            <MenuItem key={purpose} value={purpose}>{purpose.replaceAll('-', ' ')}</MenuItem>
                        ))}
                    </TextField>
                    <AuthorisationSelect
                        value={layer.authorisation}
                        onChange={authorisation => onLayer({ ...layer, authorisation })}
                    />
                </Stack>
            )}
        </Stack>
    )
}
