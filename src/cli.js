#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const { format } = require('./index');

function showHelp() {
  console.log(`
Usage: format [options] <file>

Options:
  -h, --help          Show this help message
  -o, --output <file> Write output to file instead of stdout
  -w, --write         Write formatted output back to input file
  --version           Show version

Examples:
  format script.js                    # Format and output to stdout
  format script.js -o formatted.js    # Format and write to file
  format script.js -w                 # Format in place
`);
}

function main() {
  const args = process.argv.slice(2);
  
  if (args.length === 0 || args.includes('-h') || args.includes('--help')) {
    showHelp();
    return;
  }

  if (args.includes('--version')) {
    const packageJson = require('../package.json');
    console.log(packageJson.version);
    return;
  }

  let inputFile = null;
  let outputFile = null;
  let writeInPlace = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    
    if (arg === '-o' || arg === '--output') {
      outputFile = args[++i];
    } else if (arg === '-w' || arg === '--write') {
      writeInPlace = true;
    } else if (!arg.startsWith('-')) {
      inputFile = arg;
    }
  }

  if (!inputFile) {
    console.error('Error: Input file is required');
    process.exit(1);
  }

  if (!fs.existsSync(inputFile)) {
    console.error(`Error: File '${inputFile}' not found`);
    process.exit(1);
  }

  try {
    const code = fs.readFileSync(inputFile, 'utf8');
    const formatted = format(code);

    if (writeInPlace) {
      fs.writeFileSync(inputFile, formatted);
      console.log(`Formatted ${inputFile}`);
    } else if (outputFile) {
      fs.writeFileSync(outputFile, formatted);
      console.log(`Formatted output written to ${outputFile}`);
    } else {
      console.log(formatted);
    }
  } catch (error) {
    console.error(`Error formatting ${inputFile}: ${error.message}`);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = { main };