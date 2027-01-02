'use strict';
// Langue de l'application installée : celle de l'installateur (écrite dans les réglages
// de l'utilisateur), sinon celle de Windows. Le français s'adresse à l'utilisateur en « tu ».
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const product = require('./product');

const NOMS_INSTALLATEUR = {
  english: 'en', french: 'fr', spanish: 'es', brazilianportuguese: 'pt-br', german: 'de', japanese: 'ja'
};

function fichierChoix(env = process.env) {
  return path.join(product.userDataDir(env), 'installer-language.txt');
}

function normaliser(valeur) {
  const v = String(valeur || '').trim().toLowerCase();
  if (!v) return null;
  if (NOMS_INSTALLATEUR[v]) return NOMS_INSTALLATEUR[v];
  const court = v.split(/[-_]/)[0];
  return /^[a-z]{2}$/.test(court) ? court : null;
}

let windowsCache;
function langueWindows() {
  if (windowsCache !== undefined) return windowsCache;
  let trouve = null;
  if (process.platform === 'win32') {
    try {
      const sortie = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-UICulture).Name'],
        { windowsHide: true, encoding: 'utf8', timeout: 8000 });
      trouve = normaliser(sortie);
    } catch {}
  }
  if (!trouve) {
    try { trouve = normaliser(Intl.DateTimeFormat().resolvedOptions().locale); } catch {}
  }
  windowsCache = trouve || 'en';
  return windowsCache;
}

// Code choisi (fr, en, es…) : celui de l'installateur, sinon celui de Windows.
function choix(env = process.env) {
  try {
    const c = normaliser(fs.readFileSync(fichierChoix(env), 'utf8'));
    if (c) return c;
  } catch {}
  return langueWindows();
}

// Langue de l'interface du Launcher : français, sinon anglais.
function langueInterface(env = process.env) {
  return choix(env) === 'fr' ? 'fr' : 'en';
}

module.exports = { choix, langueInterface, fichierChoix, normaliser };
