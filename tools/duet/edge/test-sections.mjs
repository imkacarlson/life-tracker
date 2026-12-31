// Section changes: approval text, the real handler, and refusals. Synthetic data only.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {handle} from './index.js'
import {inspect} from './model.js'
import {read} from './readable.mjs'
import {proposal,preview,approvalText} from '../tracker-preview/workflow.mjs'
import {COLOR_PALETTE} from '../../../src/utils/constants.js'
const require=createRequire(import.meta.url),{convert}=require('../tracker-preview/render.cjs')
const page=require('../tracker-preview/daily.json')
for(const f of ['approval-base','sections'])
 assert.equal(readFileSync(new URL(`./${f}.mjs`,import.meta.url),'utf8'),readFileSync(new URL(`../tracker-preview/${f}.mjs`,import.meta.url),'utf8'),f+' copies differ')
assert(readFileSync(new URL('./sections-v8.sql',import.meta.url),'utf8').includes(`array[${COLOR_PALETTE.map(c=>`'${c}'`).join(',')}]`),'palette differs from the app')

const uid=n=>`30000000-0000-4000-8000-${String(n).padStart(12,'0')}`,v='2026-12-30T01:02:03.123456+00:00'
const section=(n,title,page_count)=>({id:uid(n),title,color:null,sort_order:null,updated_at:v,page_count})
const tree={notebooks:[{id:uid(1),title:'Library',sections:[section(11,'Running',5),section(12,'Home "old"',1)]},{id:uid(2),title:'Archive',sections:[]}]}
async function call(path,name,args,change=x=>x){
 let payload
 const edit=path==='edit'
 const req=new Request('https://example.invalid/tracker-duet-read/'+path,{method:'POST',headers:{'content-type':'application/json','x-api-key':(edit?'dte_':'dtr_')+'0'.repeat(64)},body:JSON.stringify({id:1,jsonrpc:'2.0',method:'tools/call',params:{name,arguments:args}})})
 const res=await handle(req,async(action,h,a)=>{
  if(action==='editor_auth'||action==='auth')return {status:200,owner:'example'}
  if(action==='editor_sections'||action==='sections')return {status:200,...change(structuredClone(tree))}
  if(action==='editor_read')return a.page_id===page.id?{status:200,pages:[{...page,content:{type:'doc',content:page.blocks.map(convert)}}]}:{status:404,pages:[]}
  if(action==='editor_save'){payload=a.payload;return {status:200}}
  throw Error(action)
 })
 const body=await res.json()
 return {payload,reply:body.result&&JSON.parse(body.result.content[0].text)}
}
const save=(proposals,change)=>call('edit','save_changes',{proposals,approved:true,preview_shown:true},change)
assert.deepEqual((await call('mcp','list_sections',{})).reply,tree)

// The first real use: move two sections out, add one, and add a page with a table inside it.
const moves=[11,12].map(n=>({format:'section-1',section_id:uid(n),updated_at:v,notebook_id:uid(2)}))
const added={format:'section-1',create:true,local_id:'tv',title:'TV Shows',notebook_id:uid(1)}
const cell=(text,more)=>({...more,blocks:[{type:'paragraph',runs:text?[{text}]:[]}]})
const log=await preview({create:true,title:'TV Log',new_section:'tv',operations:[{op:'insert',at:{position:'start'},blocks:[{type:'table',rows:[[cell('Show',{header:true}),cell('Status',{header:true})],[cell('Example'),cell('')]]}]}]},[])
const text=approvalText([log.proposal,...moves,added],[],tree) // Any order in, sections first out.
if(process.argv.includes('--show'))console.log(text)
assert(text.startsWith(`Life Tracker changes

Move section: "Running" from notebook "Library" to notebook "Archive", with its 5 pages

Move section: "Home \\"old\\"" from notebook "Library" to notebook "Archive", with its 1 page

New section: "TV Shows" in notebook "Library"

New page: "TV Log" in new section "TV Shows"

1. Insert at the start of the page:
   Table:
`))
const out=await save(text)
assert.deepEqual(out.reply.revisions,[read(text).check])
const [a,b,c]=out.payload.sections
assert.deepEqual(a,{id:uid(11),title:'Running',notebook_id:uid(2),notebook_title:'Archive',base:{title:'Running',updated_at:v,page_count:5,notebook_id:uid(1),notebook_title:'Library'}})
assert.equal(b.id,uid(12))
assert.deepEqual({...c,id:0},{id:0,title:'TV Shows',notebook_id:uid(1),notebook_title:'Library',base:null})
assert.equal(out.payload.pages.length,1)
assert.equal(out.payload.pages[0].section_id,c.id)
const bare=x=>JSON.parse(JSON.stringify(x,(k,v)=>k==='id'?undefined:v))
assert.deepEqual(bare(out.payload.pages[0].content.content.map(n=>inspect(n))),bare(log.after.blocks))

