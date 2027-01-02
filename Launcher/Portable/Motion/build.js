'use strict';
// Development only. The deployed browser loads the compiled module directly.
const {execFileSync}=require('node:child_process');
const path=require('node:path');
function build(output=path.join(__dirname,'filter.wasm')){
  execFileSync(process.env.CLANGXX||'clang++',[
    '--target=wasm32','-std=c++17','-O3','-nostdlib','-fno-exceptions','-fno-rtti',
    '-Wl,--no-entry,--export=sample,--strip-all','web.cpp','-o',output
  ],{cwd:__dirname,stdio:'inherit',windowsHide:true});
}
if(require.main===module)build();
module.exports={build};
