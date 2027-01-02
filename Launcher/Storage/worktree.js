'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

// A normal checkout, exported tree or submodule has no linked parent to consult.
function mainCheckout(root) {
  if (!fs.lstatSync(path.join(root,'.git'), {throwIfNoEntry:false})?.isFile()) return null;
  const env = {...process.env};
  for (const key of ['GIT_DIR','GIT_WORK_TREE','GIT_COMMON_DIR']) delete env[key];
  const common = execFileSync('git', ['rev-parse','--path-format=absolute','--git-common-dir'],
    {cwd:root,env,encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']}).trim();
  if (path.basename(common)!=='.git') return null;
  const main = path.dirname(common);
  return path.relative(main,root) ? main : null;
}
module.exports = { mainCheckout };
