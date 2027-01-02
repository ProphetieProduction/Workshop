'use strict';

// node Launcher/Survival/mcp.js — local MCP over newline-delimited JSON-RPC.
const readline = require('node:readline');
const { axes } = require('./index');
const { run, version } = require('./example');

const score = { type: 'number', minimum: 0, maximum: 100 };
const state = {
  type: 'object', required: axes, additionalProperties: false,
  properties: Object.fromEntries(axes.map(axis => [axis, score]))
};
const tools = ['survival_evaluate', 'survival_keep'].map((name, index) => ({
  name,
  description: index === 0
    ? 'Evaluate survival modifiers for four scores from 0 to 100.'
    : 'Save scores, modifiers and provenance in a fresh temporary directory.',
  inputSchema: state
}));

function handle({ method, params, id }) {
  const reply = { jsonrpc: '2.0', id: id ?? null };
  const error = (code, message) => ({ ...reply, error: { code, message } });
  if (!method) return error(-32600, 'Invalid request');
  if (id === undefined) return;
  switch (method) {
    case 'initialize':
      reply.result = {
        protocolVersion: params?.protocolVersion || '2024-11-05',
        capabilities: { tools: {} }, serverInfo: { name: 'survival', version }
      };
      break;
    case 'ping': reply.result = {}; break;
    case 'tools/list': reply.result = { tools }; break;
    case 'tools/call': {
      if (!tools.some(tool => tool.name === params?.name)) return error(-32602, 'Unknown tool');
      const input = params.arguments;
      if (!input || Object.keys(input).some(key => !axes.includes(key))) {
        return error(-32602, 'Expected ' + axes.join(', '));
      }
      try {
        const result = run(input, params.name === 'survival_keep');
        reply.result = { content: [{ type: 'text', text: JSON.stringify(result) }] };
      } catch (err) {
        reply.result = { isError: true, content: [{ type: 'text', text: err.message }] };
      }
      break;
    }
    default: return error(-32601, 'Unknown method');
  }
  return reply;
}

readline.createInterface({ input: process.stdin }).on('line', line => {
  try {
    const reply = handle(JSON.parse(line) ?? {});
    if (reply) console.log(JSON.stringify(reply));
  } catch {
    console.log(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }));
  }
});
