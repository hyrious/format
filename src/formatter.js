const { parse } = require('acorn');
const { simple: walk } = require('acorn-walk');

class Formatter {
  constructor(options = {}) {
    this.options = {
      ecmaVersion: 'latest',
      sourceType: 'module',
      ...options
    };
  }

  format(code) {
    try {
      const ast = parse(code, {
        ecmaVersion: this.options.ecmaVersion,
        sourceType: this.options.sourceType,
        locations: true,
        preserveParens: true
      });

      // Create a copy of the original code as a character array for easy manipulation
      const chars = Array.from(code);
      const changes = [];

      // Collect all the changes we need to make
      this.collectASIChanges(ast, code, changes);
      this.collectWhitespaceChanges(ast, code, changes);

      // Apply changes in reverse order to maintain correct positions
      changes.sort((a, b) => b.position - a.position);
      
      for (const change of changes) {
        if (change.type === 'insert') {
          chars.splice(change.position, 0, ...change.text);
        } else if (change.type === 'replace') {
          chars.splice(change.position, change.length, ...change.text);
        }
      }

      return chars.join('');
    } catch (error) {
      throw new Error(`Parse error: ${error.message}`);
    }
  }

  collectASIChanges(ast, code, changes) {
    // Walk through the AST and identify places where semicolons should be inserted
    // following ASI rules
    walk(ast, {
      ExpressionStatement: (node) => {
        if (this.needsSemicolon(node, code)) {
          changes.push({
            type: 'insert',
            position: node.end,
            text: ';'
          });
        }
      },
      VariableDeclaration: (node) => {
        if (this.needsSemicolon(node, code)) {
          changes.push({
            type: 'insert',
            position: node.end,
            text: ';'
          });
        }
      },
      ReturnStatement: (node) => {
        if (this.needsSemicolon(node, code)) {
          changes.push({
            type: 'insert',
            position: node.end,
            text: ';'
          });
        }
      },
      ThrowStatement: (node) => {
        if (this.needsSemicolon(node, code)) {
          changes.push({
            type: 'insert',
            position: node.end,
            text: ';'
          });
        }
      },
      BreakStatement: (node) => {
        if (this.needsSemicolon(node, code)) {
          changes.push({
            type: 'insert',
            position: node.end,
            text: ';'
          });
        }
      },
      ContinueStatement: (node) => {
        if (this.needsSemicolon(node, code)) {
          changes.push({
            type: 'insert',
            position: node.end,
            text: ';'
          });
        }
      }
    });
  }

  collectWhitespaceChanges(ast, code, changes) {
    // Walk through the AST and add whitespace for better readability
    walk(ast, {
      BinaryExpression: (node) => {
        this.addOperatorSpacing(node, code, changes);
      },
      AssignmentExpression: (node) => {
        this.addOperatorSpacing(node, code, changes);
      },
      LogicalExpression: (node) => {
        this.addOperatorSpacing(node, code, changes);
      },
      VariableDeclarator: (node) => {
        // Handle assignment in variable declarations (let x = 1)
        if (node.init) {
          this.addOperatorSpacing({
            left: { end: node.id.end },
            right: { start: node.init.start },
            operator: '='
          }, code, changes);
        }
      },
      ArrayExpression: (node) => {
        this.addCommaSpacing(node.elements, code, changes);
      },
      ObjectExpression: (node) => {
        this.addCommaSpacing(node.properties, code, changes);
      },
      CallExpression: (node) => {
        this.addCommaSpacing(node.arguments, code, changes);
      },
      FunctionDeclaration: (node) => {
        if (node.params.length > 0) {
          this.addCommaSpacing(node.params, code, changes);
        }
      },
      FunctionExpression: (node) => {
        if (node.params.length > 0) {
          this.addCommaSpacing(node.params, code, changes);
        }
      }
    });
  }

  needsSemicolon(node, code) {
    const nodeEnd = node.end;
    
    // For nodes that already include the semicolon in their range, check if it ends with one
    if (nodeEnd > 0 && code[nodeEnd - 1] === ';') {
      return false; // Already has semicolon
    }
    
    // Check if there's already a semicolon after the node (accounting for whitespace)
    let i = nodeEnd;
    while (i < code.length && /[ \t]/.test(code[i])) {
      i++;
    }
    
    if (i < code.length && code[i] === ';') {
      return false; // Already has semicolon
    }

    // Check if there's a newline immediately after the statement
    // ASI rules: semicolon is inserted if there's a line terminator
    while (i < code.length && /[ \t]/.test(code[i])) {
      i++;
    }
    
    // If we hit a newline or end of file, we need a semicolon
    if (i >= code.length || code[i] === '\n' || code[i] === '\r') {
      return true;
    }

    // Check for restricted productions (return, throw, break, continue can't have line terminator)
    if (node.type === 'ReturnStatement' || node.type === 'ThrowStatement' || 
        node.type === 'BreakStatement' || node.type === 'ContinueStatement') {
      return true;
    }

    return false;
  }

  addOperatorSpacing(node, code, changes) {
    // Find the operator position
    const operatorStart = node.left.end;
    const operatorEnd = node.right.start;
    const operatorText = code.slice(operatorStart, operatorEnd);
    
    // Extract the actual operator (removing existing whitespace)
    let operator;
    if (node.operator) {
      operator = node.operator;
    } else {
      // For variable declarators, find the = sign
      operator = operatorText.trim();
    }
    
    // If there's no space around the operator, add it
    if (operatorText !== ` ${operator} `) {
      changes.push({
        type: 'replace',
        position: operatorStart,
        length: operatorEnd - operatorStart,
        text: ` ${operator} `
      });
    }
  }

  addCommaSpacing(elements, code, changes) {
    for (let i = 0; i < elements.length - 1; i++) {
      const current = elements[i];
      const next = elements[i + 1];
      
      if (!current || !next) continue;
      
      // Find the comma between current and next element
      let searchStart = current.end;
      let searchEnd = next.start;
      
      for (let pos = searchStart; pos < searchEnd; pos++) {
        if (code[pos] === ',') {
          // Check what's immediately after the comma
          let afterCommaPos = pos + 1;
          
          // If the next character is not a space and not a newline, we need to add a space
          if (afterCommaPos < code.length && 
              code[afterCommaPos] !== ' ' && 
              code[afterCommaPos] !== '\n' && 
              code[afterCommaPos] !== '\r') {
            
            changes.push({
              type: 'insert',
              position: afterCommaPos,
              text: ' '
            });
          }
          break;
        }
      }
    }
  }
}

module.exports = Formatter;