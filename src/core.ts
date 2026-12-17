/**
 * A language pack is a language an app does not ship, brought by something outside it. A browser
 * extension leaves one on `globalThis.__languagePacks` before the page's own scripts run:
 *
 *     (globalThis.__languagePacks ??= []).push({ protocol: 1, app, code, name, messages })
 *
 * and the app reads what is there when it starts. Nothing is fetched and nothing is waited for, so
 * the first render already has the language, and an app nobody left a pack for is exactly the app
 * it was.
 *
 * A pack is data from outside, so only what cannot do more than change a message is admitted: a
 * message the app also has, referring to the same things. What a pack lacks is shown in the app's
 * own language.
 */
export const PROTOCOL = 1

/** The name of the list on `globalThis` that packs are left on. */
export const QUEUE = "__languagePacks"

/**
 * A language as a language menu shows it: its code (a BCP 47 language tag, such as `pt-BR`) and its
 * name, written in the language itself.
 */
export type Language = { code: string; name: string }

/** The messages of one language, nested the way the app's own are. */
export type Messages = { [key: string]: string | Messages }

/** What is left on the queue. `app` is the name the app reads packs under. */
export type LanguagePack = Language & { protocol: typeof PROTOCOL; app: string; messages: Messages }

/** A language that was admitted, with the messages of it that were. */
export type Admitted = { language: Language; messages: Messages }

/**
 * How one translation library writes messages; each adapter has its own.
 *
 * - `references` lists what a message refers to outside its words: the values put into it, the
 *   tags around its words, other messages. It returns nothing for a message the library could not
 *   show, or could read in more than one way: such a message is not admitted. It is given text from
 *   outside, so it has to take time in proportion to the text's length and no more.
 * - `pluralOf` is for libraries that keep each plural form under its own key: given the key of a
 *   plural form, what all the forms of that message have in common, and nothing for any other key.
 */
export type Syntax = {
  references(message: string): string[] | undefined
  pluralOf?(key: string): string | undefined
}

/** The longest name a pack may give its language: it is shown in the app's own controls. */
export const NAME_LENGTH = 40

/** The longest message a pack may bring. */
export const MESSAGE_LENGTH = 10000

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const own = (messages: Messages, key: string): unknown =>
  Object.prototype.hasOwnProperty.call(messages, key) ? messages[key] : undefined

/**
 * The tags in a message, each with everything written in it and with which one of its kind it is
 * (`<b>#1`), so that a message has to have the same tags the same number of times. Nothing when a
 * tag is opened and not closed: what follows it, a value put in included, would be read as part of
 * the tag.
 */
export function tags(message: string): string[] | undefined {
  const found: string[] = []
  const count = new Map<string, number>()
  for (let at = message.indexOf("<"); at !== -1; at = message.indexOf("<", at + 1)) {
    if (!/[A-Za-z0-9/!?]/.test(message.charAt(at + 1))) continue
    const end = message.indexOf(">", at)
    if (end === -1) return undefined
    const tag = message.slice(at, end + 1)
    if (tag.indexOf("<", 1) !== -1) return undefined
    const nth = (count.get(tag) ?? 0) + 1
    count.set(tag, nth)
    found.push(`${tag}#${nth}`)
    at = end
  }
  return found
}

/** The messages a translation is held to: one message, or every plural form of one. */
export type Sources = { sources: string[]; exact: boolean }

/**
 * What of `source` the message under `key` translates. A plural form translates all the forms
 * of its message together: languages differ in how many forms they have, and in which of them
 * say the number.
 */
export function sourcesOf(key: string, source: Messages, syntax: Syntax): Sources | undefined {
  const plural = syntax.pluralOf?.(key)
  if (plural !== undefined) {
    const forms = Object.keys(source)
      .filter((other) => syntax.pluralOf!(other) === plural)
      .map((other) => own(source, other))
      .filter((form): form is string => typeof form === "string")
    if (forms.length > 0) return { sources: forms, exact: false }
  }
  const message = own(source, key)
  return typeof message === "string" ? { sources: [message], exact: true } : undefined
}

/**
 * Whether an app shows a translation: it says something, is no longer than a message may be, and
 * refers to exactly what the message it translates refers to. A plural form may refer to anything
 * some form of its message refers to.
 */
export function admits(translation: string, { sources, exact }: Sources, syntax: Syntax): boolean {
  if (translation.trim() === "" || translation.length > MESSAGE_LENGTH) return false
  const mine = syntax.references(translation)
  if (mine === undefined) return false
  const theirs = new Set<string>()
  for (const message of sources) {
    const references = syntax.references(message)
    if (references === undefined) return false
    for (const reference of references) theirs.add(reference)
  }
  const referred = new Set(mine)
  for (const reference of referred) if (!theirs.has(reference)) return false
  return !exact || referred.size === theirs.size
}

/** What of a pack's messages an app shows: those `source` has, referring to the same things. */
export function admit(messages: unknown, source: Messages, syntax: Syntax): Messages {
  const admitted: Messages = {}
  if (!isRecord(messages)) return admitted
  for (const [key, value] of Object.entries(messages)) {
    if (typeof value === "string") {
      const sources = sourcesOf(key, source, syntax)
      if (sources !== undefined && admits(value, sources, syntax)) admitted[key] = value
    } else {
      const group = own(source, key)
      if (isRecord(group)) admitted[key] = admit(value, group as Messages, syntax)
    }
  }
  return admitted
}

/** The language tag as browsers write it, or nothing when it is not one. */
export function canonical(tag: unknown) {
  if (typeof tag !== "string") return undefined
  try {
    return Intl.getCanonicalLocales(tag)[0]
  } catch {
    return undefined
  }
}

/** Text of at most `length` characters, or nothing. */
function text(value: unknown, length: number) {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  return trimmed !== "" && [...trimmed].length <= length ? trimmed : undefined
}

/**
 * The language packs left for `app` before it started. `source` is the app's own messages: the
 * language every message exists in. When two packs bring the same language, the first is read.
 *
 * An extension leaves every app's packs at the same addresses, so the name is what tells an app's
 * packs from another's: nothing on a page run locally says which app it is.
 */
export function readLanguagePacks(app: string, source: Messages, syntax: Syntax): Admitted[] {
  const queue: unknown = (globalThis as Record<string, unknown>)[QUEUE]
  if (!Array.isArray(queue)) return []
  const read: Admitted[] = []
  for (const pack of queue as unknown[]) {
    if (!isRecord(pack) || pack.protocol !== PROTOCOL || pack.app !== app) continue
    const code = canonical(pack.code)
    const name = text(pack.name, NAME_LENGTH)
    if (code === undefined || name === undefined) continue
    if (read.some(({ language }) => language.code === code)) continue
    read.push({ language: { code, name }, messages: admit(pack.messages, source, syntax) })
  }
  return read
}
