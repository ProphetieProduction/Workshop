'use strict';

// The host binds the workspace, never the task text.
const {parentPort, workerData} = require('node:worker_threads');
const tools=require(require('./installation').resolve('Launcher/Tools'));
const {operation}=workerData, draft=tools.draftFor(operation);
if (!draft) throw Error('Unsupported local operation.');
const host=tools.connect({allow:[operation]});
Promise.resolve(draft.deliver(workerData,input=>host.run(operation,input))).then(result=>parentPort.postMessage(result));
