'use strict';
const fs = require('node:fs');
const path = require('node:path');
const product = require('./product');
const userSettings = require('./user-settings');

const VALID_CHANNELS = new Set(['public', 'studio']);

function loadConfig(root = path.resolve(__dirname, "..")) {
  for (const rel of ['Launcher/Release/channels.json', 'Launcher/channels.json']) {
    const file = path.join(root, rel);
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (data && typeof data === "object" && data.tools) return data;
    } catch {}
  }
  return { schemaVersion: 2, epoch: product.epoch || 2, engineVersion: product.version, channels: {}, tools: {} };
}

function readReleaseInfo(root = path.resolve(__dirname, "..")) {
  try { return JSON.parse(fs.readFileSync(path.join(root, 'Launcher', 'release.json'), 'utf8')); }
  catch { return null; }
}

function activeChannel({ env = process.env, root = path.resolve(__dirname, "..") } = {}) {
  const fromEnv = String(env.PROPHECY_CHANNEL || "").trim().toLowerCase();
  if (VALID_CHANNELS.has(fromEnv)) return fromEnv;
  const saved = String(userSettings.load(env).channel || "").trim().toLowerCase();
  if (VALID_CHANNELS.has(saved)) return saved;
  const rel = readReleaseInfo(root);
  if (rel && VALID_CHANNELS.has(String(rel.channel || "").toLowerCase())) return rel.channel.toLowerCase();
  return product.isInstalled(root) ? 'public' : 'studio';
}

function setChannel(channel, env = process.env) {
  const c = String(channel || "").trim().toLowerCase();
  if (!VALID_CHANNELS.has(c)) throw new Error("Invalid channel: " + channel);
  return userSettings.save({ channel: c }, env);
}

function approvedToolDirs(channel = "public", root = path.resolve(__dirname, "..")) {
  const cfg = loadConfig(root);
  const entries = Object.entries(cfg.tools || {});
  if (channel === 'studio') return entries.map(([dir]) => dir);
  return entries.filter(([, meta]) => meta && meta.public === true).map(([dir]) => dir);
}

function approvedToolIds(channel = "public", root = path.resolve(__dirname, "..")) {
  const cfg = loadConfig(root);
  const entries = Object.values(cfg.tools || {});
  if (channel === 'studio') return new Set(entries.map(m => m.id));
  return new Set(entries.filter(m => m && m.public === true).map(m => m.id));
}

function feedUrls(channel = "public", root = path.resolve(__dirname, "..")) {
  const cfg = loadConfig(root);
  const ch = (cfg.channels && cfg.channels[channel]) || {};
  const list = [];
  if (ch.feedUrl) list.push(ch.feedUrl);
  return list;
}

module.exports = { VALID_CHANNELS, loadConfig, readReleaseInfo, activeChannel, setChannel, approvedToolDirs, approvedToolIds, feedUrls };
