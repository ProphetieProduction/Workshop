"use strict";
const ORDER = "prophetie.order.v2", PROPOSAL = "prophetie.proposal.v2";
const categories = ["character", "vehicle", "accessory", "object", "creature", "place", "motion"];
function requireValid(ok,message) { if (!ok) throw Error(message); }
function field(value,name,min=1,max=4000) {
    requireValid(typeof value==="string" && value.trim().length>=min && value.length<=max &&
        !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value), "Check " + name + " (" + min + " to " + max + " characters).");
    return value.trim();
}
const garageSettings={
    finish:["Steel","Sunburst","Graphite","Copper","Glacier","Sakura"],
    rims:["Carbon","Porcelain","Bronze","Ink"],
    tires:["94 cm","98 cm","90 cm"],
    accent:["Arctic","Amber","Orchid","Mint"],
    roof:["Bare","Touring","Flood bar"],
    lift:[false,true]
};
function garageTrial(order){
    const [header,line="",target=""]=order.brief.split(/\r?\n/,3);
    if(header!=="Genesis garage trial") return null;
    const error="Invalid garage trial. Export a fresh order from Living Catalogue.";
    requireValid(order.id==="cybertruck" && order.category==="vehicle" && order.title==="Cybertruck" &&
        line.startsWith("Baseline: ") && target.startsWith("Change: "),error);
    let data;
    const raw=line.slice(10),key=target.slice(8);
    try { data=JSON.parse(raw); } catch {throw Error(error);}
    requireValid(data && JSON.stringify(data)===raw && Object.keys(data).length===6 &&
        Object.hasOwn(garageSettings,key),error);
    const baseline={};
    for(const [name,choices] of Object.entries(garageSettings)){
        requireValid(choices.includes(data[name]),error);
        baseline[name]=data[name];
    }
    const options=garageSettings[key].filter(v=>v!==baseline[key])
        .map(value=>({value,label:key+" = "+value}));
    return {baseline,key,options};
}
function trialDraft(trial,label){
    const choice=trial.options.find(option=>option.label===label);
    requireValid(choice,"Choose one different setting from the trial list.");
    return {schema:"Genesis.Cybertruck.1",review:"draft",...trial.baseline,[trial.key]:choice.value};
}
function check(data,kind,subject) {
    requireValid(data && data.schema===kind && !Array.isArray(data), "Choose one "+kind+" file.");
    const keys = kind===ORDER ? ["brief"] : ["description","notes","status"];
    requireValid(Object.keys(data).every(k=>["id","schema","category","title","orderId",...keys].includes(k)),
        "Unexpected fields. Use the exact format in the request.");
    const {id,category} = data;
    const title = field(data.title,"title",1,120);
    requireValid(typeof id==="string" && /^[a-z0-9-]{1,64}$/.test(id) && categories.includes(category), "Unknown subject or category.");
    const orderId=data.orderId;
    requireValid(typeof orderId==="string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(orderId),
        "Missing order reference. Issue a fresh order in Living Catalogue.");
    const head = {schema:kind,id,category,title,orderId};
    if (kind===ORDER) {
        const order={...head,brief:field(data.brief,"brief")};
        garageTrial(order);
        return order;
    }
    requireValid(subject && subject.orderId===orderId,"Different order. Use the latest brief and request a fresh reply.");
    requireValid(data.status==="review" && id===subject.id && title===subject.title && category===subject.category,
        "This reply must match the open order and have review status.");
    if(subject.brief){
        const trial=garageTrial(subject);
        if(trial) trialDraft(trial,data.description);
    }
    return {...head,status:"review",description:field(data.description,"proposal"),notes:field(data.notes,"notes",0)};
}
function parse(raw,kind,subject) {
    let data;
    try {data=JSON.parse(raw);} catch {throw Error("Expected one JSON object without formatting or extra text.");}
    return check(data,kind,subject);
}

if(typeof module!=="undefined") module.exports={ORDER,PROPOSAL,parse,garageTrial,trialDraft};
