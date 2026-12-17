import { rm } from "node:fs/promises"
import { join, relative, resolve } from "node:path"

import { admits, type Messages } from "../core.js"
import { apps, flatten, languages, readMessages, translationPath, writeJson, writeMessages } from "./catalog.js"

/**
 * Removes the message at a dotted key, and the groups that leaves empty. A key may itself have dots
 * in it, so the way down is found in the messages, not by splitting the key.
 */
function remove(messages: Messages, key: string): boolean {
  for (const [name, message] of Object.entries(messages)) {
    if (typeof message === "string") {
      if (name !== key) continue
      delete messages[name]
      return true
    }
    if (key.startsWith(`${name}.`) && remove(message, key.slice(name.length + 1))) {
      if (Object.keys(message).length === 0) delete messages[name]
      return true
    }
  }
  return false
}

/**
 * Says what an app's translations owe it; run after the app's own messages changed. `source` is
 * where those messages are now, a JSON file or a directory of them: the app's repository is
 * wherever its translator keeps it. The list for a language is written beside the translation, as `<code>.todo.json`:
 *
 * - `added`: the app has it and the translation does not; shown in the app's language until it does
 * - `reworded`: translated from a message that has changed since (`<code>.translated-from.json`
 *   remembers what each translation was made from; comparing keys does not show this)
 * - `refused`: the app will not show it: it refers to other things than the app's message does (a
 *   value put in, a tag, another message), or the app's translation library could not read it
 * - `gone`: the app no longer has it
 *
 * `prune` also removes the messages that are gone. `accept` records the app's messages as they are
 * now as the ones the translation was made from, instead of listing. Returns how many translations
 * owe something.
 */
export async function sync(
  root: string,
  {
    app: name,
    source: sourcePath,
    language: onlyLanguage,
    prune = false,
    accept = false
  }: { app: string; source: string; language?: string; prune?: boolean; accept?: boolean }
) {
  let owing = 0
  const all = await languages(root, onlyLanguage)
  for (const app of await apps(root, name)) {
    const source = flatten(await readMessages(resolve(root, sourcePath)))
    if (source.size === 0) throw new Error(`${app.name}: no messages at ${sourcePath}`)
    const { syntax } = app

    /** What the plural forms of a message have in common, so that they count as one message. */
    const message = (key: string) => syntax.pluralOf?.(key) ?? key
    const forms = new Map<string, string[]>()
    for (const key of source.keys()) {
      if (syntax.pluralOf?.(key) !== undefined) forms.set(message(key), [...(forms.get(message(key)) ?? []), key])
    }
    /** The keys of the app's messages a translated key is held to: every form of a plural, or its own. */
    const sourceKeys = (key: string) =>
      (syntax.pluralOf?.(key) === undefined ? undefined : forms.get(message(key))) ?? [key]
    const hasSource = (key: string) => sourceKeys(key).every((one) => source.has(one))
    const shown = (key: string, translation: string) =>
      admits(
        translation,
        { sources: sourceKeys(key).map((one) => source.get(one)!), exact: !forms.has(message(key)) },
        syntax
      )

    for (const { code } of all) {
      const path = await translationPath(app, code)
      const fromPath = join(app.dir, `${code}.translated-from.json`)
      const todoPath = join(app.dir, `${code}.todo.json`)
      const tree = await readMessages(path)
      let translation = flatten(tree)
      const at = `${app.name} ${code}`

      let gone = [...translation.keys()].filter((key) => !hasSource(key))
      if (prune && gone.length > 0) {
        for (const key of gone) remove(tree, key)
        await writeMessages(path, tree)
        console.log(`${at}: removed ${gone.length} messages the app no longer has`)
        translation = flatten(tree)
        gone = []
      }
      const translated = new Set([...translation.keys()].map(message))

      if (accept) {
        if (translation.size === 0) continue
        const kept = [...source].filter(([key]) => translated.has(message(key)))
        await writeJson(fromPath, Object.fromEntries(kept))
        await rm(todoPath, { force: true })
        console.log(`${at}: recorded what ${kept.length} messages were translated from`)
        continue
      }

      const from = new Map(Object.entries((await readMessages(fromPath)) as Record<string, string>))
      const added = [...source.keys()].filter((key) => !translated.has(message(key)))
      const current = [...translation.keys()].filter(hasSource)
      const changed = (key: string) => from.get(key) !== undefined && from.get(key) !== source.get(key)
      const reworded = current.filter((key) => sourceKeys(key).some(changed))
      const refused = current.filter((key) => !shown(key, translation.get(key)!))

      console.log(
        `${at}: added ${added.length}, reworded ${reworded.length}, refused ${refused.length}, gone ${gone.length}`
      )
      if (added.length + reworded.length + refused.length + gone.length === 0) {
        await rm(todoPath, { force: true })
        continue
      }
      owing += 1
      /** The app's message beside its translation: under a plural form's own key, or all the forms. */
      const sourceOf = (key: string) =>
        source.get(key) ?? Object.fromEntries(sourceKeys(key).map((one) => [one, source.get(one)]))
      const was = (key: string) =>
        from.has(key) ? from.get(key) : Object.fromEntries(sourceKeys(key).map((one) => [one, from.get(one)]))
      await writeJson(todoPath, {
        added: Object.fromEntries(added.map((key) => [key, source.get(key)])),
        reworded: Object.fromEntries(
          reworded.map((key) => [key, { was: was(key), source: sourceOf(key), translation: translation.get(key) }])
        ),
        refused: Object.fromEntries(
          refused.map((key) => [key, { source: sourceOf(key), translation: translation.get(key) }])
        ),
        gone
      })
      console.log(`  ${relative(root, todoPath)} has the list`)
    }
  }
  return owing
}
