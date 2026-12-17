import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { build } from "../cli/build"
import { exists } from "../cli/catalog"
import { sync } from "../cli/sync"
import { zip } from "../cli/zip"
import { QUEUE, readLanguagePacks } from "../core"
import { syntax } from "../vue-i18n"

// A repository of translations for one app: a vue-i18n app in Indonesian, translated into Portuguese.
const SOURCE = {
  menu: { orders: "Pesanan", customers: "Pelanggan", reports: "Laporan" },
  greeting: "Halo, {name}",
  help: 'Lihat <a href="/help">bantuan</a>'
}

const LANGUAGES = [
  { code: "pt-BR", name: "Português" },
  { code: "ja", name: "日本語" }
]

const EXTENSION = {
  name: "Language packs",
  version: "1.2.3",
  matches: ["https://*.acme.example/*"],
  languages: LANGUAGES,
  apps: { "acme.shop": "vue-i18n" }
}

let root: string
let messages: string
const owed = (options: { language?: string; prune?: boolean; accept?: boolean } = {}) =>
  sync(root, { app: "acme.shop", source: messages, ...options })
const json = (path: string, content: unknown) => writeFile(join(root, path), JSON.stringify(content))
const read = async (path: string) => JSON.parse(await readFile(join(root, path), "utf8"))

beforeEach(async () => {
  messages = "app/id.json"
  root = await mkdtemp(join(tmpdir(), "i18n-sidecar-"))
  await mkdir(join(root, "apps/acme.shop"), { recursive: true })
  await mkdir(join(root, "app"))
  await json("extension.json", EXTENSION)
  await json("app/id.json", SOURCE)
  vi.spyOn(console, "log").mockImplementation(() => {})
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
  delete (globalThis as Record<string, unknown>)[QUEUE]
})

describe("sync", () => {
  it("lists every message of an app that has no translation yet", async () => {
    expect(await owed()).toBe(2)
    const todo = await read("apps/acme.shop/pt-BR.todo.json")
    expect(Object.keys(todo.added)).toEqual(["menu.orders", "menu.customers", "menu.reports", "greeting", "help"])
  })

  it("tells added, reworded, refused and gone apart, and owes nothing once they are dealt with", async () => {
    await json("apps/acme.shop/pt-BR.json", {
      menu: { orders: "Pedidos", customers: "Clientes", old: "Antigo" },
      greeting: "Olá, {nome}",
      help: 'Veja a <a href="https://elsewhere.example">ajuda</a>'
    })
    await owed({ accept: true, language: "pt-BR" })
    await json("app/id.json", { ...SOURCE, menu: { ...SOURCE.menu, orders: "Semua pesanan" } })

    expect(await owed({ language: "pt-BR" })).toBe(1)
    const todo = await read("apps/acme.shop/pt-BR.todo.json")
    expect(Object.keys(todo.added)).toEqual(["menu.reports"])
    expect(todo.reworded).toEqual({
      "menu.orders": { was: "Pesanan", source: "Semua pesanan", translation: "Pedidos" }
    })
    expect(Object.keys(todo.refused)).toEqual(["greeting", "help"])
    expect(todo.gone).toEqual(["menu.old"])

    await owed({ prune: true, language: "pt-BR" })
    expect((await read("apps/acme.shop/pt-BR.json")).menu).toEqual({ orders: "Pedidos", customers: "Clientes" })

    await json("apps/acme.shop/pt-BR.json", {
      menu: { orders: "Todos os pedidos", customers: "Clientes", reports: "Relatórios" },
      greeting: "Olá, {name}",
      help: 'Veja a <a href="/help">ajuda</a>'
    })
    await owed({ accept: true, language: "pt-BR" })
    expect(await owed({ language: "pt-BR" })).toBe(0)
    expect(await exists(join(root, "apps/acme.shop/pt-BR.todo.json"))).toBe(false)
  })

  it("removes a message whose key has dots in it", async () => {
    await json("app/id.json", { "menu.orders": "Pesanan", group: { "a.b": "A" } })
    await json("apps/acme.shop/pt-BR.json", {
      "menu.orders": "Pedidos",
      "menu.old": "Antigo",
      group: { "a.b": "A", "c.d": "C" }
    })
    await owed({ prune: true, language: "pt-BR" })
    expect(await read("apps/acme.shop/pt-BR.json")).toEqual({ "menu.orders": "Pedidos", group: { "a.b": "A" } })
  })

  it("removes a file all of whose messages are gone", async () => {
    await mkdir(join(root, "apps/acme.shop/pt-BR"))
    await mkdir(join(root, "app/id"))
    await json("app/id/menu.json", { orders: "Pesanan" })
    messages = "app/id"
    await json("apps/acme.shop/pt-BR/menu.json", { orders: "Pedidos" })
    await json("apps/acme.shop/pt-BR/removed.json", { a: "A", b: "B" })
    await owed({ prune: true, language: "pt-BR" })
    expect(await exists(join(root, "apps/acme.shop/pt-BR/removed.json"))).toBe(false)
    expect(await owed({ language: "pt-BR" })).toBe(0)
  })

  it("removes what is gone and records the rest in one go", async () => {
    await json("apps/acme.shop/pt-BR.json", { menu: { orders: "Pedidos", old: "Antigo" } })
    await owed({ prune: true, accept: true, language: "pt-BR" })
    expect(await read("apps/acme.shop/pt-BR.json")).toEqual({ menu: { orders: "Pedidos" } })
    expect(await read("apps/acme.shop/pt-BR.translated-from.json")).toEqual({ "menu.orders": "Pesanan" })
  })

  it("counts the plural forms of a message as one message, and no other message with them", async () => {
    await json("app/en.json", { item: "Item", item_one: "One item", item_other: "{{count}} items" })
    messages = "app/en.json"
    await json("extension.json", { ...EXTENSION, apps: { "acme.shop": "i18next" } })
    await json("apps/acme.shop/pt-BR.json", {
      item_one: "{{count}} item",
      item_many: "{{count}} itens",
      item_other: "{{secret}}"
    })
    await owed({ language: "pt-BR" })
    const todo = await read("apps/acme.shop/pt-BR.todo.json")
    expect(Object.keys(todo.added)).toEqual(["item"])
    expect(Object.keys(todo.refused)).toEqual(["item_other"])
    expect(todo.gone).toEqual([])
  })

  it("records nothing for a language nothing is translated into", async () => {
    await owed({ accept: true })
    expect(await exists(join(root, "apps/acme.shop/ja.translated-from.json"))).toBe(false)
  })

  it("refuses an address a browser would not take", async () => {
    await json("extension.json", { ...EXTENSION, matches: ["shop.example"] })
    await expect(owed()).rejects.toThrow("shop.example is not an address")
  })

  it("refuses an app it was not told the translation library of", async () => {
    await json("extension.json", { ...EXTENSION, apps: { "acme.shop": "other" } })
    await expect(owed()).rejects.toThrow("the library of acme.shop is one of i18next, vue-i18n")
  })
})

