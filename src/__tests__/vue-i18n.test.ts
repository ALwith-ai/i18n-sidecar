import { createI18n } from "vue-i18n"

import { QUEUE } from "../core"
import { addLanguagePacks, readLanguagePacks, syntax } from "../vue-i18n"

const indonesian = {
  menu: { orders: "Pesanan", users: "Pengguna" },
  greeting: "Halo, {name}",
  pair: "{0} dan {1}",
  rules: "tidak ada aturan | {count} aturan",
  same: "Seperti @:menu.orders",
  rich: "Buka <b>{name}</b>"
}

const portuguese = {
  menu: { orders: "Pedidos", users: "Usuários" },
  greeting: "Olá, { name }",
  pair: "{1} e {0}",
  rules: "nenhuma regra | {count} regra | {count} regras",
  same: "Como @:menu.orders",
  rich: "Abrir <b>{name}</b>"
}

const leave = (messages: unknown, over: Record<string, unknown> = {}) =>
  vi.stubGlobal(QUEUE, [{ protocol: 1, app: "shop", code: "pt-BR", name: "Português", messages, ...over }])

const composition = () =>
  createI18n({
    legacy: false,
    locale: "id",
    fallbackLocale: "id",
    messages: { id: indonesian },
    missingWarn: false,
    fallbackWarn: false
  })

afterEach(() => vi.unstubAllGlobals())

describe("vue-i18n messages", () => {
  it("refer to the values, the messages and the tags in them", () => {
    expect(syntax.references("{ a } and {0} in <b class='x'>@:menu.orders</b> or @.lower:{'key'}, {'@'}")).toEqual([
      "{a}",
      "{0}",
      "@:menu.orders",
      "@.lower:{'key'}",
      "{'@'}",
      "<b class='x'>#1",
      "</b>#1"
    ])
  })

  it("are not read when vue-i18n could not show them", () => {
    for (const message of [
      "mail a@b.com",
      "me @ home",
      "x @: y",
      "a } b",
      "Olá {na me}",
      "{",
      "a | | b",
      "a |",
      "a\\b"
    ]) {
      expect(syntax.references(message), message).toBeUndefined()
    }
  })

  it("that are read can all be shown: vue-i18n itself is asked about every way of putting the pieces together", () => {
    const pieces = [
      "@",
      "@:",
      "@:a",
      "@:a.b",
      "@.upper:a",
      "@:{'a'}",
      "@:{a}",
      "@:(a)",
      "{",
      "}",
      "{a}",
      "{0}",
      "{'x'}",
      "{ a }",
      "{a b}",
      "{a.b}",
      "{a-b}",
      "{$a}",
      "{}",
      "{'}",
      "{'@'}",
      "{'{'}",
      "|",
      " | ",
      "%",
      "$",
      "\\",
      "'",
      "x",
      " ",
      ".",
      ":",
      "-",
      "\n",
      "<b>",
      "<",
      ">"
    ]
    const candidates = new Set<string>()
    for (const one of pieces) {
      candidates.add(one)
      for (const two of pieces) {
        candidates.add(one + two)
        for (const three of pieces) candidates.add(one + two + three)
      }
    }
    const read = [...candidates].filter((message) => syntax.references(message) !== undefined)
    const messages: Record<string, string> = { a: "A" }
    read.forEach((message, index) => (messages[`m${index}`] = message))
    const i18n = createI18n({
      legacy: false,
      locale: "x",
      messages: { x: messages },
      missingWarn: false,
      fallbackWarn: false,
      warnHtmlMessage: false
    })
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const thrown = read.filter((_, index) => {
      try {
        for (const count of [0, 1, 2, 5]) i18n.global.t(`m${index}`, { a: "A", x: "X", n: count }, count)
        return false
      } catch {
        return true
      }
    })
    warn.mockRestore()
    expect(thrown).toEqual([])
    // And they are not all refused: the usual ways of writing a message are read.
    expect(read.length).toBeGreaterThan(1000)
    for (const usual of ["{a}", "x | {a}", "@:a.b", "{'@'}", "<b>x", "x"]) expect(read).toContain(usual)
  })

  it("may have another number of plural forms, around the same values", () => {
    leave(portuguese)
    expect(readLanguagePacks("shop", indonesian)[0]!.messages).toEqual(portuguese)
  })

  it("are left out when they put in another value, link another message, or change a tag", () => {
    leave({
      greeting: "Olá, {name} {token}",
      same: "Como @:menu.users",
      rich: "Abrir <b onclick='x()'>{name}</b>",
      menu: { orders: "Pedidos", users: "<img src=x onerror=alert(1) " }
    })
    expect(readLanguagePacks("shop", indonesian)[0]!.messages).toEqual({ menu: { orders: "Pedidos" } })
  })
})

describe("a vue-i18n instance", () => {
  it("is given the pack's language, and speaks it", () => {
    leave(portuguese)
    const i18n = composition()
    expect(addLanguagePacks("shop", i18n)).toEqual([{ code: "pt-BR", name: "Português" }])
    expect(i18n.global.availableLocales).toContain("pt-BR")
    // Nothing changes until the language is chosen.
    expect(i18n.global.t("menu.orders")).toBe("Pesanan")

    i18n.global.locale.value = "pt-BR" as never
    expect(i18n.global.t("menu.orders")).toBe("Pedidos")
    expect(i18n.global.t("greeting", { name: "Ana" })).toBe("Olá, Ana")
    expect(i18n.global.t("pair", ["a", "b"])).toBe("b e a")
    expect(i18n.global.t("rules", { count: 3 }, 3)).toBe("3 regras")
    expect(i18n.global.t("same")).toBe("Como Pedidos")
  })

  it("says in its own language what the pack lacks", () => {
    leave({ menu: { orders: "Pedidos" } })
    const i18n = composition()
    addLanguagePacks("shop", i18n)
    i18n.global.locale.value = "pt-BR" as never
    expect(i18n.global.t("menu.orders")).toBe("Pedidos")
    expect(i18n.global.t("menu.users")).toBe("Pengguna")
  })

  it("works the same in the legacy mode", () => {
    leave(portuguese)
    const i18n = createI18n({ legacy: true, locale: "id", fallbackLocale: "id", messages: { id: indonesian } })
    addLanguagePacks("shop", i18n)
    i18n.global.locale = "pt-BR" as never
    expect(i18n.global.t("menu.users")).toBe("Usuários")
  })

  it("keeps a language it already has, and adds none when no pack was left", () => {
    leave({ menu: { orders: "Diubah" } }, { code: "id" })
    const i18n = composition()
    expect(addLanguagePacks("shop", i18n)).toEqual([])
    expect(i18n.global.t("menu.orders")).toBe("Pesanan")
    vi.unstubAllGlobals()
    expect(addLanguagePacks("shop", i18n)).toEqual([])
  })

  it("says so when the app has no one fallback language", () => {
    leave(portuguese)
    const i18n = createI18n({ legacy: false, locale: "id", fallbackLocale: false, messages: { id: indonesian } })
    expect(() => addLanguagePacks("shop", i18n)).toThrow("readLanguagePacks(app, source)")
  })
})
