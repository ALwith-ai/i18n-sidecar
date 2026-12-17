// How i18next writes a message. Apart from the adapter, so that the command can check translations
// in a repository that does not have i18next installed.
import { type Syntax, tags } from "./core.js"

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
