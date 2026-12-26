// Writes "Hybrid Intonation.amxd", a Max for Live MIDI effect. The patch is described here. The script is stored inside the
// device the way Max's Freeze button does it, so there is one file to install. Works in Max 8 (Live 11) and Max 9 (Live 12).
import fs from 'fs'; import path from 'path'; import {fileURLToPath} from 'url'
const here=path.dirname(fileURLToPath(import.meta.url)), SCRIPT='hybridintonation.js', NAME='Hybrid Intonation.amxd'
const code=fs.readFileSync(here+'/tuner.js','utf8')+'\n'+fs.readFileSync(here+'/device.js','utf8')

const boxes=[], lines=[], parameters={}; let n=0
const box=b=>{ const id='obj-'+(++n); boxes.push({box:{id,...b}}); return id }
// text, inlets, outlet types, position
const obj=(text,inn,out,x,y)=>box({maxclass:'newobj',text,numinlets:inn,numoutlets:out.length,outlettype:out,patching_rect:[x,y,Math.max(40,text.length*7+12),22]})
const wire=(a,o,b,i=0)=>lines.push({patchline:{source:[a,o],destination:[b,i]}})

// Notes, at high priority. Each "t" sends from its rightmost outlet first, so nothing depends on where boxes sit.
const midiin=obj('midiin',1,['int'],20,20), split=obj('t i i',1,['int','int'],20,50); wire(midiin,0,split)
const parse=obj('midiparse',1,['','','','int','int','int','int',''],20,80); wire(split,0,parse)
const sustain=obj('sustain @repeatmode 2',3,['int','int'],20,140), unpackIn=obj('unpack 0 0',1,['int','int'],20,110); wire(parse,0,unpackIn); wire(unpackIn,1,sustain,1); wire(unpackIn,0,sustain,0)
const pedal=obj('route 64',2,['',''],220,110), down=obj('>= 64',2,['int'],220,140); wire(parse,2,pedal); wire(pedal,0,down); wire(down,0,sustain,2)
const poly=obj('poly 15 1',2,['int','int','int'],20,170); wire(sustain,1,poly,1); wire(sustain,0,poly,0)
const voice=obj('pack 0 0 0',3,[''],20,200); for(const i of [2,1,0]) wire(poly,i,voice,i)
const fan=obj('t l l l',1,['','',''],20,230); wire(voice,0,fan)
//   first the starting bend of a new note
const isOn=obj('if $i3 > 0 then $i1 $i2',3,[''],240,260), pair=obj('unpack 0 0',1,['int','int'],240,290); wire(fan,2,isOn); wire(isOn,0,pair)
const pc=obj('% 12',2,['int'],330,320), look=obj('zl.lookup',2,['',''],330,350), bits=obj('t i i',1,['int','int'],330,380); wire(pair,1,pc); wire(pc,0,look); wire(look,0,bits)
const msb=obj('/ 128',2,['int'],390,410), lsb=obj('% 128',2,['int'],330,410), bendStatus=obj('+ 224',2,['int'],240,410), bend=obj('pack 224 0 64',3,[''],240,440)
wire(bits,1,msb); wire(bits,0,lsb); wire(msb,0,bend,2); wire(lsb,0,bend,1); wire(pair,0,bendStatus); wire(bendStatus,0,bend,0)
//   then the note, then the engine hears about it
const parts=obj('unpack 0 0 0',1,['int','int','int'],20,290), noteStatus=obj('+ 144',2,['int'],20,320), noteOut=obj('pack 144 0 0',3,[''],20,350)
wire(fan,1,parts); wire(parts,2,noteOut,2); wire(parts,1,noteOut,1); wire(parts,0,noteStatus); wire(noteStatus,0,noteOut,0)
const midiout=obj('midiout',1,[],20,480); wire(bend,0,midiout); wire(noteOut,0,midiout)
const toNote=obj('prepend note',1,[''],560,260), toRaw=obj('prepend raw',1,[''],560,80); wire(fan,0,toNote); wire(split,1,toRaw)

// The engine, at low priority. It has its own midiout, so its messages can't land in the middle of a note's.
const js=box({maxclass:'newobj',text:'js '+SCRIPT,numinlets:1,numoutlets:4,outlettype:['','','',''],patching_rect:[560,300,180,22],saved_object_attributes:{filename:SCRIPT,parameter_enable:0}})
wire(toNote,0,js); wire(toRaw,0,js)
const clock=obj('metro 20 @active 1',2,['bang'],700,260); wire(clock,0,js)
const steer=obj('midiout',1,[],560,600); wire(js,0,steer); wire(js,1,look,1)
const stop=box({maxclass:'message',text:'stop',numinlets:2,numoutlets:1,outlettype:[''],patching_rect:[150,170,40,22]}), zero=box({maxclass:'message',text:'0',numinlets:2,numoutlets:1,outlettype:[''],patching_rect:[290,140,30,22]})
const halt=obj('t b b',1,['bang','bang'],720,600); wire(js,3,halt); wire(halt,1,zero); wire(zero,0,sustain,2); wire(halt,0,stop); wire(stop,0,poly,0)

