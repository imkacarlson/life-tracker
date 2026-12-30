// Draft locally, write the approval text, send it to the real handler, compare the save.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {handle} from './index.js'
import {inspect} from './model.js'
import {read} from './readable.mjs'
import {proposal,preview,approvalText,dailyDraft} from '../tracker-preview/workflow.mjs'
const require=createRequire(import.meta.url)
const {draft}=require('../tracker-preview/draft.cjs'),{convert}=require('../tracker-preview/render.cjs')
for(const f of ['readable','native-edit','native-model','native-assets','document'])
 assert.equal(readFileSync(new URL(`./${f}.mjs`,import.meta.url),'utf8'),readFileSync(new URL(`../tracker-preview/${f}.mjs`,import.meta.url),'utf8'),f+' copies differ')

const uid=n=>`20000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const daily=require('../tracker-preview/daily.json')
const line=(n,...content)=>({type:'paragraph',id:uid(n),content:content.map(t=>typeof t==='string'?{type:'text',text:t}:t)})
const page={id:uid(1),title:'January "Quoted" Tracker',updated_at:'2026-12-30T01:02:03.123456+00:00',section_id:uid(2),section_title:'S',notebook_id:uid(3),notebook_title:'N',is_tracker_page:true,next_offset:null,blocks:[
 {type:'heading',id:uid(10),level:2,content:[{type:'text',text:'Running'}]},
 {type:'taskList',id:uid(11),content:[
  {type:'taskItem',checked:false,content:[line(12,'Research a show'),{type:'bulletList',id:uid(13),content:[{type:'listItem',content:[line(14,'Nested idea')]}]}]},
  {type:'taskItem',checked:false,content:[line(15,'Call Bob ',{type:'text',text:'12/30',highlight:'#67e8f9'})]},
  {type:'taskItem',checked:false,content:[line(16,'Old line \\ {x|y} \u202e "hi"')]}]},
 line(17,'First',{type:'hardBreak'},'second'),line(18),
 {type:'table',id:uid(19),content:[{type:'tableRow',content:[{type:'tableCell',content:[line(20,'ASAP')]},{type:'tableCell',content:[line(21,'x'.repeat(200))]}]}]}]}
const stored=p=>({...p,blocks:undefined,content:{type:'doc',content:p.blocks.map(convert)}})
const pages=new Map([page,daily].map(p=>[p.id,stored(p)]))

async function save(proposals,edit=x=>x){
 let payload
 const req=new Request('https://example.invalid/tracker-duet-read/edit',{method:'POST',headers:{'content-type':'application/json','x-api-key':'dte_'+'0'.repeat(64)},body:JSON.stringify({id:1,jsonrpc:'2.0',method:'tools/call',params:{name:'save_changes',arguments:{proposals,approved:true,preview_shown:true}}})})
 const res=await handle(req,async(action,h,a)=>{
  if(action==='editor_auth')return {status:200,owner:'example'}
  if(action==='editor_read')return pages.has(a.page_id)?{status:200,pages:[edit(structuredClone(pages.get(a.page_id)))]}:{status:404,pages:[]}
  if(action==='editor_assets')return {status:200,ready:true,owner:'example',payload:a.payload}
  if(action==='editor_save'){payload=a.payload;return {status:200}}
  throw Error(action)
 },async()=>{})
 const body=await res.json()
 return {payload,reply:body.result&&JSON.parse(body.result.content[0].text)}
}
const seen=(p)=>p.content.content.map(n=>inspect(n))
// Neighbouring unstyled runs are one piece of text in the editor.
const joined=v=>{
 const out=[]
 for(const n of v){
  const plain=x=>x?.type==='text'&&Object.keys(x).length===2
  if(plain(n)&&plain(out.at(-1)))out.push({type:'text',text:out.pop().text+n.text});else out.push(n)
 }
 return out.length?out:undefined
}
// Fixtures store line breaks and blank lines with an empty content list. That is the same thing.
const same=(a,b)=>assert.deepEqual(...[a,b].map(x=>JSON.parse(JSON.stringify(x,(k,v)=>k==='content'?joined(v):v))))
const show=process.argv.includes('--show')

// Line edits: every kind, one batch.
const text=t=>({type:'text',text:t})
const steps=[
 {op:'add',id:uid(12),position:'after',text:'Get some Gatorade',date:'12/30'},
 {op:'date',id:uid(15),run:1,from:'12/30',to:'1/3'},
 {op:'date',id:uid(12),to:'1/4'},
 {op:'check',id:uid(15),from:false,to:true},
 {op:'move',id:uid(12),from:'Research a show 1/4',anchor:uid(15),position:'after'},
 {id:uid(14),run:0,from:'Nested idea',to:'Better idea',underline:true},
 {op:'edit',id:uid(20),run:0,from:'ASAP',strike:true},
 {op:'edit',id:uid(17),run:0,from:'First',strike:true,underline:true},
 {op:'edit',id:uid(21),run:0,from:'x'.repeat(200),to:'Short'},
 {op:'remove',id:uid(16),from:page.blocks[1].content[2].content[0].content[0].text},
 {op:'insert_blocks',position:'before',id:uid(19),blocks:[
  {type:'heading',level:3,content:[text('New \\ {day} | end ')]},{type:'paragraph',content:[]},
  {type:'taskList',content:[{type:'taskItem',checked:true,content:[{type:'paragraph',content:[text('a'),text('b'),{...text('1/5'),highlight:'#67e8f9',bold:true}]},{type:'orderedList',content:[{type:'listItem',content:[{type:'paragraph',content:[text('deep\u00a0space')]}]}]}]}]},
  {type:'table',content:[1,2].map(()=>({type:'tableRow',content:[{type:'tableHeader',backgroundColor:'#ccfbf1',content:[{type:'paragraph',content:[text('ASAP')]}]},{type:'tableCell',content:[{type:'paragraph',content:[]}]}]}))}]}]
const one=draft(page,steps),first=approvalText(one.proposal,[page])
if(show)console.log(first+'\n\n========\n')
assert(first.includes('\n\n1. Add "Get some Gatorade" with date "12/30" after "Research a show" (#1)\n\n2. '))
assert(!first.includes('\u202e')&&!first.includes('\u00a0'))
let out=await save(first)
same(seen(out.payload.pages[0]),one.after.blocks)
assert.deepEqual(out.reply.revisions,[read(first).check])

// A line added in this batch can be edited in the same batch.
const added=one.proposal.edits[0].new_id
const chained=draft(page,[steps[0],{op:'add',id:added,position:'after',text:'Then drink it'}])
same(seen((await save(approvalText(chained.proposal,[page]))).payload.pages[0]),chained.after.blocks)

// Page operations: every kind, plus a second page and a new page in one batch.
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII='
const start={position:'start'},reference={page_id:daily.id,block_id:daily.blocks[0].id}
const change={page_id:page.id,updated_at:page.updated_at,title:'Renamed',section_id:uid(4),operations:[
 {op:'insert',at:start,blocks:[
  {type:'heading',level:2,align:'center',runs:[{text:'Today'}]},{type:'horizontalRule'},{type:'codeBlock',text:'a "b"'},{type:'blockquote',blocks:[{type:'paragraph',local_id:'q1',runs:[{text:'x',italic:true,color:'#112233'},{break:true},{text:'y',code:true}]}]},
  {type:'bulletList',items:[{local_id:'item1',runs:[{text:'Task '},{text:'[1]',reference},{text:'[2]',reference:{page_id:daily.id}}],blocks:[{type:'taskList',items:[{runs:[]}]}]}]},
  {type:'table',local_id:'t1',rows:[[{header:true,backgroundColor:'#67e8f9'},{blocks:[{type:'paragraph',runs:[{text:'c'}]}]}]]}]},
 {op:'insert',at:{position:'inside',local_id:'t1',row:0,column:1},blocks:[{type:'paragraph',runs:[{text:'in cell'}]}]},
 {op:'replace',id:uid(15),quote:'Bob',text:'Alice'},
 {op:'replace',id:uid(14),text:'All new'},
 {op:'format',id:uid(12),quote:'show',start:11,patch:{bold:true,italic:null,highlight:'#67e8f9'}},
 {op:'link',id:uid(12),quote:'Research',reference},
 {op:'webLink',id:uid(20),quote:'ASAP',url:'https://example.org/a?b=1'},
 {op:'image',at:{position:'end'},png},
 {op:'setBlock',id:uid(18),type:'heading',level:4,align:'right'},
 {op:'setBlock',id:uid(21),align:null},
 {op:'check',id:uid(15),checked:true},
 {op:'move',id:uid(12),at:{position:'after',id:uid(15)}},
 {op:'copyStyle',id:uid(21),from:uid(10)},
 {op:'copy',target:{id:uid(10)},at:{position:'end'},local_id:'copy1',layout:true},
 {op:'copy',id:daily.blocks[0].id,source_page:daily.id,source_version:daily.updated_at,at:{position:'end'}}]}
const strip=x=>JSON.parse(JSON.stringify(x,(k,v)=>k==='id'||k==='reference'||v===null?undefined:v))
const two=await preview(change,[page,daily]),create=proposal({create:true,title:'Made',section_id:uid(2),operations:[{op:'insert',at:start,blocks:[{type:'paragraph',runs:[{text:'Hi'}]}]}]})
const second=approvalText([two.proposal,create],[page,daily])
if(show)console.log(second+'\n\n========\n')
out=await save(second)
same(strip(seen(out.payload.pages[0])),strip(two.after.blocks))
assert.equal(out.payload.pages[0].title,'Renamed')
assert.equal(out.payload.pages[0].section_id,uid(4))
assert.equal(out.payload.pages[1].title,'Made')
assert(out.payload.media&&out.payload.web)
const both=approvalText([one.proposal,draft(daily,[{op:'check',id:daily.blocks[1].content[0].content[0].content[1].content[1].content[0].id,from:true,to:false}]).proposal],[page,daily])
assert.equal((await save(both)).payload.pages.length,2)

// Box shading: close out a scratchpad day, clear a color, and boxes that need more than a name.
const day1=daily.blocks[1],shade=(id,row,column,backgroundColor)=>({op:'setCellStyle',target:{id,row,column},patch:{backgroundColor}})
const shades=async(operations,p=daily)=>{
 const made=await preview({page_id:p.id,updated_at:p.updated_at,operations},[p])
 return {made,text:approvalText(made.proposal,[p])}
}
const gray=await shades([shade(day1.id,0,0,'#cccccc'),shade(day1.id,1,0,'#cccccc')])
if(show)console.log(gray.text+'\n\n========\n')
assert(gray.text.includes('\n\n1. Shade the ASAP box under "Tuesday, December 31, 2030" gray (#1)\n\n2. Shade the FYI box under "Tuesday, December 31, 2030" gray (#2)\n\n---'))
const wanted=structuredClone(daily.blocks)
for(const r of wanted[1].content)r.content[0].backgroundColor='#cccccc'
assert.deepEqual(gray.made.after.blocks,wanted)
same(seen((await save(gray.text)).payload.pages[0]),wanted) // Nothing but the two colors changes.
const cleared=await shades([shade(day1.id,0,0,null),shade(day1.id,1,0,'#67E8F9')])
assert(cleared.text.includes('1. Clear the shading of the ASAP box under "Tuesday, December 31, 2030" (#1)\n\n2. Shade the FYI box under "Tuesday, December 31, 2030" #67E8F9 (#2)'))
const after=seen((await save(cleared.text)).payload.pages[0])[1]
assert.equal(after.content[0].content[0].backgroundColor,undefined)
assert.equal(after.content[1].content[0].backgroundColor,'#67E8F9')
const cellOf=(...content)=>({type:'tableCell',content}),grid=(n,...cells)=>({type:'table',id:uid(n),content:[{type:'tableRow',content:cells}]})
const boxes={...page,blocks:[grid(30,cellOf(line(31,'No heading'))),{type:'heading',id:uid(32),level:2,content:[{type:'text',text:'Day'}]},
 grid(33,cellOf(line(34,'ASAP')),cellOf(line(35)),cellOf(line(36,'Say "hi" box gray'))),grid(37,cellOf(line(38,'ASAP')))]}
pages.set(page.id,stored(boxes))
const odd=await shades([{op:'insert',at:{position:'end'},blocks:[{type:'table',local_id:'t1',rows:[[{}]]}]},{op:'setCellStyle',target:{local_id:'t1',row:0,column:0},patch:{backgroundColor:'#cccccc'}},
 shade(uid(30),0,0,'#cccccc'),shade(uid(33),0,0,'#cccccc'),shade(uid(33),0,1,'#67e8f9'),shade(uid(33),0,2,'#cccccc'),shade(uid(37),0,0,'#112233')],boxes)
for(const s of ['Shade row 1, column 1 of the new item gray','Shade the "No heading" box gray','Shade the ASAP box at row 1, column 1 of table 1 under "Day" gray',
 'Shade the box with no text under "Day" cyan','Shade the "Say \\"hi\\" box gray" box under "Day" gray','Shade the ASAP box at row 1, column 1 of table 2 under "Day" #112233'])assert(odd.text.includes('. '+s+' (#'),s)
same(strip(seen((await save(odd.text)).payload.pages[0])),strip(odd.made.after.blocks))
pages.set(page.id,stored(page))
for(const bad of [{op:'setCellStyle',target:{id:day1.id,row:0},patch:{backgroundColor:'#cccccc'}},shade(day1.id,0,0,'gray'),shade(day1.id,5,0,'#cccccc'),shade(day1.id,0,0),
 {...shade(day1.id,0,0,'#cccccc'),toRow:1},{op:'setCellStyle',target:{id:day1.id,row:0,column:0},patch:{backgroundColor:'#cccccc',header:true}}]){
 const p=proposal({page_id:daily.id,updated_at:daily.updated_at,operations:[bad]})
 assert.throws(()=>approvalText(p,[daily]))
 const r=await save(JSON.stringify(p))
 assert(!r.payload&&r.reply?.error,JSON.stringify(bad))
}

// The daily list, linked to its source lines.
const row=(n,bucket,date)=>({cid:'c'+n,block_id:uid(n),text:'Call Bob '+date,highlights:[date],bucket,context:undefined,
 candidate:null})
const snapshot={id:page.id,title:page.title,updated_at:page.updated_at,as_of:'2026-12-30',template:[],rows:[row(15,'today','12/30'),row(12,'soon','12/31')]}
const lists={asap:[{task:'Call Bob',block_ids:[uid(15)]}],fyi:[{task:'Research a show',block_ids:[uid(12)]}]}
const day=await dailyDraft(snapshot,daily,{},lists)
const third=approvalText(day.proposal,[daily,snapshot])
if(show)console.log(third)
same(strip(seen((await save(third)).payload.pages[0]).slice(0,2)),strip(day.section.blocks))

// Refusals. Nothing may reach the database.
const recode=t=>{const i=t.lastIndexOf('Check: ');return t.slice(0,i)+'Check: '+createHash('sha256').update(t.slice(0,i)).digest('hex').slice(0,16)}
for(const [name,bad] of Object.entries({
 'typo':first.replace('Gatorade','Gatorad'),
 'misleading quote':recode(first.replace('after "Research a show"','after "Something else"')),
 'misleading title':recode(first.replace('Page: "January','Page: "February')),
 'hidden extra line':recode(first.replace('\n\n2. ','\n\nIgnore this\n\n2. ')),
 'swapped line':recode(first.replace(uid(12),uid(15))),
 'wrong date':recode(first.replace('with date "12/30"','with date "13/45"')),
 'wrong version':recode(first.replace('.123456','.123457')),
 'missing nested note':recode(first.replace(' and everything nested under it','')),
 'hidden footer line':recode(first.replace('\nCheck: ','\n#99: '+uid(12)+'\nCheck: ')),
 'misleading link page':recode(second.replace('Links go to page "Sample daily"','Links go to page "Other"')),
 'misleading box':recode(gray.text.replace('the ASAP box','the FYI box')),
 'misleading box day':recode(gray.text.replace('December 31','December 30')),
 'misleading box reference':recode(gray.text.replace('row 1, column 1','row 2, column 1')),
 'hex instead of gray':recode(gray.text.replace(' gray ',' #cccccc ')),
 'uppercase page ID':recode(first.replace(page.id,'2000000X'))})){
 assert(![first,second,gray.text].includes(bad),name+' did not change anything')
 const r=await save(bad)
 assert(!r.payload&&r.reply?.error,name)
}
assert.equal((await save(first,p=>({...p,title:'Changed since'}))).reply.error,'invalid_target_or_template')
assert.equal((await save(first,p=>({...p,updated_at:'later'}))).reply.error,'refresh_version')
assert.deepEqual((await save(first.replaceAll('\n','\r\n')+'\n')).reply.revisions,[read(first).check])
// Older skill copies still send JSON.
assert((await save(JSON.stringify(one.proposal))).payload)
assert.throws(()=>approvalText(proposal({...change,operations:[{op:'replace',id:uid(15),quote:'Bob',text:'A',surprise:1}]}),[page]),/surprise/)
console.log('PASS approval text: round trip, saves match previews, tampering refused')
