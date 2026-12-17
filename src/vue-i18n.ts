import { type Admitted, type Language, type Messages, readLanguagePacks as read, type Syntax, tags } from "./core.js"

/** What may be written in braces: a name, a place in a list, or text in quotes to be shown as it is. */
const PLACE = /^(?:[A-Za-z_][\w-]*|\d+|'[^'\n|\\]*')$/

/** Another message: `@:key`, `@.modifier:key`, or the key in braces. */
const LINKED = /@(?:\.[A-Za-z_]\w*)?:(?:\{\s*(?:[A-Za-z_][\w-]*|\d+|'[^'\n|\\{}]*')\s*\}|[A-Za-z_]\w*(?:[.-]\w+)*)/y

/**
 * Messages as vue-i18n writes them: `{value}` and `{0}` put a value in, `@:key` another message,
 * and the plural forms of a message are parts of it, separated by `|`.
 *
 * vue-i18n refuses to show a message it cannot read (a brace left open, an `@` that begins no
 * reference, an empty plural form), so only what is plainly well formed is admitted. An `@` in the
 * words of a message is written `{'@'}`.
 */
export const syntax: Syntax = {
  references(message) {
    const found: string[] = []
    for (let at = 0; at < message.length; at++) {
      const char = message[at]
      if (char === "}" || char === "\\") return undefined
      if (char === "{") {
        const end = message.indexOf("}", at)
        if (end === -1) return undefined
        const place = message.slice(at + 1, end).trim()
        if (!PLACE.test(place)) return undefined
        found.push(`{${place}}`)
        at = end
      } else if (char === "@") {
        LINKED.lastIndex = at
        const linked = LINKED.exec(message)
        if (linked === null) return undefined
        found.push(linked[0].replace(/\s+/g, ""))
        at = LINKED.lastIndex - 1
      }
    }
    if (message.split("|").some((form) => form.trim() === "")) return undefined
    const around = tags(message)
    return around === undefined ? undefined : [...found, ...around]
  }
}

/** As much of a vue-i18n instance as is used here; `createI18n` returns one in either of its modes. */
type VueI18n = {
  global: {
    availableLocales: string[]
    fallbackLocale: unknown
    getLocaleMessage(locale: string): unknown
    setLocaleMessage(locale: string, messages: Messages): void
  }
}

/**
 * The language packs left for `app`, to create the i18n with: put each one's `messages` into
 * `messages` under its `language.code`, leaving out a language the app has itself. `source` is
 * the app's own messages as written, not as a build step compiled them.
 */
export const readLanguagePacks = (app: string, source: Messages): Admitted[] => read(app, source, syntax)

/** The app's own messages: those vue-i18n has in its fallback language. */
function own(i18n: VueI18n): Messages {
  const set = i18n.global.fallbackLocale
  // A ref in composition mode, the value itself in legacy mode.
  const fallback = typeof set === "object" && set !== null && "value" in set ? set.value : set
  const messages = typeof fallback === "string" ? i18n.global.getLocaleMessage(fallback) : undefined
  if (typeof messages !== "object" || messages === null || Object.keys(messages).length === 0) {
    throw new Error(
      "i18n-sidecar: the app's messages in its fallback language are not in vue-i18n: " +
        "read the packs with `readLanguagePacks(app, source)` and add them yourself"
    )
  }
  return messages as Messages
}

/**
 * Adds the language packs left for `app` to a vue-i18n instance, and says which languages that
 * added. A language the app already has is left as it is.
 *
 * The packs are held to the app's messages in its fallback language, the one every message exists
 * in. An app whose messages are not there yet when this is called, that has no one fallback
 * language, or that compiles its messages in the build, reads the packs with `readLanguagePacks`
 * (given its messages as written) and adds them itself.
 */
export function addLanguagePacks(app: string, i18n: VueI18n): Language[] {
  const added: Language[] = []
  for (const { language, messages } of readLanguagePacks(app, own(i18n))) {
    if (i18n.global.availableLocales.includes(language.code)) continue
    i18n.global.setLocaleMessage(language.code, messages)
    added.push(language)
  }
  return added
}

export type { Admitted, Language, LanguagePack, Messages } from "./core.js"