// Renames, with and without a move, an existing page into a new section, sections alone.
const rename={format:'section-1',section_id:uid(11),updated_at:v,title:'Old running'}
const both={...moves[1],title:'Old home'}
const into=await preview({page_id:page.id,updated_at:page.updated_at,new_section:'tv',operations:[]},[page])
const second=approvalText([rename,both,added,into.proposal],[page],tree)
for(const s of ['Rename section: "Running" in notebook "Library" to "Old running"','with its 1 page, renamed to "Old home"','1. Move the page to new section "TV Shows"'])assert(second.includes(s),s)
const two=await save(second)
assert.equal(two.payload.sections[0].notebook_id,uid(1))
assert.equal(two.payload.sections[1].title,'Old home')
assert.equal(two.payload.pages[0].section_id,two.payload.sections[2].id)
assert.deepEqual((await save(approvalText(rename,[],tree))).payload.pages,[])

// Refusals. Nothing may reach the database.
const recode=t=>{const i=t.lastIndexOf('Check: ');return t.slice(0,i)+'Check: '+createHash('sha256').update(t.slice(0,i)).digest('hex').slice(0,16)}
for(const [name,bad] of Object.entries({
 'wrong section name':text.replace('Move section: "Running"','Move section: "Walking"'),
 'wrong page count':text.replace('its 5 pages','its 4 pages'),
 'wrong target notebook':text.replace('to notebook "Archive"','to notebook "Library"'),
 'wrong new notebook':text.replace('"TV Shows" in notebook "Library"','"TV Shows" in notebook "Archive"'),
 'wrong page section':text.replace('in new section "TV Shows"','in new section "Other"'),
 'swapped section':text.replace(uid(11),uid(12)),
 'unknown section':text.replace(uid(11),uid(99)),
 'hidden section change':text.replace('\nNew section: tv','\nNew section: x in notebook '+uid(1)+'\nNew section: tv'),
 'hidden page move':second.replace('1. Move the page to new section "TV Shows"\n\n',''),
 'missing local name':text.replace('operations in new section tv','operations in new section x')})){
 assert(![text,second].includes(bad),name+' did not change anything')
 const r=await save(recode(bad))
 assert(!r.payload&&r.reply?.error,name)
}
assert.equal((await save(text,t=>{t.notebooks[0].sections[0].updated_at='later';return t})).reply.error,'refresh_version')
assert.equal((await save(text,t=>{t.notebooks[0].sections[0].page_count=6;return t})).reply.error,'invalid_target_or_template')
assert((await save(JSON.stringify([added]))).reply.error) // Sections never go in as JSON.
const jsonPage=proposal({create:true,title:'X',new_section:'tv',operations:log.proposal.operations})
assert((await save(JSON.stringify([jsonPage]))).reply.error)
for(const bad of [[{...added,title:' x '}],[{...added,color:'#ffffff'}],[added,added],[jsonPage],[{...moves[0],notebook_id:uid(1)}],[{...moves[0],updated_at:'old'}],[moves[0],rename],Array(11).fill(0).map((_,i)=>({...added,local_id:'s'+i}))]){
 let t
 try{t=approvalText(bad,[],tree)}catch{continue}
 const r=await save(t) // Only the doubled section gets this far.
 assert(!r.payload&&r.reply?.error,JSON.stringify(bad[0]))
}
console.log('PASS sections: list, move, rename, create, page in a new section, tampering refused')
