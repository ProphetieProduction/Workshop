'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Single source of truth for the product identity.
// Changing name/shortName here updates the Launcher UI, web manifest, desks, installer and build.
const PRODUCT = {
  name: 'Prophecy Engine',
  shortName: 'Prophecy Engine',
  publisher: 'Prophecy Production',
  defaultStudioName: 'Prophecy Studio',
  defaultPort: 30382,
  defaultUpdateManifestUrl: 'https://prophetieproduction.com/dl/pe-2ca69f942d/manifest.json',
  defaultChannel: 'public'
};

// The only source of the product version, in the repo and in installed copies.
const VERSION = '0.2.0';
const VERSION_EPOCH = 2;
// Pinned Ed25519 public key (base64 of the 32 raw bytes) for signed update feeds.
const UPDATE_PIN = 'gP6ZFF3wk5+lq6Ny3PaCfGJ4+Ec2zRGbiP0wSdiuj0I=';

function readVersion() {
  return VERSION;
}

function setVersion(version) {
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version))
    throw new Error('Invalid version: ' + version);
  const file = path.join(__dirname, 'product.js');
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const index = lines.findIndex(line => line.startsWith('const VERSION = '));
  if (index < 0) throw new Error('Version not found in Launcher/product.js.');
  lines[index] = "const VERSION = '" + version + "';";
  fs.writeFileSync(file, lines.join('\n'));
}

function isInstalled(root = path.resolve(__dirname, '..')) {
  return fs.existsSync(path.join(root, 'Launcher', 'release.json'));
}

function installRoot(root = path.resolve(__dirname, '..')) {
  // Installed layout: <installDir>/app/Launcher/release.json
  if (isInstalled(root) && path.basename(root).toLowerCase() === 'app') {
    return path.dirname(root);
  }
  return root;
}

function userDataDir(env = process.env) {
  if (env.PROPHECY_USER_DATA) return path.resolve(env.PROPHECY_USER_DATA);
  if (process.platform === 'win32') {
    const base = env.LOCALAPPDATA || env.APPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(base, PRODUCT.name);
  }
  return path.join(os.homedir(), '.prophecy-engine');
}

function defaultStudioPath(env = process.env) {
  const docs = env.USERPROFILE
    ? path.join(env.USERPROFILE, 'Documents')
    : path.join(os.homedir(), 'Documents');
  return path.join(docs, PRODUCT.defaultStudioName);
}

module.exports = {
  ...PRODUCT,
  get version() { return readVersion(); },
  epoch: VERSION_EPOCH,
  updatePin: UPDATE_PIN,
  readVersion,
  setVersion,
  isInstalled,
  installRoot,
  userDataDir,
  defaultStudioPath
};
