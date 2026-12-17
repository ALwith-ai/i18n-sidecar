import i18next, { createInstance } from "i18next"

import { QUEUE } from "../core"
import { addLanguagePacks, readLanguagePacks, syntax } from "../i18next"

const english = {
  orders: "Orders",
  greeting: "Hello, {{name}}",
  price: "{{value, number}} each",
  open: "Open <b>{{name}}</b>",
  same: "Like $t(orders)",
  rules_one: "{{count}} rule",
  rules_other: "{{count}} rules"
}

const portuguese = {
  orders: "Pedidos",
  greeting: "Olá, {{ name }}",
  price: "{{value, number}} cada",
  open: "Abrir <b>{{name}}</b>",
  same: "Como $t(orders)",
  rules_one: "{{count}} regra",
  rules_other: "{{count}} regras"
}

const leave = (messages: unknown, over: Record<string, unknown> = {}) =>
  vi.stubGlobal(QUEUE, [{ protocol: 1, app: "shop", code: "pt-BR", name: "Português", messages, ...over }])

async function started(options: Record<string, unknown> = {}) {
  const i18n = createInstance()
  await i18n.init({ resources: { en: { translation: english } }, lng: "en", fallbackLng: "en", ...options })
  return i18n
}

afterEach(() => vi.unstubAllGlobals())

describe("i18next messages", () => {
  it("refer to the values, the messages and the tags in them", () => {
    expect(syntax.references("{{ a }} and {{b , number}} in <b>$t( key )</b>")).toEqual([
      "{{a}}",
      "{{b,number}}",
      "$t(key)",
      "<b>#1",
      "</b>#1"
    ])
  })

  it("are not read when a value, a message or a tag is opened and not closed", () => {
    for (const message of ["Hi {{name", "Like $t(orders", "<b>ok</b><img src=x onerror=alert(1) {{name}}"]) {
      expect(syntax.references(message), message).toBeUndefined()
    }
  })

  it("are left out when they slip a value in as it is behind a brace", async () => {
    // i18next reads `{{- name, }x}}` as one value, put in unescaped.
    leave({ greeting: "{{name}} {{- name, }x}}", price: "{{value, number}} {{secret, }x}}", orders: "Pedidos" })
    expect(readLanguagePacks("shop", english)[0]!.messages).toEqual({ orders: "Pedidos" })
  })

  it("are read in time in proportion to their length", () => {
    const started = performance.now()
    for (const piece of ["{{", "<a", "$t(", "{{a}}<b>"]) syntax.references(piece.repeat(200000))
    expect(performance.now() - started).toBeLessThan(1000)
  })

  it("may say the number in other plural forms than the app's language does", async () => {
    const source = {
      item_one: "One item",
      item_other: "{{count}} items",
      n_one: "{{count}} thing",
      n_other: "{{count}} things"
    }
    const russian = {
      item_one: "{{count}} товар",
      item_few: "{{count}} товара",
      item_many: "{{count}} товаров",
      item_other: "{{count}} товара"
    }
    leave({ ...russian, n_one: "Uma coisa", n_other: "{{count}} coisas" }, { code: "ru" })
    const i18n = createInstance()
    await i18n.init({ resources: { en: { translation: source } }, lng: "en", fallbackLng: "en" })
    addLanguagePacks("shop", i18n)
    await i18n.changeLanguage("ru")
    expect([1, 2, 5, 21].map((count) => i18n.t("item", { count }))).toEqual([
      "1 товар",
      "2 товара",
      "5 товаров",
      "21 товар"
    ])
    expect(i18n.t("n", { count: 1 })).toBe("Uma coisa")
  })

  it("are left out when they put in another value, format it otherwise, or wrap words in other tags", () => {
    leave({
      greeting: "Olá, {{name}} {{token}}",
      price: "{{value}} cada",
      open: "Abrir <a href='//x'>{{name}}</a>",
      same: "Como $t(greeting)",
      orders: "Pedidos"
    })
    expect(readLanguagePacks("shop", english)[0]!.messages).toEqual({ orders: "Pedidos" })
  })
})

