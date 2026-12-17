import i18next, { type i18n as I18next } from "i18next"

import { type Admitted, type Language, type Messages, readLanguagePacks as read, type Syntax, tags } from "./core.js"

/**
 * What is written between each `open` and the first `close` after it. Nothing when one is opened
 * and not closed.
 */
function between(message: string, open: string, close: string): string[] | undefined {
  const found: string[] = []
  for (let at = message.indexOf(open); at !== -1;) {
    const end = message.indexOf(close, at + open.length)
    if (end === -1) return undefined
    found.push(message.slice(at + open.length, end))
    at = message.indexOf(open, end + close.length)
  }
  return found
}

/** A value or a message as i18next reads it: without the spaces around it and around its commas. */
const tidy = (written: string) =>
  written
    .split(",")
    .map((part) => part.trim())
    .join(",")

/**
 * Messages as i18next writes them: `{{value}}` puts a value in, `$t(key)` another message, and
 * each plural form is its own key (`rules_one`, `rules_other`). `{{- value}}`, which puts a value
 * in as it is, and `{{value, format}}` are other references than `{{value}}`.
 */
export const syntax: Syntax = {
  references(message) {
    const values = between(message, "{{", "}}")
    const nested = between(message, "$t(", ")")
    const around = tags(message)
    if (values === undefined || nested === undefined || around === undefined) return undefined
    return [...values.map((value) => `{{${tidy(value)}}}`), ...nested.map((key) => `$t(${tidy(key)})`), ...around]
  },
  pluralOf(key) {
    const form = /^(.+)_(?:zero|one|two|few|many|other)$/.exec(key)
    return form ? `${form[1]}_other` : undefined
  }
}

/**
 * The language packs left for `app`, to start i18next with: put each one's `messages` into
 * `resources` and its `language.code` into `supportedLngs`, leaving out a language the app has
 * itself. `source` is the app's own messages: those of the namespace the packs translate, or
 * all of them, under their namespaces.
 */
export const readLanguagePacks = (app: string, source: Messages): Admitted[] => read(app, source, syntax)

/** What i18next has of the app's own messages: those of its fallback language, by namespace. */
function own(i18n: I18next): Messages | undefined {
  const set: unknown = i18n.options.fallbackLng
  const fallback =
    typeof set === "string" ? set : Array.isArray(set) && set.length === 1 ? (set[0] as string) : undefined
  return fallback === undefined ? undefined : (i18n.getDataByLanguage(fallback) as Messages | undefined)
}

/**
 * Adds the language packs left for `app` to an i18next that has already started, and says which
 * languages that added. A language the app already has, or says it supports, is left as it is.
 *
 * The packs are held to the app's messages in its fallback language, the one every message exists
 * in. An app with one namespace is translated by a pack of that namespace's messages; an app with
 * several, by a pack with each namespace under its name.
 *
 * `i18n` is for an app that made an instance of its own (`createInstance`); without it, the packs
 * go to the one `import i18n from "i18next"` gives.
 *
 * An app whose messages are not there yet when this is called (they are fetched), or that has no
 * one fallback language, reads the packs with `readLanguagePacks` and adds them itself.
 */
export function addLanguagePacks(app: string, i18n: I18next = i18next): Language[] {
  const set: unknown = i18n.options.ns
  const has = own(i18n)
  const namespaces = has !== undefined ? Object.keys(has) : typeof set === "string" ? [set] : ((set as string[]) ?? [])
  const single = namespaces.length > 1 ? undefined : (namespaces[0] ?? "translation")
  const source = single === undefined ? has : has?.[single]
  if (source === undefined || typeof source === "string") {
    throw new Error(
      "i18n-sidecar: the app's messages in its fallback language are not in i18next: " +
        "read the packs with `readLanguagePacks(app, source)` and add them yourself"
    )
  }
  const added: Language[] = []
  const supported = i18n.options.supportedLngs
  const utils = i18n.services?.languageUtils
  for (const { language, messages } of readLanguagePacks(app, source)) {
    const { code } = language
    // Where i18next looks a language up depends on how the app set it up (`lowerCaseLng`,
    // `load: "languageOnly"`): the messages go where it will look.
    const written: string = utils?.formatLanguageCode(code) ?? code
    const part: string = utils?.getLanguagePartFromCode(written) ?? written
    const stored = i18n.options.load === "languageOnly" ? part : written
    if (i18n.getDataByLanguage(stored) !== undefined || (Array.isArray(supported) && supported.includes(stored)))
      continue
    const bundles = single === undefined ? messages : { [single]: messages }
    for (const [namespace, bundle] of Object.entries(bundles)) {
      if (typeof bundle !== "string") i18n.addResourceBundle(stored, namespace, bundle)
    }
    // An app that names the languages it supports would refuse to change to any other.
    if (Array.isArray(supported)) {
      for (const one of new Set([written, part])) {
        if (!supported.includes(one)) (supported as string[]).push(one)
      }
    }
    added.push(language)
  }
  return added
}

export type { Admitted, Language, LanguagePack, Messages } from "./core.js"
