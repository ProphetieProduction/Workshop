'use strict';
// Compatibility for existing tool imports.
module.exports = require(require('./installation').resolve('Launcher/Storage/chemins.js'));
if (require.main === module) module.exports.runCli();
