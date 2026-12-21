# i18n-sidecar

Lets a web app be shown in a language it does not ship. The language rides beside the app instead
of inside it: it comes as a _language pack_, left for the app by a browser extension the user chose
to install. An app nobody left a pack for is exactly the app it was: no extra language, no request,
no trace.

- The app's repository, build and servers hold only its own languages.
- A pack is data, never code, and the app's own translation library shows it: nothing rewrites the page.
- One package: the part an app reads packs with, and a command that builds the extension.

It works with [i18next](https://www.i18next.com) (React and others) and
[vue-i18n](https://vue-i18n.intlify.dev); another library is one small adapter.

```sh
npm install i18n-sidecar
```

## How it works

Before the page's own scripts run, the extension leaves a pack on a list:

```js
;(globalThis.__languagePacks ??= []).push({
  protocol: 1,
  app: "acme.shop", // the name the app reads packs under
  code: "pt-BR", // a BCP 47 language tag
  name: "Português", // its name, written in the language itself
  messages: { menu: { orders: "Pedidos" } }
})
```

The app reads the list once, when it starts. Nothing is fetched or waited for, so the first render
already has the language.

A pack is data from outside, so only what cannot do more than change a message is admitted:

- a message the app also has, of at most 10,000 characters;
- referring to exactly the same things: the values put into it, the tags around its words (each
  with everything written in it, the same number of times), other messages;
- that the app's translation library can read: nothing opened and left open.

A plural form is held to all the forms of its message together, since languages differ in how many
forms they have and in which of them say the number. The rest is left out, and what a pack lacks is
shown in the app's own language. An app and a pack therefore never have to be released together.

## In the app

Choose the name the app reads packs under: its directory under `apps/` in the extension's
repository. An extension leaves every app's packs at the same addresses, and nothing on a page run
locally says which app it is, so the name is what tells them apart.

### React, with i18next

```ts
import { addLanguagePacks } from "i18n-sidecar/i18next"

import id from "./locales/id.json"

await i18n.use(initReactI18next).init({ resources: { id: { translation: id } }, lng: "id", fallbackLng: "id" })

const added = addLanguagePacks("acme.shop")
```

An app that made an i18next of its own (`createInstance`) passes it too:
`addLanguagePacks("acme.shop", i18n)`.

An app with several namespaces is translated by a pack with each namespace under its name.

### Vue, with vue-i18n

```ts
import { addLanguagePacks } from "i18n-sidecar/vue-i18n"

import id from "./locales/id.json"

const i18n = createI18n({ legacy: false, locale: "id", fallbackLocale: "id", messages: { id } })

const added = addLanguagePacks("acme.shop", i18n)
```

### The app's own messages

A pack is held to the app's messages in its fallback language (`fallbackLng`, `fallbackLocale`):
the one every message exists in. Whatever other languages the app ships stay as they are.

`addLanguagePacks` reads those messages from the translation library. Where they are not there to
be read, use `readLanguagePacks(app, source)` instead, given the messages as written, and add what
it returns yourself:

- they are fetched, and not there yet at the start;
- the app has no one fallback language;
- a build step compiles them ahead of time (`@intlify/unplugin-vue-i18n`) into functions. Keep the
  message compiler in the build, because a pack's messages arrive as text.

### What the app does with it

`added` is the languages the packs brought: `{ code, name }` each. The app:

- lists them in its language menu after its own, and changes language when one is chosen
  (`i18n.changeLanguage(code)`, or `i18n.global.locale.value = code`);
- keeps the choice in the browser (`localStorage`), and applies it at the next start only if that
  language is there again;
- does not change language because a pack is there: a pack is one more language to choose;
- keeps the chosen language out of what it sends its server, if the server is not to know of it.

`readLanguagePacks(app, source)` returns each language with its admitted messages, to put into
`resources` or `messages`. Leave out a language the app has itself; `addLanguagePacks` does.

### Other translation libraries

`readLanguagePacks(app, source, syntax)` from the package root takes a `Syntax`: what a message
refers to (`references`, which returns nothing for a message the library could not show), and, for
libraries that keep each plural form under its own key, what the forms of one message have in
common (`pluralOf`). The two adapters are that and a few lines.

## The extension

The translations live in a repository of their own, and the `i18n-sidecar` command builds them
into one extension, with every language for every app:

```
extension.json                  the extension: its name, version, addresses, languages and apps
apps/
  acme.shop/                    the name the app reads packs under
    pt-BR.json                  a translation, or a directory pt-BR/ of files
    pt-BR.translated-from.json  written by the command
    es.json                     another language: one more file
static/                         optional: files copied into the extension
```

`extension.json`: `name` and `description` are what the browser calls the extension, and
`languages` is each language as a language menu shows it. `manifest`, if there, is more for the
extension's manifest (`icons`, …). An extension that does more than bring languages puts the rest
of itself there and in `static/`: its own `content_scripts` are kept, before the ones built here.

```json
{
  "name": "Acme language packs",
  "description": "More languages for Acme's apps",
  "version": "1.0.0",
  "matches": ["https://*.acme.example/*", "http://localhost/*"],
  "languages": [
    { "code": "pt-BR", "name": "Português" },
    { "code": "es", "name": "Español" }
  ],
  "apps": { "acme.shop": "vue-i18n" }
}
```

`matches` are the addresses the extension leaves packs at
([match patterns](https://developer.chrome.com/docs/extensions/develop/concepts/match-patterns)):
every app's, together. A pattern for the whole organisation (`https://*.acme.example/*`) keeps the
extension from listing its apps, and lets a new app be added without a new address: when an
extension asks for a new address, the browser turns it off until its user agrees again. An address
without a port covers every port, so `http://localhost/*` is every app run locally. Every page at
these addresses is given every app's packs; an app takes the ones left under its name.

`apps` lists each app by the name it reads packs under, with its translation library: `i18next`
or `vue-i18n`. Its translations are in the directory of that name under `apps/`.

A translation has the shape of the app's own messages: one JSON file, or a directory of them.

### Commands

```sh
i18n-sidecar sync <app> <messages>   # what the app's translations owe it
i18n-sidecar sync ... --language pt-BR   # only this language
i18n-sidecar sync ... --prune            # also remove the messages the app no longer has
i18n-sidecar sync ... --accept           # record the app's messages as the ones translated from
i18n-sidecar build [--zip]               # dist/, the extension; --zip also packs it for upload
```

`<messages>` is where the app's own messages are now, in its fallback language: a JSON file or a
directory of them, wherever the app's repository is checked out.

```sh
i18n-sidecar sync acme.shop ~/code/shop/src/locales/id.json
```

`sync` writes `<code>.todo.json` beside a translation that owes something, and exits with 1:

- `added`: the app has it and the translation does not. Shown in the app's language until it does.
- `reworded`: translated from a message that has changed since.
- `refused`: the app will not show it: it refers to other things than the app's message does, or
  the app's translation library could not read it. In vue-i18n an `@` in the words of a message is
  written `{'@'}`.
- `gone`: the app no longer has it.

After an app's messages change: `sync`, deal with the list, `sync --accept`, raise the version in
`extension.json`, `build --zip`, and upload `extension-<version>.zip`. Published through a
browser's extension store, the extension updates itself in its users' browsers.

To try the extension without a store: `build`, then load `dist/` as an unpacked extension.

### Browsers

The scripts run in the page's own world at `document_start`, which Chrome and Edge 111 and Firefox
128 can do. To publish for Firefox, put its `browser_specific_settings` into `manifest` in
`extension.json`. Firefox does not take a port in an address in `matches`.

## Development

```sh
bun install
bun run check
bun run test
bun run build
```

## License

MIT
