# Format

An opinionated JavaScript/TypeScript code formatter that focuses on:

- **ASI (Automatic Semicolon Insertion) compliance**: Automatically inserts semicolons following JavaScript's ASI rules
- **Improved readability**: Adds whitespace around operators, after commas, etc.
- **Structure preservation**: Maintains existing newlines and indentation patterns

## Features

### Semicolon Insertion
The formatter follows JavaScript's Automatic Semicolon Insertion rules to add semicolons where they would be automatically inserted by the JavaScript engine:

```javascript
// Before
let x = 1
console.log(x)
return 42

// After  
let x = 1;
console.log(x);
return 42;
```

### Whitespace Formatting
Adds consistent spacing for better readability:

```javascript
// Before
let x=1+2*3
func(a,b,c)
let arr=[1,2,3]
let obj={name:"test",value:42}

// After
let x = 1 + 2 * 3;
func(a, b, c);
let arr = [1, 2, 3];
let obj = {name: "test", value: 42};
```

### Structure Preservation
Maintains your code's existing structure and indentation:

```javascript
// Before
function example() {
  if (condition) {
    let x=1
    console.log(x)
  }
}

// After
function example() {
  if (condition) {
    let x = 1;
    console.log(x);
  }
}
```

## Installation

```bash
npm install
```

## Usage

### Command Line

```bash
# Format and output to stdout
node src/cli.js script.js

# Format and write to a new file
node src/cli.js script.js -o formatted.js

# Format in place (overwrite original file)
node src/cli.js script.js -w

# Show help
node src/cli.js --help

# Show version
node src/cli.js --version
```

### Programmatic API

```javascript
const { format, Formatter } = require('./src/index');

// Simple usage
const formatted = format('let x=1+2');
console.log(formatted); // "let x = 1 + 2;"

// Advanced usage with custom options
const formatter = new Formatter({
  ecmaVersion: 'latest',
  sourceType: 'module'
});
const result = formatter.format(code);
```

## API

### `format(code, options?)`
Formats the given JavaScript code string.

**Parameters:**
- `code` (string): The JavaScript code to format
- `options` (object, optional): Parser options (passed to Acorn)

**Returns:** Formatted code string

### `new Formatter(options?)`
Creates a new formatter instance.

**Parameters:**
- `options` (object, optional): Configuration options
  - `ecmaVersion` (string|number): ECMAScript version (default: 'latest')
  - `sourceType` (string): 'script' or 'module' (default: 'module')

## Rules

### Semicolon Insertion
- Adds semicolons after expression statements, variable declarations, return statements, throw statements, break statements, and continue statements
- Only adds semicolons where ASI would apply (at line terminators or end of file)
- Respects existing semicolons (won't add duplicates)

### Whitespace Rules
- Adds single space around binary operators (`+`, `-`, `*`, `/`, `===`, etc.)
- Adds single space around assignment operators (`=`, `+=`, `-=`, etc.)
- Adds single space after commas in arrays, objects, and function calls/parameters
- Preserves existing newlines and indentation

## Testing

```bash
npm test
```

## License

ISC