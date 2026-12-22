// Bake the model's edit into a normal, editable clip. No inference during playback.
export function composerClip(THREE, plan, sources) {
  if (!plan.length || plan.length !== sources.length) throw new Error('Empty motion');
  const fondus = 0.28;
  let fin = 0, precedent = 0;
  const liste = plan.map(({vitesse, duree}, i) => {
    const c = sources[i];
    // Preserve short gestures in full. A greeting can start with a long preparation.
    const cycle = c.duration / vitesse;
    const longueur = cycle <= 6 ? cycle : Math.min(cycle, duree);
    if (!Number.isFinite(longueur) || longueur <= 0 || !c.tracks.length) throw new Error('Invalid motion duration');
    const debut = fin - Math.min(fondus, precedent / 2, longueur / 2);
    fin = debut + longueur;
    precedent = longueur;
    return { debut, fin, vitesse, pistes: new Map(c.tracks.map(t => [t.name, t.createInterpolant()])) };
  });
  const n = Math.ceil(fin * 30), temps = Float32Array.from({length:n+1},(_,i)=>Math.min(fin,i/30));
  const a = new THREE.Quaternion(), b = new THREE.Quaternion();
  const pistes = sources[0].tracks.map(p => {
    const k = p.getValueSize(), valeurs = new Float32Array(k * temps.length);
    if (!sources.every(c => c.tracks.length === sources[0].tracks.length && c.tracks.some(t => t.name === p.name && t.getValueSize() === k && t.ValueTypeName === p.ValueTypeName))) throw new Error('Different rigs');
    let j = 0;
    for (let i=0; i<temps.length; i++) {
      const t = temps[i];
      while (j+1 < liste.length && t >= liste[j+1].debut) j++;
      const courant = liste[j], precedent = liste[j-1];
      const lire = s => s.pistes.get(p.name).evaluate((t-s.debut)*s.vitesse);
      const v = lire(courant);
      if (!precedent || t >= precedent.fin) valeurs.set(v,i*k);
      else {
        const u = THREE.MathUtils.smoothstep(t,courant.debut,precedent.fin), w = lire(precedent);
        if (k === 4) a.fromArray(w).slerp(b.fromArray(v),u).normalize().toArray(valeurs,i*k);
        else for (let m=0;m<k;m++) valeurs[i*k+m] = THREE.MathUtils.lerp(w[m],v[m],u);
      }
    }
    return new p.constructor(p.name,temps,valeurs);
  });
  return new THREE.AnimationClip('Sequence',fin,pistes);
}

// Same 18 anatomical points and axes as Genesis MotionVault/BakePlayer.py.
// Sample after all body layers. Resample the actual frame intervals at 30 Hz.
const NOMS = 'pelvis spine_03 neck_01 head upperarm_l lowerarm_l hand_l upperarm_r lowerarm_r hand_r thigh_l calf_l foot_l ball_l thigh_r calf_r foot_r ball_r'.split(' ');
export function creerPrise(THREE, acteurs, jeu) {
  if (![1,2].includes(acteurs.length)) throw new Error('Expected one or two actors');
  const os = acteurs.flatMap(a => NOMS.map(n => a.peau.skeleton.getBoneByName(n)));
  if (os.some(o=>!o)) throw new Error('Incompatible skeleton');
  const centre = acteurs[0].racine.position.clone();
  if (acteurs.length===2) centre.lerp(acteurs[1].racine.position,0.5);
  const angle = acteurs[0].racine.rotation.y + (acteurs.length===2 ? Math.PI/2 : 0);
  const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),-angle);
  const p = new THREE.Vector3(), joints = os.length * 3, n = joints + (jeu ? 6 : 0);
  let temps = 0, images = 0;
  const data = new Float32Array(1801*n), avant = new Float32Array(n), apres = new Float32Array(n);
  function ajouter(dt) {
    for (const a of acteurs) a.racine.updateMatrixWorld(true);
    os.forEach((o,i)=>{
      p.setFromMatrixPosition(o.matrixWorld).sub(centre).applyQuaternion(rotation);
      apres[3*i] = p.x*100; apres[3*i+1] = p.z*100; apres[3*i+2] = p.y*100;
    });
    // PMV2: signed grip weight, baton owner (discrete), smile, frown, jaw, blink.
    if (jeu) apres.set(jeu(), joints);
    while(images<=1800 && images/30<=temps+dt+1e-7) {
      const u = images && dt ? THREE.MathUtils.clamp((images/30-temps)/dt,0,1) : 1;
      for(let k=0;k<n;k++) data[images*n+k] = avant[k]+(apres[k]-avant[k])*u;
      if (jeu) data[images*n+joints+1] = (u >= 0.5 ? apres : avant)[joints+1];
      images++;
    }
    temps += dt; avant.set(apres);
  }
  ajouter(0);
  function exporter() {
    if (images < 2) throw new Error('Empty take');
    const bytes = new Uint8Array(data.buffer,0,images*n*4);
    let texte = '';
    for (let i=0;i<bytes.length;i+=16384) texte+=String.fromCharCode(...bytes.subarray(i,i+16384));
    return {version:jeu?2:1,acteurs:acteurs.length,images,donnees:btoa(texte)};
  }
  return {ajouter,exporter,get images(){return images;}};
}

// Decode a local file on demand. Its samples never leave the browser.
export function creerVoix() {
  let contexte, source, analyse, donnees, niveau=0;
  const stopper=()=>{if(source){source.onended=null;source.stop();source.disconnect();source=null;} niveau=0;};
  async function lire(fichier) {
    contexte ||= new AudioContext();
    await contexte.resume();
    const buffer = await contexte.decodeAudioData(await fichier.arrayBuffer());
    if (contexte.state === 'closed') return;
    stopper();
    source=contexte.createBufferSource(); source.buffer=buffer;
    analyse=contexte.createAnalyser(); analyse.fftSize=1024;
    donnees=new Float32Array(analyse.fftSize);
    source.connect(analyse); analyse.connect(contexte.destination);
    source.onended=()=>{source=null;};source.start();
  }
  function amplitude(dt) {
    let puissance=0;
    if(source) {
      analyse.getFloatTimeDomainData(donnees);
      for(const v of donnees) puissance+=v*v;
      puissance=Math.max(0,Math.min(1,(Math.sqrt(puissance/donnees.length)-0.009)*8));
    }
    niveau+=(puissance-niveau)*(1-Math.exp(-dt*(puissance>niveau?38:14)));
    return niveau;
  }
  return {lire,amplitude,stopper,get active(){return !!source;},
    pause(){if(source) contexte.suspend();}, reprendre(){if(source) contexte.resume();},
    detruire(){stopper();contexte?.close();}};
}
