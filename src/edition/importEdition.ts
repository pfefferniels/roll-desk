import { Edition, importJsonLd, migrate } from "linked-rolls"

/** A document in the current format, with what the schema still finds wrong with it. */
export type CheckedDocument = {
    document: unknown
    errors: string[]
}

/** What was read, or why nothing was. */
export type Reading<T> = { value: T } | { refusal: string }

const reasonOf = (error: unknown): string =>
    error instanceof Error ? error.message : String(error)

/** What the call yields, or, where it throws, its reason worded as a refusal. */
const attempted = <T>(call: () => T, refusedAs: (reason: string) => string): Reading<T> => {
    try {
        return { value: call() }
    } catch (error) {
        return { refusal: refusedAs(reasonOf(error)) }
    }
}

/** As `attempted`, for a call that resolves rather than returns. */
const resolved = async <T>(
    call: () => Promise<T>,
    refusedAs: (reason: string) => string
): Promise<Reading<T>> => {
    try {
        return { value: await call() }
    } catch (error) {
        return { refusal: refusedAs(reasonOf(error)) }
    }
}

const jsonExtensions = new Set(['json', 'jsonld'])

const extensionOf = (fileName: string): string =>
    fileName.split('.').pop()?.toLowerCase() ?? ''

/** Why no edition can be read from the file, or nothing if one can. */
export const refusalToOpen = (fileName: string): string | undefined =>
    jsonExtensions.has(extensionOf(fileName))
        ? undefined
        : `${fileName} is not a .json or .jsonld file. An edition is saved as one of those.`

/** A non-object is nothing to migrate: the schema turns it down as it stands. */
const migrated = (json: unknown): unknown =>
    json !== null && typeof json === 'object' ? migrate(json) : json

/** The schema check, fetched the first time it is needed (see `checkedDocument`). */
const schemaCheck = () => import('linked-rolls/validate')

/**
 * A document read as `importJsonLd` will read it: migrated first, then
 * held against the schema. Judging the file as it stands would report an
 * older format as broken, although the import brings it up to date.
 *
 * The schema is fetched here rather than imported, since ajv and the schema
 * come to 47 kB gzipped that a visitor who only reads an edition never needs.
 * By its own module, because the library's index is in the first load already
 * and a dynamic import of it would leave nothing to split off.
 */
export const checkedDocument = async (json: unknown): Promise<CheckedDocument> => {
    const document = migrated(json)
    const { validate } = await schemaCheck()
    return {
        document,
        errors: validate(document)
            ? []
            : (validate.errors || []).map(error => `${error.instancePath} ${error.message}`)
    }
}

const parsed = (text: string): Reading<unknown> =>
    attempted(() => JSON.parse(text) as unknown, reason => `This file could not be read as JSON: ${reason}`)

/**
 * The checked document a file's text holds, or why the desk takes none from it.
 *
 * The check is fetched in a step of its own, so that a failed fetch is not put
 * down to the file. An older browser remembers a failed fetch until the page is
 * reloaded, hence the second half of the advice.
 */
export const readDocument = async (text: string): Promise<Reading<CheckedDocument>> => {
    const json = parsed(text)
    if ('refusal' in json) return json

    const check = await resolved(
        schemaCheck,
        reason => `The schema check could not be loaded, so this file was not opened and is untouched. Try again. If that does not help, save your work and reload the page. (${reason})`
    )
    return 'refusal' in check
        ? check
        : resolved(
            () => checkedDocument(json.value),
            reason => `This file could not be brought up to the current format: ${reason}`
        )
}

/** The edition the document states, or why the library refuses to read one from it. */
export const importedEdition = (document: CheckedDocument['document']): Reading<Edition> =>
    attempted(
        () => importJsonLd(document),
        reason => `This document could not be read as an edition: ${reason}`
    )
