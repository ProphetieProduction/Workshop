"use strict";
const fs=require("node:fs");
const {ORDER,PROPOSAL,parse}=require("./schema.js");

function read(file,kind,subject) {
    let bytes;
    try {
        const stat=fs.statSync(file);
        if(!stat.isFile()) throw Error();
        if(stat.size<=65536) bytes=fs.readFileSync(file);
    } catch {
        console.error(kind===ORDER ? "Cannot read order file." : "Cannot read proposal file.");
        process.exitCode=2;
        return;
    }
    try {
        if(!bytes || bytes.length>65536) throw Error();
        return parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes),kind,subject);
    } catch {
        console.error(kind===ORDER ? "Invalid v2 order." : "Invalid proposal or mismatched order.");
        process.exitCode=1;
    }
}
const args=process.argv.slice(2);
if(args.length!==2) {
    console.error("Usage: node validate.js order.json proposal.json");
    process.exitCode=2;
} else {
    const order=read(args[0],ORDER);
    if(order && read(args[1],PROPOSAL,order)) console.log("PASS  Matched one proposal for review.");
}
