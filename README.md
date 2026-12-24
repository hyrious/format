<h1>
  <img align="right" alt="100% AI-generated" src="https://img.shields.io/badge/100%25%20AI--generated-000000?style=flat-square">
  @hyrious/format
</h1>

An opinionated formatter for JavaScript, TypeScript, JSX and TSX.

This package bundles [`@stylistic/eslint-plugin`](https://github.com/eslint-stylistic/eslint-stylistic).

Try the [playground](https://hyrious.me/format/). To run it locally, use `npm ci` and `npm run dev`. The browser loads Oxc WASM from jsDelivr.

## Style

Preserve declaration line breaks and use `quoteProps: 'consistent'`.

Enable Go-style alignment with at least 2 leading manual alignments.

```js
let x = 0, y = 0
let start = 0,
    end   = 10

const headers = {
  'accept':     'application/json',
  'user-agent': 'hfmt',
}
```

Preserve line breaks in nested control flow. Both layouts stay as written.

```js
if (ready) while (running) {
  tick()
}

if (ready)
  while (running) {
    tick()
  }
```

Trailing semicolons for inline statements and ASI hazards.

```js
if (ready) run();

setup();
[1, 2, 3].forEach(log)
```

Single-line imports and exports. Type imports first, runtime imports in source order.

```ts
import type { Config } from './types'

import { load, save } from './config'

export { load, save }
```

## CLI

Use the latest [Node.js LTS](https://nodejs.org/en/download).

```sh
npm i -g @hyrious/format
```

**hfmt writes in place** and defaults to the current directory.

```sh
hfmt --check                           # Check without writing
hfmt src
hfmt "src/**/*.ts" "!**/fixtures/**"
hfmt --stdin-filepath app.ts < app.ts  # Print to stdout
hfmt --help
```

Directory scans respect `.gitignore` and `.hfmtignore`. Tabs stay tabs. Space indentation follows `--tab-size`, then `.editorconfig`, then 2 spaces.

## API

```sh
npm i @hyrious/format
```

```js
import { check, format } from '@hyrious/format'

const code = format('app.ts', 'let a=1,b=2;')
// => "let a = 1, b = 2\n"

check('app.ts', code) // => true
```

Both functions are synchronous. The filename selects the parser. Pass `{ tabSize: 4 }` as the third argument to override the default of 2 spaces.

If you're writing an editor plugin, pass the full path to `getFileInfo`.
The file doesn't have to exist yet.

```js
import { format, getFileInfo } from '@hyrious/format'

const { supported, ignored, tabSize } = getFileInfo(filename)
if (supported && !ignored) {
  text = format(filename, text, { tabSize })
}
```

Each call reads the nearest `.hfmtignore` up to the Git root and checks
`.gitignore` as a directory scan would. `tabSize` comes from `.editorconfig`
and is `undefined` if no indentation width is set.

## License

MIT @ [hyrious](https://github.com/hyrious)