describe("build", () => {
  beforeEach(async () => {
    await json("apps/acme.shop/pt-BR.json", { menu: { orders: "Pedidos" }, greeting: "Olá, {name}" })
    await json("apps/acme.shop/ja.json", { menu: { orders: "注文" } })
  })

  it("makes one extension whose script leaves every language's pack where the app reads it", async () => {
    await json("extension.json", {
      ...EXTENSION,
      description: "More languages",
      manifest: { icons: { "128": "icon.png" } }
    })
    await mkdir(join(root, "static"))
    await writeFile(join(root, "static/icon.png"), "png")
    await build(root)

    expect(await read("dist/manifest.json")).toEqual({
      manifest_version: 3,
      minimum_chrome_version: "111",
      icons: { "128": "icon.png" },
      name: "Language packs",
      description: "More languages",
      version: "1.2.3",
      content_scripts: [
        {
          matches: ["https://*.acme.example/*"],
          js: ["packs/acme.shop.js"],
          run_at: "document_start",
          world: "MAIN"
        }
      ]
    })
    expect(await exists(join(root, "dist/icon.png"))).toBe(true)

    // Run the script as the page would, and read the packs as the app would.
    new Function(await readFile(join(root, "dist/packs/acme.shop.js"), "utf8"))()
    expect(readLanguagePacks("acme.shop", SOURCE, syntax)).toEqual([
      {
        language: { code: "pt-BR", name: "Português" },
        messages: { menu: { orders: "Pedidos" }, greeting: "Olá, {name}" }
      },
      { language: { code: "ja", name: "日本語" }, messages: { menu: { orders: "注文" } } }
    ])
  })

  it("keeps the scripts an extension that does more has of its own", async () => {
    const own = { matches: ["https://shop.example/*"], js: ["tools.js"] }
    await json("extension.json", { ...EXTENSION, manifest: { content_scripts: [own], permissions: ["storage"] } })
    await build(root)
    const manifest = await read("dist/manifest.json")
    expect(manifest.permissions).toEqual(["storage"])
    expect(manifest.content_scripts).toHaveLength(2)
    expect(manifest.content_scripts[0]).toEqual(own)
  })

  it("leaves out an app that is not translated into any language", async () => {
    await rm(join(root, "apps/acme.shop/pt-BR.json"))
    await rm(join(root, "apps/acme.shop/ja.json"))
    await build(root)
    expect((await read("dist/manifest.json")).content_scripts).toEqual([])
  })

  it("needs a name and a version a browser takes", async () => {
    await json("extension.json", { ...EXTENSION, name: " " })
    await expect(build(root)).rejects.toThrow("extension.json needs a name")
    await json("extension.json", { ...EXTENSION, version: "1.2.3-beta" })
    await expect(build(root)).rejects.toThrow("extension.json needs a version")
  })

  it("says what an app would not take of a language, instead of building it", async () => {
    const withLanguage = (language: object) => json("extension.json", { ...EXTENSION, languages: [language] })
    await withLanguage({ code: "pt_BR", name: "Português" })
    await expect(build(root)).rejects.toThrow("pt_BR is not a language tag")
    await withLanguage({ code: "pt-br", name: "Português" })
    await expect(build(root)).rejects.toThrow("write pt-br as pt-BR")
    await withLanguage({ code: "pt-BR", name: "P".repeat(41) })
    await expect(build(root)).rejects.toThrow("the name of pt-BR is longer than 40")
    await json("extension.json", { ...EXTENSION, languages: [LANGUAGES[0], LANGUAGES[0]] })
    await expect(build(root)).rejects.toThrow("lists pt-BR twice")
  })

  it("packs the extension into an archive other tools can open", async () => {
    await build(root, { zip: true })
    const listing = execFileSync("unzip", ["-Z1", join(root, "extension-1.2.3.zip")], { encoding: "utf8" })
    expect(listing.trim().split("\n")).toEqual(["manifest.json", "packs/acme.shop.js"])
    execFileSync("unzip", ["-tq", join(root, "extension-1.2.3.zip")])
  })
})

describe("zip", () => {
  it("makes the same archive from the same files", () => {
    const files = [{ name: "a/b.txt", data: Buffer.from("text ".repeat(100)) }]
    expect(zip(files).equals(zip(files))).toBe(true)
  })
})
