const { format } = require('../src/index');
const assert = require('assert');

function test(name, fn) {
  try {
    fn();
    console.log(`✓ ${name}`);
  } catch (error) {
    console.error(`✗ ${name}: ${error.message}`);
    process.exitCode = 1;
  }
}

console.log('Running formatter tests...\n');

// Test ASI semicolon insertion
test('Should insert semicolon after expression statement', () => {
  const input = 'let x = 1\nconsole.log(x)';
  const expected = 'let x = 1;\nconsole.log(x);';
  const result = format(input);
  assert.strictEqual(result, expected);
});

test('Should not add semicolon if already present', () => {
  const input = 'let x = 1;\nconsole.log(x);';
  const expected = 'let x = 1;\nconsole.log(x);';
  const result = format(input);
  assert.strictEqual(result, expected);
});

test('Should insert semicolon after return statement', () => {
  const input = 'function test() {\n  return 42\n}';
  const expected = 'function test() {\n  return 42;\n}';
  const result = format(input);
  assert.strictEqual(result, expected);
});

// Test whitespace formatting
test('Should add spaces around binary operators', () => {
  const input = 'let x=1+2*3';
  const expected = 'let x = 1 + 2 * 3;';
  const result = format(input);
  assert.strictEqual(result, expected);
});

test('Should add spaces around assignment operators', () => {
  const input = 'x+=5';
  const expected = 'x += 5;';
  const result = format(input);
  assert.strictEqual(result, expected);
});

test('Should add space after commas in arrays', () => {
  const input = 'let arr = [1,2,3]';
  const expected = 'let arr = [1, 2, 3];';
  const result = format(input);
  assert.strictEqual(result, expected);
});

test('Should add space after commas in function calls', () => {
  const input = 'func(a,b,c)';
  const expected = 'func(a, b, c);';
  const result = format(input);
  assert.strictEqual(result, expected);
});

test('Should add space after commas in object literals', () => {
  const input = 'let obj = {a: 1,b: 2}';
  const expected = 'let obj = {a: 1, b: 2};';
  const result = format(input);
  assert.strictEqual(result, expected);
});

// Test newline preservation
test('Should preserve existing newlines', () => {
  const input = 'let x = 1\n\nlet y = 2';
  const expected = 'let x = 1;\n\nlet y = 2;';
  const result = format(input);
  assert.strictEqual(result, expected);
});

test('Should preserve indentation', () => {
  const input = 'if (true) {\n  let x = 1\n  console.log(x)\n}';
  const expected = 'if (true) {\n  let x = 1;\n  console.log(x);\n}';
  const result = format(input);
  assert.strictEqual(result, expected);
});

// Test complex examples
test('Should format complex code correctly', () => {
  const input = `function calculate(a,b) {
  let result=a+b*2
  if(result>10) {
    return result
  }
  return 0
}`;
  
  const expected = `function calculate(a, b) {
  let result = a + b * 2;
  if(result > 10) {
    return result;
  }
  return 0;
}`;
  
  const result = format(input);
  assert.strictEqual(result, expected);
});

// Test edge cases
test('Should handle empty code', () => {
  const input = '';
  const expected = '';
  const result = format(input);
  assert.strictEqual(result, expected);
});

test('Should handle code with only comments', () => {
  const input = '// This is a comment\n/* Multi-line comment */';
  const expected = '// This is a comment\n/* Multi-line comment */';
  const result = format(input);
  assert.strictEqual(result, expected);
});

console.log('\nTest run complete.');