describe("an i18next that has started", () => {
  it("is given the pack's language, and speaks it", async () => {
    leave(portuguese)
    const i18n = await started()
    expect(addLanguagePacks("shop", i18n)).toEqual([{ code: "pt-BR", name: "Português" }])
    await i18n.changeLanguage("pt-BR")
    expect(i18n.t("greeting", { name: "Ana" })).toBe("Olá, Ana")
    expect(i18n.t("rules", { count: 2 })).toBe("2 regras")
  })

  it("says in its own language what the pack lacks", async () => {
    leave({ orders: "Pedidos" })
    const i18n = await started()
    addLanguagePacks("shop", i18n)
    await i18n.changeLanguage("pt-BR")
    expect(i18n.t("orders")).toBe("Pedidos")
    expect(i18n.t("greeting", { name: "Ana" })).toBe("Hello, Ana")
  })

  it("changes to the pack's language even when the app names the languages it supports", async () => {
    leave(portuguese)
    const i18n = await started({ supportedLngs: ["en"] })
    addLanguagePacks("shop", i18n)
    await i18n.changeLanguage("pt-BR")
    expect(i18n.language).toBe("pt-BR")
    expect(i18n.t("orders")).toBe("Pedidos")
  })

  it.each([
    ["load: languageOnly", { load: "languageOnly" }],
    ["lowerCaseLng", { lowerCaseLng: true }],
    ["nonExplicitSupportedLngs", { supportedLngs: ["en"], nonExplicitSupportedLngs: true }],
    ["cleanCode", { cleanCode: true }]
  ])("speaks the pack's language however the app has i18next look languages up: %s", async (_, options) => {
    leave(portuguese)
    const i18n = await started(options)
    expect(addLanguagePacks("shop", i18n)).toHaveLength(1)
    await i18n.changeLanguage("pt-BR")
    expect(i18n.t("orders")).toBe("Pedidos")
  })

  it("leaves alone a language the app says it supports, loaded or not", async () => {
    leave(portuguese)
    const i18n = await started({ supportedLngs: ["en", "pt-BR"] })
    expect(addLanguagePacks("shop", i18n)).toEqual([])
  })

  it("keeps a language it already has, and adds none when no pack was left", async () => {
    leave({ orders: "Changed" }, { code: "en" })
    const i18n = await started()
    expect(addLanguagePacks("shop", i18n)).toEqual([])
    expect(i18n.t("orders")).toBe("Orders")
    vi.unstubAllGlobals()
    expect(addLanguagePacks("shop", i18n)).toEqual([])
  })

  it("translates the one namespace an app has, whatever its name", async () => {
    leave({ orders: "Pedidos" })
    const i18n = createInstance()
    await i18n.init({ resources: { en: { shop: english } }, lng: "en", fallbackLng: "en", defaultNS: "shop" })
    addLanguagePacks("shop", i18n)
    await i18n.changeLanguage("pt-BR")
    expect(i18n.t("orders")).toBe("Pedidos")
  })

  it("translates every namespace of an app that has several", async () => {
    const source = { common: { save: "Save" }, menu: { orders: "Orders", greeting: "Hello, {{name}}" } }
    leave({ common: { save: "Salvar" }, menu: { orders: "Pedidos", greeting: "Olá" }, other: { x: "y" } })
    const i18n = createInstance()
    await i18n.init({ resources: { en: source }, lng: "en", fallbackLng: "en", ns: ["common", "menu"] })
    expect(addLanguagePacks("shop", i18n)).toHaveLength(1)
    await i18n.changeLanguage("pt-BR")
    expect(i18n.t("save", { ns: "common" })).toBe("Salvar")
    expect(i18n.t("orders", { ns: "menu" })).toBe("Pedidos")
    expect(i18n.t("greeting", { ns: "menu", name: "Ana" })).toBe("Hello, Ana")
    expect(i18n.hasResourceBundle("pt-BR", "other")).toBe(false)
  })

  it("says so when i18next does not have the app's messages", async () => {
    leave({ menu: { orders: "Pedidos" } })
    const i18n = createInstance()
    await i18n.init({ lng: "en", fallbackLng: "en" })
    expect(() => addLanguagePacks("shop", i18n)).toThrow("readLanguagePacks(app, source)")
  })

  it("goes to the i18next an app imports, when the app made none of its own", async () => {
    leave({ orders: "Pedidos" })
    await i18next.init({ resources: { en: { translation: english } }, lng: "en", fallbackLng: "en" })
    expect(addLanguagePacks("shop")).toEqual([{ code: "pt-BR", name: "Português" }])
    await i18next.changeLanguage("pt-BR")
    expect(i18next.t("orders")).toBe("Pedidos")
  })
})
