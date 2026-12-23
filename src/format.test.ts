import assert from 'node:assert/strict'
import { test } from 'node:test'
import parser from 'eslint-parser-oxc'
import { check as isFormatted, format } from './format.ts'

function syntax(text: string, filePath: string) {
  const ast = parser.parse(text, { filePath })
  return JSON.stringify(ast, (key, value) => ['start', 'end', 'loc', 'range', 'tokens', 'comments'].includes(key) ? undefined : value)
}

function checkRewrite(input: string, expected: string, file = 'example.ts', tabSize?: number) {
  const output = format(file, input, { tabSize })
  assert.equal(output, expected + '\n')
  assert.equal(format(file, output, { tabSize }), output)
  return output
}

function check(input: string, expected: string, file = 'example.js', tabSize?: number) {
  const output = checkRewrite(input, expected, file, tabSize)
  assert.equal(syntax(output, file), syntax(input, file))
}

test('keeps the original line breaks in declarations', () => {
  check('let a=1,b=2;', 'let a = 1, b = 2')
  check('let a=1,\nlonger    =   2;', 'let a = 1,\n    longer = 2')
  check('for(let a=1,b=2;a<b;a++) foo()', 'for (let a = 1, b = 2; a < b; a++) foo();')
})

test('aligns wrapped declarations independently of block indentation', () => {
  const input = 'function f(){\nlet first = 1,\n    last  = 2\nif(!first)first=last\n}'
  check(input, 'function f() {\n  let first = 1,\n      last  = 2\n  if (!first) first = last;\n}')
  check(input, 'function f() {\n    let first = 1,\n        last  = 2\n    if (!first) first = last;\n}', 'x.js', 4)
  assert.throws(() => format('x.js', input, { tabSize: 0 }), RangeError)
})

test('terminates inline bodies and respects ASI boundaries', () => {
  check('function f(x){\nif(x)return 1; // done\nreturn 2;\n}', `function f(x) {
  if (x) return 1; // done
  return 2
}`)
  check('if(x) foo(); else bar()', 'if (x) foo(); else bar();')
  check('foo();\n[1].map(f);', 'foo();\n[1].map(f)')
  check('while (busy());', 'while (busy());')
  check('for(let i=0;i<n;i++)run(i)', 'for (let i = 0; i < n; i++) run(i);')
  check('if(ok)run() // done\n;[1].map(f)', 'if (ok) run(); // done\n[1].map(f)')
  check('for (\n  ;\n  ;\n) break;', 'for (\n  ;\n  ;\n) break;')
})

test('preserves line breaks between nested control statements', () => {
  check('if(ready)while(running){\ntick()\n}', 'if (ready) while (running) {\n  tick()\n}')
  check('if(ready)\nwhile(running){\ntick()\n}', 'if (ready)\n  while (running) {\n    tick()\n  }')
  check('if(ok)for(let x of xs)if(x)run(x)', 'if (ok) for (let x of xs) if (x) run(x);')
  check('for(let x of xs) // filter\n\tif(x)run(x)', 'for (let x of xs) // filter\n\tif (x) run(x);')
})

test('moves leading semicolons without moving comments or blank lines', () => {
  check('foo()\n;[1,2,3].map()', 'foo();\n[1, 2, 3].map()')
  check('foo()\n;(bar)()', 'foo();\n(bar)()')
  check('foo() // done\n\n;[1]', 'foo(); // done\n\n[1]')
  check('foo()\n// next\n;[1]', 'foo();\n// next\n[1]')
  check('const x=1\n;[1]', 'const x = 1;\n[1]')
  assert.equal(format('x.js', ';[1]'), '[1]\n')
  assert.equal(format('x.js', 'if (x) {}\n;[1]'), 'if (x) {}\n[1]\n')
})

test('extends deliberate alignment from the start of a group', () => {
  check(`let foo  = 1
let bar  = 2
let buzz = 3
let longer=4

let a=1
let longerName    =   2`, `let foo    = 1
let bar    = 2
let buzz   = 3
let longer = 4

let a = 1
let longerName = 2`)
})

test('ignores natural, accidental and mid-group alignment', () => {
  check('let foo = 1\nlet bar = 2\nlet buzz=3', 'let foo = 1\nlet bar = 2\nlet buzz = 3')
  check('a = 1\nab=2', 'a = 1\nab = 2')
  check('let a = 1\nlet foo  = 2\nlet buzz = 3', 'let a = 1\nlet foo = 2\nlet buzz = 3')
})

test('formats nested values independently of the outer alignment', () => {
  check(`export const obj={
a:    1,
long: {
x :1,
yy:    2
}
}`, `export const obj = {
  a:    1,
  long: {
    x: 1,
    yy: 2
  }
}`)
})

test('aligns type annotations and skips untyped fields', () => {
  check(`class A {
a:    number
long: string
longer:boolean
x=1
yy=2
}`, `class A {
  a:      number
  long:   string
  longer: boolean
  x = 1
  yy = 2
}`, 'x.ts')
  check('interface T {\na :number\nlong:    string\n}', 'interface T {\n  a: number\n  long: string\n}', 'x.ts')
})

test('aligns adjacent assignments by source column', () => {
  check('const a  =1;\nconst 长名 =2;\n\nx.a    =1\nx.long =2', `const a  = 1
const 长名 = 2

x.a    = 1
x.long = 2`)
  check('const a:number =1\nconst longer   =3', 'const a: number = 1\nconst longer    = 3', 'x.ts')
})

