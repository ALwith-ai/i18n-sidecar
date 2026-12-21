import { readdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { canonical, type Messages, NAME_LENGTH, type Syntax } from "../core.js"
import { syntax as i18next } from "../i18next-syntax.js"
import { syntax as vueI18n } from "../vue-i18n.js"

/** The translation libraries an app can say it uses, each with the way it writes messages. */
export const SYNTAXES: Record<string, Syntax> = { i18next, "vue-i18n": vueI18n }

/** A language the extension brings, as a language menu shows it. */
export type ExtensionLanguage = { code: string; name: string }

/**
 * The extension (`extension.json`): what the browser calls it, its version, the addresses it
 * leaves packs at (`matches`: every app's, together, so that it does not list its apps), the
 * languages it brings, the apps it translates (`apps`), and, in `manifest`, anything more its manifest is to say (icons, a browser's own settings).
 */
export type Extension = {
  name: string
  description?: string
  version: string
  matches: string[]
  languages: ExtensionLanguage[]
  manifest: Record<string, unknown>
}

/**
 * One app the extension translates: listed in `extension.json` under `apps`, by the name it reads
 * packs under, with the translation library it uses; and a directory of that name under `apps/`.
 *
 * - `<code>.json` or `<code>/`: a translation, shaped like the app's own messages: a JSON file, or
 *   a directory of them.
 * - `<code>.translated-from.json`: the source messages that translation was made from.
 */
export type App = { name: string; dir: string; syntax: Syntax }

export const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false
  )

export const readJson = async (path: string): Promise<unknown> => JSON.parse(await readFile(path, "utf8"))

export const writeJson = (path: string, content: unknown) => writeFile(path, `${JSON.stringify(content, null, 2)}\n`)

/** A web address as an extension's manifest writes the ones it runs at: scheme, host, path. */
const MATCH = /^(https?|\*):\/\/(\*|(\*\.)?[^/*]+)\/.*$/

const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== ""

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

export async function extension(root: string): Promise<Extension> {
  const path = join(root, "extension.json")
  if (!(await exists(path)))
    throw new Error("extension.json is missing: it names the extension and lists its languages")
  const { name, description, version, matches, languages, manifest } = (await readJson(path)) as Record<string, unknown>
  if (!isText(name)) throw new Error("extension.json needs a name: it is what the browser calls the extension")
  // What browsers take as a version: one to four numbers up to 65535, written without leading zeros.
  const numbers = typeof version === "string" ? version.split(".") : []
  if (
    numbers.length < 1 ||
    numbers.length > 4 ||
    !numbers.every((n) => /^(0|[1-9]\d{0,4})$/.test(n) && Number(n) < 65536)
  ) {
    throw new Error("extension.json needs a version, of one to four numbers: 1.4.0")
  }
  if (!Array.isArray(matches) || matches.length === 0 || !matches.every(isText)) {
    throw new Error("extension.json needs matches: the addresses its apps are served at")
  }
  const odd = matches.find((match) => !MATCH.test(match))
  if (odd !== undefined) throw new Error(`extension.json: ${odd} is not an address like https://*.example.com/*`)
  const listed = Array.isArray(languages) && languages.length > 0
  if (!listed || !languages.every((one) => isText(one?.code) && isText(one.name))) {
    throw new Error("extension.json needs languages: a list, each with a code and a name")
  }
  // What an app would not take is said here, where it can be put right.
  const seen = new Set<string>()
  for (const language of languages as ExtensionLanguage[]) {
    const { code } = language
    const tag = canonical(code)
    if (tag === undefined) throw new Error(`extension.json: ${code} is not a language tag`)
    if (tag !== code) throw new Error(`extension.json: write ${code} as ${tag}`)
    if (seen.has(tag)) throw new Error(`extension.json lists ${tag} twice`)
    seen.add(tag)
    if ([...language.name.trim()].length > NAME_LENGTH)
      throw new Error(`extension.json: the name of ${tag} is longer than ${NAME_LENGTH}`)
  }
  return {
    name,
    description: isText(description) ? description : undefined,
    version: version as string,
    matches,
    languages: languages as ExtensionLanguage[],
    manifest: isRecord(manifest) ? manifest : {}
  }
}

export async function languages(root: string, only?: string): Promise<ExtensionLanguage[]> {
  const { languages: found } = await extension(root)
  if (only !== undefined && !found.some((language) => language.code === only)) throw new Error(`no language ${only}`)
  return only === undefined ? found : found.filter((language) => language.code === only)
}

export async function apps(root: string, only?: string): Promise<App[]> {
  const { apps: listed } = (await readJson(join(root, "extension.json"))) as Record<string, unknown>
  if (!isRecord(listed) || Object.keys(listed).length === 0) {
    throw new Error(
      'extension.json needs apps: each app\'s name with its translation library, { "acme.shop": "i18next" }'
    )
  }
  const found: App[] = []
  for (const [name, library] of Object.entries(listed).toSorted(([a], [b]) => (a < b ? -1 : 1))) {
    const syntax = typeof library === "string" && Object.hasOwn(SYNTAXES, library) ? SYNTAXES[library] : undefined
    if (syntax === undefined) {
      throw new Error(`extension.json: the library of ${name} is one of ${Object.keys(SYNTAXES).join(", ")}`)
    }
    found.push({ name, dir: join(root, "apps", name), syntax })
  }
  if (only !== undefined && !found.some((app) => app.name === only)) throw new Error(`no app ${only}`)
  return only === undefined ? found : found.filter((app) => app.name === only)
}

/** Where an app's translation into a language is: one file, or a directory of files. */
export async function translationPath(app: App, code: string) {
  const single = join(app.dir, `${code}.json`)
  return (await exists(single)) || !(await exists(join(app.dir, code))) ? single : join(app.dir, code)
}

/** The messages at a path: those of one file, or of a directory with one entry per file in it. */
export async function readMessages(path: string): Promise<Messages> {
  if (!(await exists(path))) return {}
  if (path.endsWith(".json")) return (await readJson(path)) as Messages
  if (!(await stat(path)).isDirectory()) throw new Error(`${path} is neither a .json file nor a directory of them`)
  const messages: Messages = {}
  for (const file of (await readdir(path)).filter((name) => name.endsWith(".json")).toSorted()) {
    messages[file.replace(/\.json$/, "")] = (await readJson(join(path, file))) as Messages
  }
  return messages
}

/** Writes messages back the way `readMessages` found them. */
export async function writeMessages(path: string, messages: Messages) {
  if (path.endsWith(".json")) return writeJson(path, messages)
  for (const [name, content] of Object.entries(messages)) await writeJson(join(path, `${name}.json`), content)
  // A file all of whose messages were removed goes with them.
  for (const file of (await readdir(path)).filter((name) => name.endsWith(".json"))) {
    if (!Object.hasOwn(messages, file.replace(/\.json$/, ""))) await rm(join(path, file))
  }
}

/** Every message as a dotted key, with what it says. */
export function flatten(messages: Messages, path = "", into = new Map<string, string>()) {
  for (const [key, message] of Object.entries(messages)) {
    const at = path === "" ? key : `${path}.${key}`
    if (typeof message === "string") into.set(at, message)
    else if (isRecord(message)) flatten(message as Messages, at, into)
  }
  return into
}
