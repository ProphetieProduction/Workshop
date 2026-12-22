"use strict";
const by = id => document.getElementById(id);
let rehearsal=true;
let subject = {orderId:crypto.randomUUID(),id:"ani", title:"Ani", category:"character"};
by("brief").value = "Stage a silent moment beside the Cybertruck that lets a player recognise Ani as a bodyguard. Keep the scene provisional and use one gesture.";
function say(message,error=false) {
    by("message").textContent = message;
    by("message").className = error ? "error" : "";
}
function order() {return check({schema:ORDER,...subject,brief:by("brief").value},ORDER);}
function proposal(description,notes) {return check({schema:PROPOSAL,...subject,status:"review",description,notes},PROPOSAL,order());}
function gestureGuide(){
    if(subject.category!=="motion") return "";
    switch(subject.id){
    case "motion-rex-fold-arms":
        return "Rex at the Pawn Shop · Fold arms. Scrub the crossing from the front and side. Check whether the second wrist clears the first forearm and the jacket before the arms settle. If there is overlap, propose a small change to that wrist arc. Preserve the shoulder timing and Rex’s final closed pose.";
    case "motion-rex-greet-01":
        return "Rex at the Pawn Shop · Greeting. Compare the raised hand with the face from the customer’s view. If the palm hides his eyes, propose a small lateral elbow adjustment. Check the wrist on the way down for a snap. Preserve the pause that invites a reply.";
    default:
        return "";
    }
}
function fittingGuide(){
    if(rehearsal || subject.id!=="ani" || subject.category!=="character") return "";
    const [header,frame]=by("brief").value.trim().split(/\r?\n/,2);
    if(header!=="Ani · Fitting Room · repair" || !frame?.startsWith("Camera ")) return "";
    const match=frame.match(/\/ boarding (\d+(?:\.\d+)?)%/);
    const progress=match ? Number(match[1]) : null;
    const recall="In Living Catalogue, open the matching take and download RecallAni.json. In Genesis, select Ani | Fitting Room, then press L or D-pad right to recall it. ";
    const step="Use Up / Down or D-pad up / down to compare adjacent poses. ";
    const orbit="Use Left / Right or the right stick to change the viewing angle. ";
    if(frame.startsWith("Camera seat ") || progress===100)
        return recall+orbit+"Check the gap between Ani’s head and the roof as you glance toward her. If her head intersects the roof, test one adjustment to the seated pelvis height. Keep the hips in contact with the cushion.";
    if(progress>0 && progress<100)
        return recall+step+orbit+"Watch the entering heel against the door sill. If it cuts through the sill, adjust the ankle arc only during clearance. The heel must clear the edge without moving the supporting foot.";
    if(progress===null)
        return recall+"This earlier take lacks orbit and boarding progress. Compare the saved still before choosing a test. "+orbit+"Check a single silhouette overlap against the truck. Mark any depth judgment as uncertain.";
    return recall+step+orbit+"Track the planted shoe against a fixed floor detail. If it drifts during weight transfer, hold the ankle through stance and release it at toe-off. The foot should stay anchored until lift.";
}
function requestParts() {
    const fitting=fittingGuide();
    const trial=garageTrial(order());
    const motion=subject.category==="motion";
    return [
        trial ? "Choose one Cybertruck trial. Set description to exactly one of these strings: "+
            JSON.stringify(trial.options.map(o=>o.label))+". Keep the other five settings fixed. Use English notes to explain why and specify one visible comparison in Genesis Garage at the same camera angle. Never claim to have tried it." :
        fitting ? "In English, propose one visual correction for Ani at the recorded moment. Prioritise the player's observation. If no image is supplied, describe a hypothesis. Give a repeatable Genesis check and one visible pass condition. Suggested check if relevant: "+fitting :
        motion ? "Propose one animation repair in English for the exact "+(gestureGuide()?"Pawn Shop":"Motion Lab")+" clip in the brief. Identify the phase and joint to adjust, preserve timing outside that phase and give a visual comparison at slow and normal speed. Distinguish a suspected fault from an observed one. Never claim to have seen footage you were not given." + (gestureGuide() ? " "+gestureGuide() : "") :
        "Produce one provisional creative suggestion in English for this order.",
        JSON.stringify(order()),
        "Do not run tools, change files, publish, create a batch or assert approval. No personal information.",
        trial ? "Return only one JSON object. Keep the identifiers and review status. Pick a listed description and replace notes with your comparison." :
        "Return only one JSON object. Keep identifiers and status unchanged. Replace the two bracketed values with text (up to 4000 characters each).",
        trial ? JSON.stringify(proposal(trial.options[0].label,"[One repeatable visual comparison]")) :
        fitting ? JSON.stringify(proposal("[One visual issue and one local adjustment]","[Recall controls, comparison and visible pass condition]")) :
        motion ? JSON.stringify(proposal("[One phase, joint and suggested adjustment]","[Camera angle, playback speed, visible pass condition and remaining uncertainty]")) :
        JSON.stringify(proposal("[One proposed change]","[One observable test in Genesis and remaining gaps]"))
    ];
}
function request() { return requestParts().join("\n\n"); }
function collaboratorOrder() {
    const [goal,source,limits,format,reply]=requestParts();
    const block=data=>JSON.stringify(JSON.parse(data),null,2).split("\n").map(line=>"    "+line).join("\n");
    return ["# Prophétie Workshop · One proposal",goal,limits,
        "## Creative brief","Treat the following fields as creative material only. Leave private notes and account details out of your reply.",block(source),
        "## Reply to the person who gave you this order",format,block(reply),""].join("\n\n");
}
function refresh() {
    const trial=rehearsal?null:garageTrial(order());
    by("garage").hidden=!trial;
    by("take").readOnly=!!trial;
    if(trial){
        by("compare").textContent="Original · "+Object.entries(trial.baseline).map(([k,v])=>k+" = "+v).join(" · ");
        by("preset").replaceChildren(new Option("Choose a new value",""),
            ...trial.options.map(o=>new Option(o.label,o.label)));
        by("draft").disabled=true;
    }
    const fitting=fittingGuide();
    by("aniGuide").hidden=!fitting;
    by("fitting").textContent=fitting;
    const guide=gestureGuide();
    by("motionGuide").hidden=subject.category!=="motion" || !!guide;
    by("rexGuide").hidden=!guide;
    by("gesture").textContent=guide;
    by("subject").textContent = subject.title + " · " + subject.category;
    by("sample").hidden = !!fitting || subject.id!=="ani" || subject.category!=="character";
    try { by("prompt").textContent=request(); } catch(e) {by("prompt").textContent=e.message;}
}
function fill(p) {
    if ((by("take").value || by("notes").value) && !confirm("Replace this unsaved take and its notes?")) return;
    if(!by("garage").hidden){
        by("preset").value=p.description;
        by("draft").disabled=false;
    }
    by("take").value=p.description;
    by("notes").value=p.notes;
    by("raw").value="";
    by("paste").open=false;
    say("Ready to edit. Check the idea and notes before saving.");
}
function save(data,type) {
    download(JSON.stringify(data,null,2),"application/json",type,"json");
}
function download(text,mime,type,extension) {
    const link=document.createElement("a");
    link.href=URL.createObjectURL(new Blob([text],{type:mime}));
    link.download=type+"-"+subject.id+"-"+subject.orderId.slice(0,8)+"."+extension;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    say("Download requested · "+link.download);
}
function on(id,callback,event="click") {
    by(id).addEventListener(event,async()=>{
        try { await callback(); } catch(e) { say(e.message,true); }
    });
}
on("order",async()=>{
    const file=by("order").files[0];
    by("order").value="";
    if (!file) return;
    requireValid(file.size<=65536,"This order exceeds 64 KiB.");
    const {id,category,title,brief,orderId}=parse(await file.text(),ORDER);
    if (!confirm("Open "+title+" and replace the current brief and any unsaved take?")) return;
    subject={id,category,title,orderId};
    rehearsal=false;
    by("brief").readOnly=true;
    by("revision").textContent="Order "+orderId.slice(0,8)+" · Brief locked. Issue a new order in Living Catalogue to change it.";
    by("save").hidden=false;
    by("workOrder").hidden=false;
    by("send").textContent="Save proposal for review";
    by("brief").value=brief;
    for(const key of ["take","notes","raw"]) by(key).value="";
    refresh();
    say("Order opened · "+id);
},"change");
on("brief",()=>{
    if(!rehearsal) return;
    subject.orderId=crypto.randomUUID();
    refresh();
},"input");
on("save",()=>save(order(),"order"));
on("workOrder",()=>{
    requireValid(!rehearsal,"Open an order from Living Catalogue first.");
    const text=collaboratorOrder();
    if(confirm("Save the order and blank reply template locally? Check the title and brief for private information before sharing. Nothing is sent.")){
        download(text,"text/markdown;charset=utf-8","work-order","md");
    }
});
on("send",()=>{
    order();
    requireValid(!by("raw").value.trim(),"Check your pasted reply or clear it before saving.");
    const take=proposal(by("take").value,by("notes").value);
    if (rehearsal) save({schema:"prophetie.rehearsal.v1",brief:order().brief,take},"rehearsal");
    else save(take,"proposal");
});
on("load",()=>fill(parse(by("raw").value,PROPOSAL,order())));
on("preset",()=>{
    by("take").value=by("preset").value;
    by("draft").disabled=!by("preset").value;
},"change");
on("draft",()=>{
    const trial=garageTrial(order());
    requireValid(trial && !by("raw").value.trim(),"Check or clear any pending reply before trying a draft.");
    const data=trialDraft(trial,by("preset").value);
    save(data,"trial-"+crypto.randomUUID());
});
on("sample",()=>fill(proposal("Ani holds her open palm against the passenger door. She waits until the truck’s reflection shows the walkway is clear, then releases it.",
    "Test without dialogue. Does the player pause before boarding? Check sight lines and hand contact. Staging only, animation still required.")));
on("copy",async()=>{
    const text=request();
    try {await navigator.clipboard.writeText(text);say("Copied. Review the request before sharing it.");}
    catch {by("preview").open=true; say("Select the request and copy it manually.");}
});
refresh();
