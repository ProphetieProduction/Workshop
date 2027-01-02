'use strict';
const path=require('node:path');
const base=__dirname;
const workshop=path.resolve(__dirname,'../Tools/Workshop');
module.exports={
  shared:file=>path.join(base,file),
  workshop:file=>path.join(workshop,file)
};
