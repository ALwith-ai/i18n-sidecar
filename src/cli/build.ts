import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { join, relative, sep } from "node:path"

import { PROTOCOL, QUEUE } from "../core.js"
import { apps, exists, extension, readMessages, translationPath, writeJson } from "./catalog.js"
import { zip } from "./zip.js"

/** What the extension's manifest says unless `manifest` in `extension.json` says otherwise. */
const MANIFEST = { manifest_version: 3, minimum_chrome_version: "111" }

async function filesIn(dir: string, under = dir): Promise<string[]> {
  const found: string[] = []
  for (const entry of (await readdir(under, { withFileTypes: true })).toSorted((a, b) => (a.name < b.name ? -1 : 1))) {
    const path = join(under, entry.name)
    if (entry.isDirectory()) found.push(...(await filesIn(dir, path)))
    else found.push(relative(dir, path))
  }
  return found
}

/**
 * Builds the extension, in `dist/`: its manifest and one script per app. A script leaves the app's
 * packs, one per language, where the app reads them, and runs in the page before the app's own
 * scripts, so the languages are there at the first render. The scripts are loaded at the
 * extension's addresses, all of them at each: an app takes the packs left under its name. So the
 * extension does not say which apps there are, and a new app is not a new address for its users
 * to agree to. An app with no translation at all is not in the extension.
 *
 * `extension.json` gives the extension its name and version and lists its languages. What is in
 * `static/` is copied into the extension. With `zip`, the extension is also packed as
 * `extension-<version>.zip`, the file a store takes.
 */
export async function build(root: string, { zip: packed = false }: { zip?: boolean } = {}) {
  const { name, description, version, matches, languages: all, manifest } = await extension(root)

  const out = join(root, "dist")
  await rm(out, { recursive: true, force: true })
  await mkdir(join(out, "packs"), { recursive: true })
  if (await exists(join(root, "static"))) await cp(join(root, "static"), out, { recursive: true })
  const files: string[] = []
  for (const app of await apps(root)) {
    const pushes = []
    for (const language of all) {
      const { code } = language
      const messages = await readMessages(await translationPath(app, code))
      if (Object.keys(messages).length === 0) continue
      const pack = { protocol: PROTOCOL, app: app.name, code, name: language.name, messages }
      pushes.push(`;(globalThis.${QUEUE} ??= []).push(${JSON.stringify(pack)})\n`)
    }
    if (pushes.length === 0) continue
    const file = `packs/${app.name}.js`
    await writeFile(join(out, file), pushes.join(""))
    files.push(file)
  }
  const packs = files.length === 0 ? [] : [{ matches, js: files, run_at: "document_start", world: "MAIN" }]
  // An extension that does more than bring languages has scripts of its own: they stay, before these.
  const own = Array.isArray(manifest.content_scripts) ? (manifest.content_scripts as unknown[]) : []
  await writeJson(join(out, "manifest.json"), {
    ...MANIFEST,
    ...manifest,
    name,
    ...(description === undefined ? {} : { description }),
    version,
    content_scripts: [...own, ...packs]
  })
  console.log(`dist/ is "${name}" ${version}: ${all.length} language(s), ${files.length} app(s)`)

  if (packed) {
    const archive = `extension-${version}.zip`
    const files = []
    for (const file of await filesIn(out)) {
      files.push({ name: file.split(sep).join("/"), data: await readFile(join(out, file)) })
    }
    await writeFile(join(root, archive), zip(files))
    console.log(`${archive} is its upload`)
  }
}
