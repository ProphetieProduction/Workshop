"use strict";
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const crypto=require("node:crypto").webcrypto;
const live = vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,"../../../Tools/Library/Living/model.js"),"utf8")+
    "\n({candidates,motions,motionVotes,motionBrief,takeBrief,garageBrief,makeOrder,receive,issue})",{crypto});
const html = fs.readFileSync(path.join(__dirname,"index.html"),"utf8");
const elements = new Map([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],{value:"",addEventListener(key,fn){this[key]=fn;}}]));
const get = id=>elements.get(id);
let exported,filename;
const document = {getElementById:get,createElement:()=>({click(){filename=this.download;}})};
class Option {constructor(text,value){this.text=text;this.value=value;}}
get("preset").replaceChildren=function(...rows){this.options=rows;this.value=rows[0].value;};
const context = {Option,crypto,document,confirm:()=>true,Blob,URL:{createObjectURL:b=>{exported=b;}},setTimeout(){}};
for(const [,file] of html.matchAll(/<script src="([\w.]+)">/g)) {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,file),"utf8"),context);
}
async function test() {
    await get("workOrder").click();
    assert.equal(exported,undefined);
    await get("sample").click();
    await get("send").click();
    const ani=JSON.parse(await exported.text());
    assert.equal(ani.schema,"prophetie.rehearsal.v1");
    assert.throws(()=>live.receive(new Map(),ani.take));
    const votes=live.motionVotes({schema:"prophetie.review.v1",reviews:live.motions.map(clip=>({
        id:clip.gameId,source:clip.source,revision:clip.revision,note:"LOCAL_ONLY_TEST",status:"needs_work",position_ms:126
    }))});
    assert.ok(votes.size>0);
    const repairs=[...votes].filter(([,vote])=>vote.status==="needs_work")
        .map(([clip,vote])=>({...clip,prompt:live.motionBrief(clip,vote.time)}));
    assert.ok(repairs.some(m=>m.id==="motion-mm-land"));
    const checks = new Map([["motion-rex-fold-arms","second wrist"],["motion-rex-greet-01","lateral elbow"]]);
    for (const id of checks.keys()) assert.ok(repairs.some(m=>m.id===id));
    const actor=live.candidates.find(c=>c.id==="ani");
    const legacy={schema:"genesis.take.v1",id:"ani",camera:"full",seconds:2.13,doorOpen:false,verdict:"repair"};
    const walking={...legacy,schema:"genesis.take.v2",orbit:15,boarding:0};
    const takes=[
        [legacy,"lacks orbit"],
        [walking,"planted shoe"],
        [{...walking,doorOpen:true,boarding:.385},"door sill"],
        [{...walking,camera:"seat",boarding:1},"seated pelvis"],
        [{...walking,verdict:"review"},""]
    ].map(([take,check])=>({...actor,prompt:live.takeBrief(take),aniCheck:check}));
    for (const item of [...takes,...repairs,...live.candidates]){
        const order=live.makeOrder(item,item.prompt);
        const rows=live.issue(new Map(),order);
        const revised=live.makeOrder(item,item.prompt);
        assert.notEqual(order.orderId,revised.orderId);
        get("order").files=[new Blob([JSON.stringify(order)])];
        await get("order").change();
        assert.equal(get("brief").value,item.prompt);
        assert.equal(get("aniGuide").hidden,!item.aniCheck);
        if(item.aniCheck){
            assert.ok(get("fitting").textContent.includes(item.aniCheck));
            assert.ok(get("sample").hidden);
            assert.match(get("prompt").textContent,/L or D-pad right/);
        } else assert.equal(get("fitting").textContent,"");
        const guide=checks.get(item.id);
        assert.equal(get("motionGuide").hidden,item.category!=="motion" || !!guide);
        assert.equal(get("rexGuide").hidden,!guide);
        if(guide){
            assert.ok(get("gesture").textContent.includes(guide));
            assert.ok(get("prompt").textContent.includes(guide));
        } else assert.equal(get("gesture").textContent,"");
        await get("save").click();
        assert.deepEqual(JSON.parse(await exported.text()),{...order});
        const candidate=JSON.parse(get("prompt").textContent.split("\n\n").at(-1));
        for(const key of ["take","notes","raw"]) get(key).value="LOCAL_ONLY_TEST";
        await get("workOrder").click();
        assert.equal(filename,"work-order-"+item.id+"-"+order.orderId.slice(0,8)+".md");
        assert.match(exported.type,/^text\/markdown/);
        const markdown=await exported.text();
        assert.ok(!markdown.includes("LOCAL_ONLY_TEST"));
        if(item.aniCheck){
            assert.ok(markdown.includes(item.aniCheck));
            assert.match(markdown,/RecallAni\.json/);
            assert.equal(markdown.includes("D-pad up / down"),["planted shoe","door sill"].includes(item.aniCheck));
        } else assert.ok(!markdown.includes("RecallAni.json"));
        if(item.category==="motion"){
            assert.ok(markdown.includes(item.stage));
            if(guide){
                assert.ok(markdown.includes(guide));
                assert.ok(!markdown.includes("Motion Lab"));
            }
            assert.match(markdown,/slow and normal speed/);
            assert.ok(markdown.includes(item.gameId+") at 126 ms"));
            assert.ok(!markdown.includes("planted heel"));
        }
        const blocks=markdown.split("\n\n").filter(p=>p.startsWith("    {")).map(p=>JSON.parse(p));
        assert.deepEqual(blocks,[{...order},candidate]);
        for(const key of ["take","notes","raw"]) get(key).value="";
        for(const bad of [[candidate],{...candidate,category:item.category==="motion"?"character":"motion"},{...candidate,orderId:revised.orderId},{...candidate,orderId:undefined},{...candidate,status:"approved"},{...candidate,id:"wrong"},
            {...candidate,description:" "},{...candidate,notes:"x".repeat(4001)},{...candidate,extra:1}]){
            get("raw").value=JSON.stringify(bad);
            await get("load").click();
            assert.equal(get("message").className,"error");
            assert.equal(get("take").value,"");
        }
        get("raw").value=JSON.stringify(candidate);
        await get("load").click();
        assert.equal(get("take").value,candidate.description);
        await get("send").click();
        const returned=JSON.parse(await exported.text());
        assert.deepEqual(returned,candidate);
        assert.throws(()=>live.receive(live.issue(rows,revised),returned));
        assert.equal(live.receive(rows,returned).get(item.id).state,"Ready for Review");
    }
    const car=live.candidates.find(c=>c.id==="cybertruck");
    const initial={finish:"Steel",rims:"Carbon",tires:"94 cm",accent:"Arctic",roof:"Bare",lift:false};
    const drafts=[];
    for(const key of Object.keys(initial)){
        const order=live.makeOrder(car,live.garageBrief(initial,key));
        const rows=live.issue(new Map(),order);
        get("order").files=[new Blob([JSON.stringify(order)])];
        await get("order").change();
        assert.equal(get("garage").hidden,false);
        assert.ok(get("draft").disabled);
        const candidate=JSON.parse(get("prompt").textContent.split("\n\n").at(-1));
        for(const description of [key+" = "+initial[key],key+" = PRIVATE_TEXT",candidate.description+" extra"]){
            get("raw").value=JSON.stringify({...candidate,description});
            await get("load").click();
            assert.equal(get("message").className,"error");
        }
        const before=exported;
        get("raw").value=JSON.stringify(candidate);
        await get("load").click();
        assert.equal(get("preset").value,candidate.description);
        assert.equal(exported,before);
        get("notes").value="PRIVATE_TEXT";
        await get("send").click();
        assert.equal(live.receive(rows,JSON.parse(await exported.text())).get("cybertruck").state,"Ready for Review");
        for(const option of get("preset").options.slice(1)){
            get("preset").value=option.value;
            await get("preset").change();
            const prior=exported;
            await get("draft").click();
            assert.notEqual(exported,prior);
            const data=JSON.parse(await exported.text());
            assert.notEqual(data[key],initial[key]);
            assert.equal(key+" = "+data[key],option.value);
            assert.deepEqual(data,{schema:"Genesis.Cybertruck.1",review:"draft",...initial,[key]:data[key]});
            drafts.push(data);
        }
        const previous=exported;
        get("preset").value="PRIVATE_TEXT";
        await get("draft").click();
        assert.equal(exported,previous);
        const broken={...order,brief:order.brief.replace('"Steel"','"PRIVATE_TEXT"')};
        get("order").files=[new Blob([JSON.stringify(broken)])];
        await get("order").change();
        assert.equal(get("message").className,"error");
    }
    assert.equal(drafts.length,16);
    if(process.argv.includes("--recipes")) return console.log(JSON.stringify(drafts));
    console.log("PASS  Six Cybertruck settings, 16 single-option trials,  Ani fitting repairs, Rex gestures, Motion Lab repairs, Markdown orders exclude private fields and match bot schema, Ani sample, Living order and response for each candidate, rejected stale orders, mismatches and batches.");
}
test().catch(err=>{console.error(err);process.exitCode=1;});