// The panel, 169 pixels high like every Live device.
let py=20; const control=(b,message,name,values)=>{ const id=box({...b,varname:message,parameter_enable:1,patching_rect:[1020,py,60,48],presentation:1,saved_attribute_attributes:{valueof:{parameter_longname:name,parameter_shortname:name,parameter_initial_enable:1,...values}}})
  parameters[id]=[name,name,0]; const p=obj('prepend '+message,1,[''],1100,py,); py+=60; wire(id,0,p); wire(p,0,js); return id }
const dial=(message,name,x,y,w,lo,hi,start,unit,exponent,hint)=>control({maxclass:'live.dial',numinlets:1,numoutlets:2,outlettype:['','float'],presentation_rect:[x,y,w,48],annotation:hint,annotation_name:name},message,name,{parameter_mmin:lo,parameter_mmax:hi,parameter_initial:[start],parameter_type:0,parameter_unitstyle:unit,parameter_exponent:exponent})
dial('wet','Dry/Wet',10,12,70,0,100,100,5,1,'0% is equal temperament with no pitch bend. 100% is hybrid intonation.')
dial('bendtime','Bend Time',90,12,70,0,5000,150,2,3,'How long held notes take to move when new notes change the harmony.')
dial('returntime','Return Time',170,12,70,100,60000,4000,2,3,'How long the sounding notes take to drift back to concert pitch together. All the way up is never.')
dial('chordwindow','Chord Window',250,12,70,0,1000,140,2,2,'Notes this new jump straight to a new pitch, so a loosely played chord settles at once.')
const button=(message,name,on,x,w,toggle,hint)=>control({maxclass:'live.text',numinlets:1,numoutlets:2,outlettype:['',''],mode:toggle,text:name,texton:on,presentation_rect:[x,76,w,20],annotation:hint,annotation_name:name},message,name,toggle?{parameter_enum:['off','on'],parameter_mmax:1,parameter_type:2,parameter_initial:[0]}:{parameter_enum:['off','on'],parameter_mmax:1,parameter_type:2,parameter_initial:[0],parameter_invisible:2})
button('sevenths','Barbershop sevenths','Barbershop sevenths',10,124,1,'Allow ratios with 7, such as 7:4.')
button('fade','Notes fade','Notes fade',142,76,1,'Turn on for piano, plucks and other sounds that die away. Old notes then count for less.')
button('reset','Reset pitch','Reset pitch',226,94,0,'End every note and go back to A440.')
const label=(text,y,size)=>box({maxclass:'comment',text,numinlets:1,numoutlets:0,fontsize:size,patching_rect:[1020,py+y,300,22],presentation:1,presentation_rect:[8,y,314,size+10]})
label('Bend of each note, in cents',104,10); const show=label('Play a chord',122,12); wire(js,2,show)

const patcher={fileversion:1,appversion:{major:8,minor:5,revision:5,architecture:'x64',modernui:1},classnamespace:'box',rect:[60,100,1400,720],openrect:[0,0,330,169],openinpresentation:1,default_fontsize:10,default_fontname:'Arial Bold',gridsize:[8,8],
  devicewidth:330,description:'Tunes chords as you play, with a pitch bend for each note. Put it before an MPE synth.',boxes,lines,parameters:{...parameters,inherited_shortname:1},dependency_cache:[{name:SCRIPT,bootpath:'.',patcherrelativepath:'.',type:'TEXT',implicit:1}],latency:0,is_mpe:1,minimum_live_version:'',minimum_max_version:'',platform_compatibility:0,
  project:{version:1,creationdate:3590052493,modificationdate:3590052493,viewrect:[0,0,300,500],autoorganize:1,hideprojectwindow:1,showdependencies:1,autolocalize:0,contents:{patchers:{},code:{}},layout:{},searchpath:{},detailsvisible:0,amxdtype:0x6d6d6d6d,readonly:0,devpathtype:0,devpath:'.',sortmode:0,viewmode:0},autosave:0}
const le=x=>{ const b=Buffer.alloc(4); b.writeUInt32LE(x); return b }, be=x=>{ const b=Buffer.alloc(4); b.writeUInt32BE(x); return b }, T=x=>Buffer.from(x)
const chunk=(tag,...data)=>{ const d=Buffer.concat(data); return Buffer.concat([T(tag),be(8+d.length),d]) }
const files=[['JSON',NAME,T(JSON.stringify({patcher},null,'\t')+'\n\0'),0x11],['TEXT',SCRIPT,T(code),0]]; let at=16; const DATE=0xe5000000 // fixed, so the same source gives the same file
const list=chunk('dlst',...files.map(([type,name,body,flag])=>{ const padded=Buffer.alloc((name.length+4)&~3); padded.write(name); const e=chunk('dire',chunk('type',T(type)),chunk('fnam',padded),chunk('sz32',be(body.length)),chunk('of32',be(at)),chunk('vers',be(0)),chunk('flag',be(flag)),chunk('mdat',be(DATE))); at+=body.length; return e }))
const frozen=Buffer.concat([T('mx@c'),be(16),be(0),be(at),...files.map(f=>f[2]),list]), out=here+'/'+NAME
fs.writeFileSync(out,Buffer.concat([T('ampf'),le(4),T('mmmm'),T('meta'),le(4),le(7),T('ptch'),le(frozen.length),frozen])); console.log(out)
