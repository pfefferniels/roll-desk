import { Concept, Emulation, ReproducingSystem, systemIdOf, Track } from 'linked-rolls'
import { instruments, nuanceOf, VelocityMap, welteT100System, WelteT100Options } from 'linked-rolls/welte-t100'
import { welteT98System } from 'linked-rolls/welte-t98'
import { welteLicenseeSystem, WelteLicenseeOptions } from 'linked-rolls/welte-licensee'

/**
 * What the desk needs of any system's settings, which is what the drawing
 * reads of them. The velocity map is shared by both Welte scales on
 * purpose, so that a red reading and a green one can be compared at all.
 * The division says which half's dynamics a note is read against.
 */
export type SharedOptions = { velocity: VelocityMap, division: Track }

/**
 * The T-100 the desk plays a red roll on unless the settings say
 * otherwise: the consensus of the fitted instruments' nuance lines,
 * regulated so that Welte's own control roll, the Skalarolle T 100,
 * passes its controls on it. The library keeps the consensus as its
 * default; the desk plays the instrument as Welte meant it to be set up.
 */
export const defaultWelteT100Options: WelteT100Options = {
    ...welteT100System.defaultOptions,
    nuance: nuanceOf(instruments.regulated)
}

/** The Licensee on the same T-100 constants, as everything else of it is the T-100's. */
export const defaultWelteLicenseeOptions: WelteLicenseeOptions = {
    ...welteLicenseeSystem.defaultOptions,
    nuance: nuanceOf(instruments.regulated)
}

/**
 * The systems the desk can perform a version on.
 *
 * The library reaches each one through a subpath of its own, the
 * emulator being an optional peer dependency, so the list of them is
 * the application's rather than the library's. A version names its
 * system and this says which machine plays it.
 */
const systems: ReproducingSystem<SharedOptions>[] = [
    { ...welteT100System, defaultOptions: defaultWelteT100Options },
    welteT98System,
    { ...welteLicenseeSystem, defaultOptions: defaultWelteLicenseeOptions }
]

/** The system a version is coded for, or nothing where the desk has no machine for it. */
export const systemFor = (system: Concept | undefined): ReproducingSystem<SharedOptions> | undefined => {
    const id = systemIdOf(system)
    return systems.find(known => known.trackerBar.id === id)
}

/**
 * The emulation settings, one set per system: they differ in shape from
 * one to the next, and moving between a red version and a green one
 * must not carry either one's settings into the other.
 */
export type EmulationOptions = Readonly<Record<string, SharedOptions>>

export const optionsFor = (
    options: EmulationOptions | undefined,
    system: ReproducingSystem<SharedOptions>
): SharedOptions | undefined => options?.[system.trackerBar.id]

/**
 * A version performed on the machine it was coded for, or nothing where
 * the desk has none, which is any system the library ships no emulator
 * for.
 *
 * That two of the three can be performed at all does not mean all three
 * are equally well founded. The T-100's constants are fitted to drawn
 * nuance lines; the T-98's fitted arms are still empty and it runs on
 * unfitted starting values; the Licensee's are the T-100's, carried
 * over to an instrument nobody has measured. Each system's settings say
 * which of those it is, and the dialog shows it rather than hiding it.
 */
export const emulationOf = (
    versionSystem: Concept | undefined,
    options?: EmulationOptions
): Emulation<SharedOptions> | undefined => {
    const system = systemFor(versionSystem)
    return system && new Emulation(system, optionsFor(options, system))
}
