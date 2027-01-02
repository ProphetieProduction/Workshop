'use strict';
// Compatibility for existing tool imports.
module.exports = require(require('./installation').resolve('Launcher/Resources/ressources.js'));
if (require.main === module) module.exports.runCli();
