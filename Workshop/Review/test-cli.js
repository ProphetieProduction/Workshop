"use strict";
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const vm=require("node:vm");
const assert=require("node:assert/strict");
const {spawnSync}=require("node:child_process");
const crypto=require("node:crypto").webcrypto;
const live=vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../../../Tools/Library/Living/model.js"),"utf8")+
    "\n({candidates,motions,makeOrder})",{crypto});
const folder=fs.mkdtempSync(path.join(os.tmpdir(),"workshop-check-"));
const a=path.join(folder,"PRIVATE_A.json"), b=path.join(folder,"PRIVATE_B.json");
function run(code,...args){
    const result=spawnSync(process.execPath,[path.join(__dirname,"validate.js"),...args],{encoding:"utf8",timeout:5000});
    assert.equal(result.status,code);
    assert.ok(!/PRIVATE_|workshop-check-/.test(result.stdout+result.stderr));
    assert.equal(code===0?result.stderr:result.stdout,"");
}
try {
    run(2);
    run(2,a,b);
    run(2,a,b,b);
    const seen=new Set();
    const landing=live.motions.find(clip=>clip.gameId==="manny/Jump/MM_Land");
    const gestures=live.motions.filter(clip=>["rex/fold_arms","rex/greet_01"].includes(clip.gameId));
    assert.equal(gestures.length,2);
    for(const item of [landing,...gestures,...live.candidates]){
        seen.add(item.category);
        const order=live.makeOrder(item,"PRIVATE_BRIEF");
        const {id,category,title,orderId}=order;
        const reply={schema:"prophetie.proposal.v2",orderId,id,category,title,status:"review",description:"PRIVATE_TEXT",notes:"PRIVATE_NOTES"};
        fs.writeFileSync(a,JSON.stringify(order));
        fs.writeFileSync(b,JSON.stringify(reply));
        run(0,a,b);
        if (gestures.includes(item)){
            const other=gestures.find(g=>g.id!==item.id);
            fs.writeFileSync(b,JSON.stringify({...reply,id:other.id,title:other.title}));
            run(1,a,b);
            fs.writeFileSync(b,JSON.stringify(reply));
        }
        fs.writeFileSync(a,JSON.stringify(live.makeOrder(item,order.brief)));
        run(1,a,b);
        fs.writeFileSync(a,JSON.stringify(order));
        fs.writeFileSync(b,JSON.stringify([reply,reply]));
        run(1,a,b);
    }
    assert.equal(seen.size,7);
    fs.writeFileSync(b,"PRIVATE_INVALID");
    run(1,a,b);
    fs.writeFileSync(b," ".repeat(65537));
    run(1,a,b);
    fs.writeFileSync(a,"[]");
    run(1,a,b);
    console.log("PASS  Seven categories, stale orders, batches, invalid data, file limits, exit codes and private output.");
} finally {
    for(const file of [a,b]) if(fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(folder);
}
