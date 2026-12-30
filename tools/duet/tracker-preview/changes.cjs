// Shared, offline operation engine. The trusted copy replays operations on full editor nodes.
const assert=require('node:assert/strict')
const {randomUUID,createHash}=require('node:crypto')
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(x)
const clean=x=>typeof x==='string'&&x.length<=8000&&x.trim()&&!/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(x)
function date(x){
 assert(clean(x),'invalid date text')
 const hits=[...x.matchAll(/(?<![\d/])(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?(?![\d/])/g)]
 const m=hits.length===1&&hits[0]
 assert(m&&!/\d\s*\//.test(x.replace(m[0],'')),'expected one date')
 assert(m,'use M/D or M/D/YYYY')
 const y=Number(m[3]||2000),d=new Date(Date.UTC(y,m[1]-1,+m[2]))
 assert(y>=1000&&d.getUTCMonth()===m[1]-1&&d.getUTCDate()===+m[2],'invalid calendar date')
 return m
}
function replacement(old,value,keepContext){
 const a=date(old),b=date(value)
 assert(!a[3]||b[3],'preserve explicit year')
 if(keepContext&&value===b[0])return old.slice(0,a.index)+value+old.slice(a.index+a[0].length)
 return value
}
const kinds=['taskItem','listItem']
// With a seed (page ID and version) new IDs are derived, not random. The approval text can
// then leave them out, because the server works out the same IDs from the same edits.
function idMaker(seed){
 let n=0
 return ()=>{
  if(!seed)return randomUUID()
  const h=createHash('sha256').update(seed+'|'+n++).digest('hex')
  return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20,32)
 }
}
const seedFor=(id,version)=>id+'|'+version
function apply(input,steps,raw=false,seed=null){
 const newId=idMaker(seed)
 assert(Array.isArray(steps)&&steps.length&&steps.length<=50)
 const root=structuredClone(input),ops=structuredClone(steps),changes=[]
 const attr=n=>raw?n.attrs||{}:n
 const mark=(n,k)=>raw?n.marks?.some(m=>m.type===k):n[k]
 const label=n=>n.type==='text'?n.text:n.type==='hardBreak'?'\n':(n.content||[]).map(label).join(n.type==='paragraph'||n.type==='heading'?'':'\n')
 const scan=(node,fn,path=[])=>{fn(node,path);node.content?.forEach(c=>scan(c,fn,[...path,node]))}
 const known=new Set(),removed=new Set(),destinations=new Set()
 scan(root,n=>{const id=attr(n).id;if(id){assert(!known.has(id),'duplicate ID');known.add(id)}})
 function find(id){
  assert(uuid(id),'block ID required')
  let hit
  scan(root,(n,path)=>{if(attr(n).id===id)hit={n,path}})
  assert(hit&&['paragraph','heading'].includes(hit.n.type),'missing line')
  return hit
 }
 function line(id){
  const {n,path}=find(id)
  assert(n.type==='paragraph')
  const par=path.at(-1)
  if(kinds.includes(par.type)){
   assert(par.content[0]===n,'use first paragraph of item')
   return {unit:par,parent:path.at(-2),n}
  }
  assert(['doc','tableCell','tableHeader','blockquote'].includes(par.type),'unsupported container')
  return {unit:n,parent:par,n}
 }
 function changeMark(n,k,v){
  assert(typeof v==='boolean')
  if(!!mark(n,k)===v)return
  if(!raw){if(v)n[k]=true;else delete n[k];return}
  const marks=(n.marks||[]).filter(m=>m.type!==k)
  if(v)marks.push({type:k})
  if(marks.length)n.marks=marks;else delete n.marks
 }
 function highlighted(text){
  date(text)
  return raw?{type:'text',text,marks:[{type:'highlight',attrs:{color:'#67e8f9'}}]}:{type:'text',text,highlight:'#67e8f9'}
 }
 function fields(o,allowed){assert(Object.keys(o).every(k=>['op','id',...allowed].includes(k)),'unexpected field')}
 for(const o of ops){
  if(o.op==='insert_blocks'){
   fields(o,['blocks','position'])
   assert(['before','after','start','end'].includes(o.position))
   assert(root.type==='doc'&&Array.isArray(root.content))
   const edge=['start','end'].includes(o.position)
   const idx=edge?(o.position==='start'?0:root.content.length):root.content.findIndex(b=>attr(b).id===o.id)
   assert(edge?o.id===undefined:uuid(o.id)&&idx>=0,'use a top-level anchor')
   assert(Array.isArray(o.blocks)&&o.blocks.length&&o.blocks.length<=50)
   let count=0
   function build(b,allowed,depth=0){
    assert(depth<10&&++count<=400&&allowed.includes(b.type))
    const k=b.type,a={},out={type:k}
    const keys=['type','content']
    if(k==='text'){
     assert(clean(b.text)&&Object.keys(b).every(x=>['type','text','bold','italic','underline','strike','highlight'].includes(x)))
     out.text=b.text
     for(const x of ['bold','italic','underline','strike'])if(b[x]!==undefined)changeMark(out,x,b[x])
     if(b.highlight!==undefined){
      assert(/^#[0-9a-f]{6}$/i.test(b.highlight)&&typeof b.highlight==='string')
      if(/\d\//.test(b.text))date(b.text)
      if(raw)(out.marks??=[]).push({type:'highlight',attrs:{color:b.highlight}})
      else out.highlight=b.highlight
     }
     return out
    }
    if(!['tableRow','tableCell','tableHeader','taskItem','listItem'].includes(k)){
     keys.push('id')
     if((!raw||seed)&&b.id===undefined)b.id=newId()
     assert(uuid(b.id)&&!known.has(b.id)&&b.id===b.id.toLowerCase())
     known.add(b.id);a.id=b.id
    }
    if(k==='heading'){keys.push('level');assert(Number.isInteger(b.level)&&b.level>=1&&b.level<=6);a.level=b.level}
    if(k==='taskItem'){keys.push('checked');assert(typeof b.checked==='boolean');a.checked=b.checked}
    if(['tableCell','tableHeader'].includes(k)){
     a.colspan=1;a.rowspan=1;keys.push('backgroundColor')
     if(b.backgroundColor!==undefined){assert(typeof b.backgroundColor==='string'&&/^#[0-9a-f]{6}$/i.test(b.backgroundColor));a.backgroundColor=b.backgroundColor}
    }
    assert(Object.keys(b).every(x=>keys.includes(x)))
    const children={paragraph:['text'],heading:['text'],table:['tableRow'],tableRow:['tableCell','tableHeader'],bulletList:['listItem'],orderedList:['listItem'],taskList:['taskItem']}[k]||['paragraph','bulletList','orderedList','taskList']
    assert(Array.isArray(b.content)&&(b.content.length||k==='paragraph'))
    if(kinds.includes(k))assert(b.content[0].type==='paragraph')
    if(k==='table')assert(b.content.every(row=>row.content.length===b.content[0].content.length))
    if(raw)out.attrs=a;else Object.assign(out,a)
    if(b.content.length)out.content=b.content.map(c=>build(c,children,depth+1))
    return out
   }
   const blocks=o.blocks.map(b=>build(b,['heading','paragraph','table','bulletList','orderedList','taskList']))
   root.content.splice(idx+Number(o.position==='after'),0,...blocks)
   changes.push({op:o.op,position:o.position,blocks:o.blocks})
   continue
  }
  const {n}=find(o.id),before=label(n)
  const op=o.op??'edit'
  assert(!Object.hasOwn(o,'op')||typeof o.op==='string')
  if(op==='edit'||op==='date'){
   fields(o,op==='date'?['run','from','to']:['run','from','to','strike','underline'])
   if(op==='date'&&o.run===undefined){
    assert(o.from===undefined&&!n.content?.some(t=>mark(t,'highlight')),'select the existing date run')
    n.content??=[]
    const last=n.content.at(-1)
    if(last&&last.type!=='hardBreak'&&!/\s$/.test(last.text||'')){
     if(last.type==='text'&&!(raw?last.marks?.length:Object.keys(last).length>2))last.text+=' '
     else n.content.push({type:'text',text:' '})
    }
    n.content.push(highlighted(o.to))
   }else{
    assert(Number.isSafeInteger(o.run)&&o.run>=0)
    const t=n.content[o.run]
    assert(t?.type==='text'&&t.text===o.from&&!mark(t,'link')&&!t.reference,'stale or linked run')
    const old=hash(t)
    if(op==='date'){
     date(o.to)
     if(mark(t,'highlight'))date(t.text)
     else { date(t.text); if(raw)(t.marks??=[]).push(...highlighted(o.to).marks);else t.highlight='#67e8f9' }
    }
    if(o.to!==undefined){
     assert(clean(o.to))
     if(op==='date'||(mark(t,'highlight')&&/\d\s*\//.test(o.from))) t.text=replacement(o.from,o.to,op==='date')
     else {if(mark(t,'highlight')&&/\d\s*\//.test(o.to))date(o.to);t.text=o.to}
    }
    for(const k of ['strike','underline'])if(o[k]!==undefined)changeMark(t,k,o[k])
    assert(hash(t)!==old,'no change')
   }
   changes.push({op,id:o.id,before,after:label(n),run:o.run,strike:o.strike,underline:o.underline})
   continue
  }
  const src=line(o.id),{unit,parent}=src
  if(op==='check'){
   fields(o,['from','to'])
   assert(unit.type==='taskItem'&&typeof o.from==='boolean'&&typeof o.to==='boolean'&&o.from!==o.to&&!!attr(unit).checked===o.from)
   if(raw)(unit.attrs??={}).checked=o.to;else unit.checked=o.to
   changes.push({op,id:o.id,before,from:o.from,to:o.to})
   continue
  }
  if(op==='remove'){
   fields(o,['from'])
   assert(before===o.from&&parent.content.length>1,'stale line or last child')
   assert(unit===n||unit.content.length===1,'cannot silently delete nested children')
   scan(unit,t=>{
    assert(['text','paragraph','listItem','taskItem','hardBreak'].includes(t.type),'protected content')
    if(attr(t).id)removed.add(attr(t).id.toLowerCase())
    if(t.reference)destinations.add(t.reference.toLowerCase())
    for(const m of t.marks||[])if(m.type==='link'){
     const fragment=String(m.attrs?.href||'').split('#')[1]
     const id=new URLSearchParams(fragment).get('block')
     if(id)destinations.add(id.toLowerCase())
    }
   })
   parent.content.splice(parent.content.indexOf(unit),1)
   changes.push({op,id:o.id,before})
   continue
  }
  assert(['move','add'].includes(op))
  fields(o,op==='move'?['from','anchor','position']:['text','date','checked','position','new_id'])
  const dest=op==='move'?line(o.anchor):src
  assert(['before','after'].includes(o.position))
  let insert
  if(op==='move'){
   assert(before===o.from&&dest.unit!==unit&&dest.parent.type===parent.type&&dest.unit.type===unit.type,'incompatible destination')
   assert(dest.parent===parent||parent.content.length>1,'would empty source')
   scan(unit,t=>assert(t!==dest.unit&&t!==dest.parent,'cannot move into descendant'))
   insert=unit
   parent.content.splice(parent.content.indexOf(unit),1)
  }else{
   assert(clean(o.text))
   if((!raw||seed)&&o.new_id===undefined)o.new_id=newId()
   assert(uuid(o.new_id)&&!known.has(o.new_id));known.add(o.new_id)
   const text=[{type:'text',text:o.text+(o.date!==undefined?' ':'')}]
   if(o.date!==undefined)text.push(highlighted(o.date))
   const p={type:'paragraph',...(raw?{attrs:{id:o.new_id}}:{id:o.new_id}),content:text}
   assert(o.checked===undefined||unit.type==='taskItem'&&typeof o.checked==='boolean')
   const attrs=unit.type==='taskItem'?{checked:o.checked??false}:{}
   insert=unit===n?p:{type:unit.type,...(raw?{attrs}:attrs),content:[p]}
  }
  const i=dest.parent.content.indexOf(dest.unit)
  assert(i>=0)
  dest.parent.content.splice(i+Number(o.position==='after'),0,insert)
  changes.push({op,id:o.id,content:label(insert),position:o.position,anchor:label(dest.n),checked:attr(insert).checked})
 }
 if(removed.size){
  for(const id of destinations)assert(!removed.has(id),'linked destination')
  scan(root,t=>{
   if(t.reference)assert(!removed.has(t.reference.toLowerCase()),'incoming reference')
   for(const m of t.marks||[])if(m.type==='link'){
    const url=decodeURIComponent(String(m.attrs?.href||'')).toLowerCase()
    for(const id of removed)assert(!url.includes(id),'incoming reference')
   }
  })
 }
 assert(hash(root)!==hash(input),'no changes')
 return {root,ops,changes,removed:[...removed]}
}
module.exports={apply,hash,seedFor}