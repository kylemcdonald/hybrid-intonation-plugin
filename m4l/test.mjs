// Loads the finished .amxd into a small imitation of Max and plays MIDI through it. Objects follow the Max reference pages.
// Two queues stand in for Max's threads: native objects run at once, js runs later. It can't show how Live itself behaves.
import fs from 'fs'; import path from 'path'; import vm from 'vm'; import {fileURLToPath} from 'url'
// The original engine is in the project this folder comes from. Elsewhere those comparisons are skipped.
const {Strings,Tuner,TUNED}=await import('../../web/js/engine.js').catch(()=>({})); if(!Tuner) console.log('skip  Comparisons with engine.js, which is not here')
const file=path.join(path.dirname(fileURLToPath(import.meta.url)),'Hybrid Intonation.amxd'), raw=fs.readFileSync(file)
let failures=0; const check=(ok,what)=>{ console.log((ok?'ok    ':'FAIL  ')+what); failures+=!ok }, f=x=>x.toFixed(2)

export class Max {
  constructor(lag=4){ this.time=1000; this.lag=lag; this.low=[]; this.out=[]; this.errors=[]; this.text=''
const p=raw.indexOf('mx@c'), files={}; if(raw.toString('latin1',0,4)!=='ampf'||raw.toString('latin1',8,12)!=='mmmm'||raw.readUInt32LE(p-4)!==raw.length-p) throw Error('bad .amxd header')
    for(let d=raw.readUInt32BE(p+12)+p+8;d<raw.length;d+=raw.readUInt32BE(d+4)){ const g={}; for(let q=d+8;q<d+raw.readUInt32BE(d+4);q+=raw.readUInt32BE(q+4)) g[raw.toString('latin1',q,q+4)]=raw.subarray(q+8,q+raw.readUInt32BE(q+4)); const o=p+g.of32.readUInt32BE(); files[g.fnam.toString().replace(/\0+$/,'')]=raw.toString('utf8',o,o+g.sz32.readUInt32BE()) }
    this.files=files; this.patcher=JSON.parse(files['Hybrid Intonation.amxd'].replace(/\0$/,'')).patcher; this.nodes=new Map(); this.wires=new Map()
    for(const {box:b} of this.patcher.boxes) this.nodes.set(b.id,this.make(b))
    for(const {patchline:{source:[a,o],destination:[b,i]}} of this.patcher.lines){ const x=this.nodes.get(a), y=this.nodes.get(b); if(!x||!y||o>=x.box.numoutlets||i>=y.box.numinlets) throw Error(`bad wire ${a}:${o} -> ${b}:${i}`); const k=a+':'+o; this.wires.set(k,[...(this.wires.get(k)||[]),[y,i]]) }
    for(const m of this.nodes.values()) if(m.box.maxclass==='live.dial') m.emit(0,m.box.saved_attribute_attributes.valueof.parameter_initial) // Live restores parameters on load
    this.run(60) }
  make(b){ const M=this, w=(b.text||'').split(' '), nums=w.slice(1).map(Number), s=[]; const node={box:b,emit:(o,l)=>{ const to=M.wires.get(b.id+':'+o)||[]; if(to.length>1&&b.maxclass==='newobj') throw Error('order depends on layout: '+b.text); for(const [n,i] of to) n.in(i,l) }}
    const e=node.emit, math=g=>{ let r=nums[0]; return (i,l)=>i?r=l[0]:e(0,[g(l[0],r)]) }
    const kinds={ midiin:()=>()=>{}, midiout:()=>(i,l)=>{ if(!l.every(x=>Number.isInteger(x)&&x>=0&&x<256)||l[0]<128||l.slice(1).some(x=>x>127)) throw Error('bad MIDI '+l); M.out.push({t:M.time,m:l,from:b.id}) },
      t:()=>(i,l)=>{ for(let o=w.length-2;o>=0;o--) e(o,w[o+1]==='b'?['bang']:w[o+1]==='i'?[l[0]]:l) },
      unpack:()=>(i,l)=>{ for(let o=Math.min(l.length,nums.length)-1;o>=0;o--) e(o,[l[o]]) }, pack:()=>{ const a=[...nums]; return (i,l)=>{ l.forEach((x,k)=>{ if(i+k<a.length) a[i+k]=x }); if(!i) e(0,[...a]) } },
      prepend:()=>(i,l)=>e(0,[w[1],...l]), route:()=>(i,l)=>String(l[0])===w[1]?e(0,l.length>1?l.slice(1):['bang']):e(1,l), '>=':()=>math((a,b)=>+(a>=b)), '%':()=>math((a,b)=>a%b), '/':()=>math((a,b)=>Math.trunc(a/b)), '+':()=>math((a,b)=>a+b),
      if:()=>{ if(b.text!=='if $i3 > 0 then $i1 $i2') throw Error('unknown if'); return (i,l)=>{ if(l[2]>0) e(0,[l[0],l[1]]) } }, 'zl.lookup':()=>{ let list=[]; return (i,l)=>{ if(i) list=l; else if(l[0]<list.length) e(0,[list[l[0]]]) } },
      metro:()=>{ if(b.text!=='metro 20 @active 1') throw Error('metro'); M.metro=()=>e(0,['bang']); return ()=>{} },
      midiparse:()=>{ let st=0,d=[]; return (i,[x])=>{ if(x>=128){ st=x; d=[]; return } d.push(x); const k=st&240; if(d.length<(k===192||k===208?1:2)) return; const [p,v]=d; d=[]; e(6,[(st&15)+1]); if(k===144) e(0,[p,v]); else if(k===128) e(0,[p,0]); else if(k===160) e(1,[p,v]); else if(k===176) e(2,[p,v]); else if(k===192) e(3,[p]); else if(k===208) e(4,[p]); else if(k===224) e(5,[v]) } },
      sustain:()=>{ let v=0,on=0,held=[]; const send=(p,x)=>{ e(1,[x]); e(0,[p]) }; return (i,l)=>{ if(i===1) v=l[0]; else if(i===2){ on=l[0]; if(!on){ const h=held; held=[]; h.forEach(p=>send(p,0)) } } else if(v===0&&on) held.push(l[0]); else send(l[0],v) } },
      poly:()=>{ let v=0; const h=Array(nums[0]).fill(null); let age=0; const send=(k,p,x)=>{ e(2,[x]); e(1,[p]); e(0,[k+1]) }; return (i,l)=>{ if(i){ v=l[0]; return } if(l[0]==='stop'){ h.forEach((x,k)=>{ if(x){ h[k]=null; send(k,x.p,0) } }); return }
        const old=g=>h.reduce((a,x,k)=>g(x)&&(a<0||x.age<h[a].age)?k:a,-1); if(v===0){ const k=old(x=>x&&x.p===l[0]); if(k>=0){ h[k]=null; send(k,l[0],0) } return } let k=h.indexOf(null); if(k<0){ k=old(x=>x); send(k,h[k].p,0) } h[k]={p:l[0],age:age++}; send(k,l[0],v) } } }
    if(w[0]==='js'){ const code=M.files[w[1]]; if(/=>|`|\b(let|const|class)\b [\w{[]|\b(Map|Set|Array\.from|includes|findIndex|fill)\(/.test(code.replace(/\/\/.*/g,''))) throw Error('too new for Max 8')
      const ctx=vm.createContext({max:{get time(){return M.time}},outlet:(o,...a)=>e(o,a.flat()),post:()=>{}}); vm.runInContext(code,ctx); if(ctx.outlets!==b.numoutlets||ctx.inlets!==b.numinlets) throw Error('js ports'); M.ctx=ctx
      node.in=(i,l)=>M.low.push([M.time+M.lag,()=>{ const g=ctx[l[0]]; if(typeof g!=='function') throw Error('no function '+l[0]); g(...l.slice(1)) }]) }
    else if(b.maxclass==='newobj'){ if(!kinds[w[0]]) throw Error('no model for '+w[0]); node.in=kinds[w[0]]() }
    else if(b.maxclass==='message') node.in=()=>e(0,b.text.split(' ').map(x=>isNaN(x)?x:+x))
    else if(b.maxclass==='comment') node.in=(i,l)=>{ if(l[0]==='set') M.text=l[1] }
    else node.in=()=>{}
    return node }
  drain(){ while(this.low.length&&this.low[0][0]<=this.time) this.low.shift()[1]() }
  run(ms){ for(let k=0;k<ms;k++){ this.time++; if(this.time%20===0) this.metro(); this.drain() } }
  midi(...m){ const n=[...this.nodes.values()].find(x=>x.box.text==='midiin'); for(const b of m) n.emit(0,[b]) }
  set(name,v){ [...this.nodes.values()].find(x=>x.box.varname===name).emit(0,[v]) }
  // What an MPE synth would be playing: { key, cents, press, slide, vel } per channel
  synth(until=Infinity){ const ch=Array.from({length:16},()=>({bend:0,press:0,slide:64})), on=[]; for(const {t,m} of this.out) if(t<=until){ const k=m[0]&240,c=m[0]&15,x=ch[c]; if(k===224) x.bend=(m[1]+m[2]*128-8192)*4800/8192; else if(k===208) x.press=m[1]; else if(k===176&&m[1]===74) x.slide=m[2]; else if(k===144){ if(m[2]){ if(x.key!=null) failures++,console.log('FAIL  channel reused while sounding'); x.key=m[1]; x.vel=m[2]; x.onset=t; x.first=x.bend } else x.key=null } }
    return ch.filter(x=>x.key!=null).sort((a,b)=>a.key-b.key) }
}
if(Tuner){ // tuner.js against engine.js, on random music with every setting
  const T=vm.createContext({}); vm.runInContext(fs.readFileSync(path.join(path.dirname(file),'tuner.js'),'utf8'),T); let seed=11, worst=0, n=0; const r=k=>(seed=(seed*48271)%2147483647)%k
  for(const o of [{},{glide:1.5,home:.5},{glide:0,home:Infinity,snap:0},{seven:true},{decay:true,seven:true}]){ const a=new Tuner(new Strings(),{...TUNED,mode:'gliding',decay:false,glide:.15,home:4,snap:.14,...o}), b=Object.assign(new T.Tuner(),o), held=[]; let t=0,id=0
    for(let k=0;k<1500;k++){ if(r(6)===0){ if(held.length>9||(held.length&&r(2))){ const x=held.splice(r(held.length),1)[0]; a.noteOff(x,t); b.noteOff(x,t) } else { const key=30+r(60), vel=30+r(90); held.push(++id); a.noteOn(id,key,vel,t); b.noteOn(id,key,vel,t) } } t+=.02; a.tick(t); b.tick(t,true); for(const v of b.v){ worst=Math.max(worst,Math.abs(v.lam-a.v.get(v.id).lam)); n++ } } }
  check(worst<1e-6,`tuner.js matches engine.js on ${n} pitches, largest difference ${worst.toExponential(1)} cents`) }
const on=(m,...k)=>k.forEach(x=>m.midi(144,x,90)), off=(m,...k)=>k.forEach(x=>m.midi(128,x,0)), cents=m=>m.synth().map(x=>x.bend)

{ const m=new Max(); on(m,48,55,64); const sent=m.out.filter(x=>(x.m[0]&240)===144); check(sent.length===3&&sent.every(x=>x.t===m.time),'Notes go out at once, before any JavaScript runs')
  m.run(1500); const [c,g,e]=cents(m); check(Math.abs(e-c+13.69)<1.2&&Math.abs(g-c-1.96)<1.2,`C major is just: third ${f(e-c)}, fifth ${f(g-c)}`); check(m.text.includes('E -'),'Display reads "'+m.text+'"') }
{ const m=new Max(); m.set('wet',0); m.run(50); on(m,48,55,64); m.run(500); on(m,57,61); m.run(500); check(m.out.filter(x=>(x.m[0]&240)===224).every(x=>x.m[1]===0&&x.m[2]===64),'0% wet leaves every bend at zero') }
{ const a=new Max(),b=new Max(); b.set('wet',50); b.run(50); for(const m of [a,b]){ on(m,48,55,64); m.run(1500) } check(Math.abs(cents(a)[2]/2-cents(b)[2])<.6,`50% wet halves the bend: ${f(cents(a)[2])} and ${f(cents(b)[2])}`) }
{ const m=new Max(); on(m,48,55); m.run(1000); on(m,64); const first=m.synth()[2].first; m.run(200); check(Math.abs(first-cents(m)[2])<1.5,`A note added to a chord starts in tune: ${f(first)}, then ${f(cents(m)[2])}`) }
if(Tuner){ // The bends match the engine run directly with the same events and clock.
  const m=new Max(0), T=new Tuner(new Strings(),{...TUNED,mode:'gliding',decay:false,glide:.15,home:4,snap:.14}); let id=0; const live=new Map(); let worst=0,n=0; const song=[[0,48,55,64],[700,57,60,65],[1400,55,59,62,67],[2300,48,52,55,72]]; let held=[]
  for(let k=0;k<3200;k++){ const s=song.find(x=>x[0]===k); if(s){ const now=m.time/1000; for(const x of held){ off(m,x); T.noteOff(live.get(x),now) } held=s.slice(1); for(const x of held){ on(m,x); live.set(x,++id); T.noteOn(id,x,90,now) } m.drain() } m.time++; if(m.time%20===0){ m.metro(); T.tick(m.time/1000) } m.drain()
    if(k%50===49){ const got=m.synth(); for(const x of got){ worst=Math.max(worst,Math.abs(x.bend-T.v.get(live.get(x.key)).lam)); n++ } if(got.length!==held.length) worst=Infinity } }
  check(worst<.31,`${n} bends match the engine to ${f(worst)} cents (one MIDI bend step is 0.59)`) }
{ const m=new Max(); m.set('returntime',60000); m.run(20); on(m,60,64,67); m.run(2000); off(m,60,67); m.run(15000); const x=cents(m)[0]; m.set('returntime',1000); m.run(1000); const y=cents(m)[0]; check(Math.abs(x)>5&&Math.abs(y/x-.37)<.08,`Return Time 1 s takes ${f(x)} to ${f(y)} cents in 1 s, and Never had held it for 15 s`) }
{ const got=[]; for(const ms of [50,1000]){ const m=new Max(); m.set('bendtime',ms); m.set('chordwindow',0); m.run(20); on(m,62,65); m.run(2000); on(m,55,60,67); m.run(200); const [d,e]=[62,65].map(k=>m.synth().find(x=>x.key===k).bend); got.push(e-d) } check(Math.abs(got[0]-got[1])>3,`Held D and F, 0.2 s after G and C join them, are apart by 300 cents and ${f(got[0])} with a 50 ms Bend Time, ${f(got[1])} with 1 s`) }
{ const m=new Max(); m.midi(176,64,127); on(m,60,64); m.run(100); off(m,60,64); m.run(300); const a=m.synth().length; m.midi(176,64,0); m.run(50); check(a===2&&m.synth().length===0&&!m.out.some(x=>x.m[0]===176&&x.m[1]===64),'Pedal holds the notes and their tuning, then lets go') }
{ const m=new Max(); m.midi(178,74,100); m.midi(210,33); m.midi(146,60,90); m.midi(147,64,90); m.run(300); const before=cents(m); m.midi(226,0,72); m.midi(211,55); m.run(20); const s=m.synth(); check(Math.abs(s[0].bend-before[0]-600)<2&&Math.abs(s[1].bend-before[1])<2,'A bend played on one MPE note adds to that note only: '+s.map(x=>f(x.bend)).join(' and ')); check(s[0].slide===100&&s[0].press===33&&s[1].press===55,'Pressure and slide stay with their notes') }
{ const m=new Max(); on(m,60,64); m.run(100); m.midi(224,0,96); m.midi(176,1,70); m.midi(176,101,0); m.run(20); check(m.out.some(x=>x.m.join()==='224,0,96')&&m.out.some(x=>x.m.join()==='176,1,70')&&!m.out.some(x=>x.m[1]===101),'Ordinary pitch wheel and mod wheel go to every note') }
{ const m=new Max(); for(let k=0;k<20;k++) on(m,40+k*2); m.run(100); const a=m.synth().length; for(let k=0;k<20;k++) off(m,40+k*2); m.run(100); check(a===15&&m.synth().length===0,'20 notes: the newest 15 sound, none stick') }
{ const m=new Max(); on(m,60,64); m.run(200); m.midi(176,123,0); m.run(50); const a=m.synth().length; on(m,60); m.run(200); off(m,60); m.run(50); check(a===0&&m.synth().length===0,'All notes off works, and playing goes on'); on(m,60); m.run(100); m.set('reset','bang'); m.run(50); check(m.synth().length===0,'Reset ends the notes') }
{ let seed=7; const r=n=>(seed=(seed*48271)%2147483647)%n, m=new Max(6), held=new Set(); let slow=0; const bang=m.metro; m.metro=()=>bang(); for(let k=0;k<4000;k++){ const x=30+r(60); if(held.has(x)){ off(m,x); held.delete(x) } else if(held.size<15){ on(m,x); held.add(x) } if(r(50)===0) m.midi(176,64,r(2)*127); if(r(9)===0){ const s=performance.now(); m.run(r(40)); slow=Math.max(slow,(performance.now()-s)/40) } } m.midi(176,64,0); for(const x of held) off(m,x); m.run(100); check(m.synth().length===0&&m.ctx,'4000 random events with pedalling leave no stuck notes') }
{ const m=new Max(); on(m,36,43,48,52,55,59,62,64,67,71); m.run(200); const s=performance.now(); m.run(4000); console.log(`      ten held notes use ${f((performance.now()-s)/40)}% of one core here`) }
console.log(failures?'FAILED':'All passed'); process.exitCode=failures?1:0
