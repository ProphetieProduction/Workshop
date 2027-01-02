'use strict';
const QuestLogic=(()=>{
  const utf=new TextEncoder(),own=(o,k)=>o&&Object.hasOwn(o,k)?o[k]:undefined;
  const order=(a,b)=>{
    const x=utf.encode(a),y=utf.encode(b);
    for(let i=0;i<Math.min(x.length,y.length);i++)if(x[i]!==y[i])return x[i]-y[i];
    return x.length-y.length;
  };
  function rank(seed,w){
    const u=x=>BigInt.asUintN(64,x);
    let h=1469598103934665603n;
    for(const b of utf.encode(seed))h=u((h^BigInt(b))*1099511628211n);
    h=u((h^(h>>30n))*0xbf58476d1ce4e5b9n);
    h=u((h^(h>>27n))*0x94d049bb133111ebn);
    h^=h>>31n;
    return -Math.log((Number(h>>12n)+.5)/4503599627370496)/w;
  }
  function bind(text,cast){
    for(const k of Object.keys(cast).sort(order))text=text.replaceAll('$'+k+'$',()=>cast[k]);
    return text;
  }
  function expand(v,cast){
    if(typeof v==='string')return bind(v,cast).replaceAll('$actor',()=>cast.actor||'');
    if(Array.isArray(v))return v.map(x=>expand(x,cast));
    if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,expand(x,cast)]));
    return v;
  }
  function integer(s){
    if(!/^-?[0-9]+$/.test(s))return null;
    const n=BigInt(s);return BigInt.asIntN(64,n)===n?n:null;
  }
  function compare(a,op,b){
    if(a==null)return false;
    if(op==='eq'||op==='ne')return (String(a)===String(b))===(op==='eq');
    const l=integer(a),r=integer(b);
    if(l===null||r===null)return false;
    return ({gt:l>r,gte:l>=r,lt:l<r,lte:l<=r})[op]===true;
  }
  function match(p,actor,read){
    if(!p)return true;
    const test=t=>match(t,actor,read);
    if(p.all)return p.all.every(test);
    if(p.any)return p.any.some(test);
    if(p.not)return !test(p.not[0]);
    return compare(read(p.fact,actor),p.op,p.value==='$actor'?actor:p.value);
  }
  const roles=q=>[...(q.role?[{name:'actor',when:q.role}]:[]),...q.roles||[]];
  const edges=q=>[q.start,...Object.values(q.steps||{}).flatMap(s=>s.edges)];
  // Evaluate the vocabulary used by the studio schema directly. Keep host
  // fields opaque, including nested per-action data.
  function validate(table,schema){
    function check(v,s,path){
      const bad=why=>{throw Error(path+' · '+why);};
      if(s.$ref)return check(v,schema.$defs[s.$ref.split('/').pop()],path);
      if(s.const!==undefined&&v!==s.const)bad(s.const);
      if(s.enum&&!s.enum.includes(v))bad(s.enum.join(' / '));
      const type=Array.isArray(v)?'array':Number.isSafeInteger(v)?'integer':v===null?'null':typeof v;
      if(s.type&&![s.type].flat().includes(type))bad(s.type);
      if(s.pattern&&!new RegExp(s.pattern).test(v))bad(s.pattern);
      if(v?.length<(s.minItems||s.minLength)||v?.length>s.maxItems||v<s.minimum)bad('range');
      if(s.oneOf){
        const chosen=s.oneOf.filter(o=>o.required.every(k=>v&&Object.hasOwn(v,k)));
        if(chosen.length!==1)bad(s.oneOf.map(o=>o.required.join('+')).join(' / '));
        check(v,chosen[0],path);
      }
      for(const k of s.required||[])if(!Object.hasOwn(v,k))bad(k);
      if(s.items)v.forEach((x,i)=>check(x,s.items,path+'['+i+']'));
      if(type==='object'){
        if(Object.keys(v).length<s.minProperties)bad('empty');
        for(const [k,x] of Object.entries(v)){
          if(s.propertyNames)check(k,s.propertyNames,path+'.'+k);
          const rule=own(s.properties,k)??s.additionalProperties;
          if(rule===false)bad(k);
          if(rule&&rule!==true)check(x,rule,path+'.'+k);
        }
      }
    }
    check(table,schema,'Logic');
    const ids=new Set();
    for(const q of table.quests){
      if(ids.has(q.id))throw Error('Duplicate ID · '+q.id);ids.add(q.id);
      const r=roles(q);
      if(new Set(r.map(t=>t.name)).size!==r.length)throw Error('Duplicate role · '+q.id);
      for(const n of [q.priority,q.weight,q.cooldown,...r.flatMap(t=>Object.values(t.weights||{}))])
        if(n!=null&&(n<-2147483648||n>2147483647))throw Error(q.id+' · Int32');
      for(const e of edges(q))if(e.next&&!own(q.steps,e.next))throw Error(q.id+' → '+e.next+' ?');
    }
    return table;
  }
  function select(table,request,state={},host={}){
    const {id,anchor,cycle}=request,trace=Object.create(null),batch=[],last=own(state.seen,anchor);
    const tick=integer(request.tick),prior=integer(state.tick??0);
    if(!id||tick===null||prior===null||tick<prior||last===id||state.last===id)return {batch,trace,rejected:true};
    const reserved=new Set(),used=new Set(),groups=new Set(),queue=[];
    let foreground=false;
    for(const q of table.quests){
      const r=own(state.records,q.id)||{};
      if(r.step&&q.group)reserved.add(q.group);
      if(r.last===id||q.weight===0)trace[q.id]='replay';
      else if(!r.step&&r.outcome&&(q.repeat!=='cycle'||cycle-r.cycle<=(q.cooldown??0)))trace[q.id]=q.repeat==='cycle'?'cooldown':'done';
      else queue.push({q,r,key:rank(id+'/'+q.id,q.weight??1)});
    }
    queue.sort((a,b)=>Number(!!b.r.step)-Number(!!a.r.step)||b.q.priority-a.q.priority||a.key-b.key);
    const read=host.read||(()=>undefined);
    for(const {q,r} of queue){
      const fail=msg=>{trace[q.id]=msg;return false;};
      if(q.group&&(groups.has(q.group)||!r.step&&reserved.has(q.group))){fail('group · '+q.group);continue;}
      const cast=r.step?{...r.cast}:{};
      if(r.step&&r.actor)cast.actor=r.actor;
      function offer(e,actor){
        const exclusive=host.exclusive?.(e,q)??Boolean(e.scene||own(q.steps,e.next)?.block);
        if(exclusive&&foreground)return fail('foreground');
        const target=bind(e.anchor,cast).replace('$actor',()=>actor);
        if(target!==anchor)return fail('anchor · '+target);
        const misses=[];
        if(!match(e.when,actor,(k,a)=>{
          const key=bind(k,cast),v=read(key,a);misses.push(key+' = '+(v??'∅'));return v;
        }))return fail('facts · '+misses.join(', '));
        if(host.allowed?!host.allowed(e,actor,q,cast):!!e.conditions)return fail('host');
        if(Object.values(cast).some(a=>used.has(a)))return fail('actor');
        for(const a of Object.values(cast))used.add(a);
        if(q.group)groups.add(q.group);
        foreground||=exclusive;
        trace[q.id]='ready';
        batch.push({quest:q.id,after:{step:e.next||'',outcome:e.outcome||'',actor,last:id,cycle,cast:{...cast}},
          edge:e,continuation:!!r.step,actions:expand(e.actions||[],cast)});
        return true;
      }
      if(r.step){
        const branches=own(q.steps,r.step)?.edges;
        if(!branches)fail('step · '+r.step);
        else{
          const why=[];
          if(!branches.some(e=>{const ok=offer(e,r.actor||'');why.push(trace[q.id]);return ok;}))fail([...new Set(why)].join(' | '));
        }
        continue;
      }
      if(q.start.anchor!==anchor&&!q.start.anchor.includes('$')){fail('anchor · '+q.start.anchor);continue;}
      const list=roles(q);
      function assign(i){
        const role=list[i];if(!role)return offer(q.start,cast.actor||'');
        const choices=[];
        for(const a of host.actors||[]){
          const w=own(role.weights,a)??1;
          if(w>0&&!used.has(a)&&!Object.values(cast).includes(a)&&match(role.when,a,read))
            choices.push([rank([id,q.id,role.name,a].join('/'),w),a]);
        }
        if(!choices.length)return fail('role · '+role.name);
        for(const [,a] of choices.sort(([x,a],[y,b])=>x-y||order(a,b))){
          cast[role.name]=a;if(assign(i+1))return true;delete cast[role.name];
        }
        return false;
      }
      assign(0);
    }
    return {batch,trace};
  }
  function transact(table,request,state,host){
    const result=select(table,request,state,host);
    if(!result.batch.length)return {...result,state};
    const draft=structuredClone(state);
    for(const p of result.batch){
      for(const action of p.actions)if(!host.apply||host.apply(draft,action,p)===false)throw Error('Rejected · '+action.kind);
      draft.records={...draft.records,[p.quest]:p.after};
    }
    draft.tick=request.tick;draft.seen={...draft.seen,[request.anchor]:request.id};
    return {...result,state:draft};
  }
  return {rank,roles,edges,compare,expand,validate,select,transact,own};
})();
if(typeof module==='object')module.exports=QuestLogic;
