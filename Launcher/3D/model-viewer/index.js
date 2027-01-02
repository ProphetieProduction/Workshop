'use strict';
// Extract dist/model-viewer.min.js and LICENSE unchanged from npm pack @google/model-viewer@4.4.0.
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const file = require('node:path').join(__dirname, 'model-viewer.min.js');
const sha256 = '18b2e711035aa4705ee281530a55dc2338ff05eed3d70ae16d54105282a75ed5';
function ready(source = file) {
  try {
    return createHash('sha256').update(fs.readFileSync(source)).digest('hex') === sha256;
  } catch { return false; }
}
module.exports = {file, ready};
