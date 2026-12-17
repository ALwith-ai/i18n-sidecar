#!/usr/bin/env node
import { parseArgs } from "node:util"

import { build } from "./build.js"
import { sync } from "./sync.js"

const USAGE = `i18n-sidecar: builds a browser extension that brings apps languages they do not ship

Run in a repository of translations (extension.json, apps/<app>/):

  i18n-sidecar sync <app> <messages>   what the app's translations owe it, in <code>.todo.json;
                                       <messages> is where the app's own messages are now
      --language <code>                only this language
      --prune                          also remove the messages the app no longer has
      --accept                         record the app's messages as the ones translated from
  i18n-sidecar build [--zip]           dist/, the extension, with every app and language;
                                       --zip also packs it for upload
`

/** The options each command takes. */
const COMMANDS = {
  sync: { language: { type: "string" }, prune: { type: "boolean" }, accept: { type: "boolean" } },
  build: { zip: { type: "boolean" } }
} as const

const [command, ...args] = process.argv.slice(2)
const root = process.cwd()

try {
  if (command === undefined || command === "help" || command === "--help" || command === "-h") {
    console.log(USAGE)
  } else if (command === "sync") {
    const { values, positionals } = parseArgs({ args, options: COMMANDS.sync, allowPositionals: true })
    const [app, source] = positionals
    if (app === undefined || source === undefined || positionals.length > 2) {
      throw new Error("sync takes an app and where its own messages are: sync acme.shop ../shop/src/locales/id.json")
    }
    const owing = await sync(root, { app, source, ...values })
    if (owing > 0) process.exitCode = 1
  } else if (command === "build") {
    const { values } = parseArgs({ args, options: COMMANDS.build })
    await build(root, values)
  } else {
    throw new Error(`no command ${command}\n\n${USAGE}`)
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 2
}