test('joins module lists without swallowing comments', () => {
  check('import {\n a,\n b,\n}\nfrom "pkg"\nexport {\na,\nb,\n}', 'import { a, b } from "pkg"\nexport { a, b }')
  check('import {\n a, // hi\n b\n} from "pkg"', 'import {\n  a, // hi\n  b\n} from "pkg"')
  check('export *\nfrom "pkg"', 'export * from "pkg"')
})

test('provides parents for nested properties and handles TSX tokens', () => {
  check('const obj={x:1,nested:{a:true}}', 'const obj = { x: 1, nested: { a: true } }')
  check('const el=<div>{items.map(x=>x.id)}</div>', 'const el = <div>{items.map(x => x.id)}</div>', 'x.tsx')
})

test('preserves CRLF when adding or removing line breaks', () => {
  assert.equal(format('x.js', '\uFEFFconst x=1;\r\nif(x)run();\r\n'), '\uFEFFconst x = 1\r\nif (x) run();\r\n')
  for (const [input, expected] of [
    ['let a=1\r\nlet b=2', 'let a = 1\r\nlet b = 2\r\n'],
    ['import {\r\na\r\n} from "a"', 'import { a } from "a"\r\n'],
    ['import x from "x"\r\nimport type { A } from "a"', 'import type { A } from "a"\r\n\r\nimport x from "x"\r\n'],
  ]) {
    assert.equal(format('x.ts', input), expected)
    assert.ok(isFormatted('x.ts', expected))
  }
})

test('rejects malformed input', () => {
  assert.throws(() => format('x.js', 'let ='), SyntaxError)
})

test('quotes ordinary keys consistently within each object or type', () => {
  checkRewrite(`let x={a:1,'b-b':2,n:{a:1},c, ...d,[e]:2,f(){},1:1}`, `let x = { 'a': 1, 'b-b': 2, 'n': { a: 1 }, c, ...d, [e]: 2, f() {}, 1: 1 }`)
  checkRewrite(`let x={
a:     1,
"b-b": 2,
}`, `let x = {
  "a":   1,
  "b-b": 2,
}`)
  checkRewrite("interface Foo { 'a': string, b?: number }", "interface Foo { 'a': string, 'b'?: number }")
  checkRewrite('type X = { "a": string, b: number }', 'type X = { "a": string, "b": number }')
  check("let x = { ['a']: 1, b: 2 }", "let x = { ['a']: 1, b: 2 }")
})

test('groups type imports without reordering runtime dependencies', () => {
  checkRewrite(`import 'polyfill'
import type {
  Z
} from 'z'
import { type A, value } from 'a'
import type B from 'b'
import { type C } from 'c'
import 'setup'`, `import type { Z } from 'z'
import type B from 'b'

import 'polyfill'
import { type A, value } from 'a'
import { type C } from 'c'
import 'setup'`)
  checkRewrite("import type A from 'a'\nimport type B from 'b'", "import type A from 'a'\nimport type B from 'b'")
  check("import 'a'\n\nimport 'b'", "import 'a'\n\nimport 'b'")
})

test('keeps code after a moved type import out of preceding line comments', () => {
  checkRewrite("foo() // note\nimport type A from 'a'; bar()", "import type A from 'a'\n\nfoo() // note\nbar()")
  checkRewrite("import 'a' // note\nimport type T from 't'; import 'b'", "import type T from 't'\n\nimport 'a' // note\nimport 'b'")
})

test('preserves directives, comments and statement boundaries around imports', () => {
  checkRewrite(`#!/usr/bin/env node
// Header
'use client'
import 'a' // side effect
// Types
import type A from 'a' // local
foo()
import type B from 'b'
[1].map(f)`, `#!/usr/bin/env node
// Header
'use client'
// Types
import type A from 'a' // local
import type B from 'b'

import 'a' // side effect
foo();
[1].map(f)`)
})

test('checks source with the same filename and indentation options as format', () => {
  const input = 'const id = <T>(x: T) => x\n'
  assert.equal(format('id.ts', 'const id=<T>(x:T)=>x'), input)
  assert.equal(isFormatted('id.ts', input), true)
  assert.throws(() => isFormatted('id.tsx', input), SyntaxError)
  assert.throws(() => format('', input), TypeError)
  assert.equal(isFormatted('x.js', 'let a=1'), false)
  const code = format('x.js', 'function f(){\nreturn 1\n}', { tabSize: 4 })
  assert.equal(isFormatted('x.js', code), false)
  assert.equal(isFormatted('x.js', code, { tabSize: 4 }), true)
  assert.throws(() => isFormatted('x.js', 'let ='), SyntaxError)
})

test('keeps tab indentation and aligns declarations and values with spaces', () => {
  check('function f(){\n\tlet a    =1,\n\t    long =2\n\tif(a){\n\trun()\n\t}\n}', 'function f() {\n\tlet a    = 1,\n\t    long = 2\n\tif (a) {\n\t\trun()\n\t}\n}', 'x.ts', 4)
  check('const obj={\n\ta:    1,\n\tlong: 2\n}', 'const obj = {\n\ta:    1,\n\tlong: 2\n}')
  check('const s=`x\n\ty`\nif(x){\nrun()\n}', 'const s = `x\n\ty`\nif (x) {\n  run()\n}')
})
