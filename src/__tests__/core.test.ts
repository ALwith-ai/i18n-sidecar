import { type Messages, MESSAGE_LENGTH, QUEUE, readLanguagePacks, type Syntax, tags } from "../core"

/** A syntax of the simplest kind: `%name` puts a value in, and plural forms are keys. */
const syntax: Syntax = {
  references: (message) => message.match(/%\w+/g) ?? [],
  pluralOf: (key) =>
    /_(one|few|many|other)$/.test(key) ? `${key.replace(/_(one|few|many|other)$/, "")}_other` : undefined
}

const source: Messages = {
  menu: { orders: "Orders", open: "Open %name" },
  rules_one: "One rule",
  rules_other: "%count rules of %owner"
}

const pack = (over: Record<string, unknown> = {}) => ({
  protocol: 1,
  app: "shop",
  code: "pt-BR",
  name: "Português",
  messages: {},
  ...over
})

function read(...packs: unknown[]) {
  vi.stubGlobal(QUEUE, packs)
  return readLanguagePacks("shop", source, syntax)
}

afterEach(() => vi.unstubAllGlobals())

describe("reading language packs", () => {
  it("reads a language with the messages the app has", () => {
    const messages = { menu: { orders: "Pedidos", open: "Abrir %name" }, rules_other: "%count regras de %owner" }
    expect(read(pack({ messages }))).toEqual([{ language: { code: "pt-BR", name: "Português" }, messages }])
  })

  it("reads nothing when nothing was left, or what was left is not a list", () => {
    expect(readLanguagePacks("shop", source, syntax)).toEqual([])
    vi.stubGlobal(QUEUE, { length: 1, 0: pack() })
    expect(readLanguagePacks("shop", source, syntax)).toEqual([])
  })

  it("passes over a pack for another app, of another protocol, or that names no language", () => {
    expect(
      read(
        pack({ app: "other" }),
        pack({ protocol: 2 }),
        pack({ code: "not a language" }),
        pack({ code: 7 }),
        null,
        "pt-BR"
      )
    ).toEqual([])
  })

  it("passes over a pack whose language has no name, or one too long to show", () => {
    expect(read(pack({ name: " " }), pack({ name: "P".repeat(41) }), pack({ name: undefined }))).toEqual([])
    expect(read(pack({ name: "P".repeat(40) }))).toHaveLength(1)
  })

  it("writes the tag the way browsers do, and takes nothing else about the language", () => {
    expect(read(pack({ code: "pt-br", name: " Português ", short: "PT" }))[0]!.language).toEqual({
      code: "pt-BR",
      name: "Português"
    })
  })

  it("reads the first of two packs that bring the same language", () => {
    const both = read(pack({ name: "First" }), pack({ name: "Second" }), pack({ code: "fr", name: "Français" }))
    expect(both.map(({ language }) => language.name)).toEqual(["First", "Français"])
  })

  it("leaves out the messages the app does not have, and what is not a message", () => {
    // As it arrives: parsed, so that `__proto__` is a key like any other.
    const messages: unknown = JSON.parse(
      `{"menu":{"orders":"Pedidos","extra":"a mais","open":["Abrir"]},"rules_other":" ","other":{"deep":"a mais"},"__proto__":{"polluted":"yes"}}`
    )
    const [read1] = read(pack({ messages }))
    expect(read1!.messages).toEqual({ menu: { orders: "Pedidos" } })
    expect((read1!.messages as Record<string, unknown>).polluted).toBeUndefined()
  })

  it("leaves out a message that refers to other things than the app's does", () => {
    const messages = { menu: { orders: "Pedidos %secret", open: "Abrir" }, open2: "x" }
    expect(read(pack({ messages }))[0]!.messages).toEqual({ menu: {} })
    // The same value twice is the same reference.
    expect(read(pack({ messages: { menu: { open: "%name, %name" } } }))[0]!.messages).toEqual({
      menu: { open: "%name, %name" }
    })
  })

  it("holds a plural form to all the forms of its message: languages differ in which say the number", () => {
    const messages = {
      rules_one: "%count regra",
      rules_few: "%count regras de %owner",
      rules_many: "regras",
      rules_other: "regras de %secret",
      name_other: "x"
    }
    expect(read(pack({ messages }))[0]!.messages).toEqual({
      rules_one: "%count regra",
      rules_few: "%count regras de %owner",
      rules_many: "regras"
    })
  })

  it("leaves out a message longer than a message may be, and one the library could not show", () => {
    const refusing: Syntax = { references: (message) => (message.includes("!") ? undefined : []) }
    vi.stubGlobal(QUEUE, [pack({ messages: { menu: { orders: "x".repeat(MESSAGE_LENGTH + 1), open: "Abrir!" } } })])
    expect(readLanguagePacks("shop", source, refusing)[0]!.messages).toEqual({ menu: {} })
  })

  it("takes nothing in place of a list", () => {
    vi.stubGlobal(QUEUE, [pack({ messages: { steps: { 0: "x", length: "y" }, menu: { orders: "Pedidos" } } })])
    const withList = { ...source, steps: ["a", "b"] } as unknown as Messages
    expect(readLanguagePacks("shop", withList, syntax)[0]!.messages).toEqual({ menu: { orders: "Pedidos" } })
  })

  it("takes no message where the app has a group, and no group where the app has a message", () => {
    expect(read(pack({ messages: { menu: "Menu", rules_one: { a: "b" } } }))[0]!.messages).toEqual({})
  })
})

describe("the tags in a message", () => {
  it("are told apart by everything written in them, and counted", () => {
    expect(tags(`a <b>b</b> <b>c</b> <a href="/x">d</a> 1 < 2`)).toEqual([
      "<b>#1",
      "</b>#1",
      "<b>#2",
      "</b>#2",
      `<a href="/x">#1`,
      "</a>#1"
    ])
  })

  it("are not read when one is left open: what follows would be part of it", () => {
    expect(tags("<b>ok</b><img src=x onerror=alert(1) ")).toBeUndefined()
    expect(tags("<a <b>")).toBeUndefined()
  })
})
