const Formatter = require('./formatter');

function format(code, options = {}) {
  const formatter = new Formatter(options);
  return formatter.format(code);
}

module.exports = {
  Formatter,
  format
};