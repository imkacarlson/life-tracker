import {handle} from './index.js'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {inspect} from './model.js'
const require=createRequire(import.meta.url)
const {draft}=require('../tracker-preview/draft.cjs')
const p=require('../tracker-preview/daily.json')
const {convert}=require('../tracker-preview/render.cjs')
const raw={...p,content:{type:'doc',content:p.blocks.map(convert)}}
const blocks=[{type:'heading',level:2,content:[{type:'text',text:'Wednesday'}]},{type:'table',content:['ASAP','FYI'].map(text=>({type:'tableRow',content:[{type:'tableCell',backgroundColor:'#67e8f9',content:[{type:'paragraph',content:[{type:'text',text,bold:true}]}]}]}))}]
const make=blocks=>draft(p,[{op:'insert_blocks',position:'start',blocks}])
const {proposal,after}=make(blocks)
assert.throws(()=>make([{type:'script',content:[]}]))
assert.throws(()=>make([{...blocks[0],attrs:{href:'x'}}]))
let saved=false
const db=async(action,h,args)=>{
 if(action==='editor_auth')return {status:200}
 if(action==='editor_read')return {status:200,pages:[raw]}
 if(action==='editor_save'){
  const result=args.payload.pages[0].content.content.slice(0,2).map(x=>inspect(x))
  assert.deepEqual(result,after.blocks.slice(0,2))
  saved=true;return {status:200}
 }

 throw Error(action)
}
async function call(name,a,k='dte_'){
 const req=new Request('https://example.invalid/tracker-duet-read/edit',{method:'POST',headers:{'content-type':'application/json','x-api-key':k+'0'.repeat(64)},body:JSON.stringify({id:1,jsonrpc:'2.0',method:'tools/call',params:{name,arguments:a}})})
 const res=await handle(req,db)
 if(res.status!==200)return res.status
 return JSON.parse((await res.json()).result.content[0].text)
}
assert.equal(await call('save_changes',{},'dtr_'),401)
const args={proposals:JSON.stringify(proposal),approved:true,preview_shown:true}
for(const change of [{approved:false},{preview_shown:false},{proposals:'[]'},{proposals:JSON.stringify([proposal,proposal])},{proposals:JSON.stringify({...proposal,revision:'bad'})}]){
 await call('save_changes',{...args,...change})
 assert(!saved)
}
await call('save_changes',args)
assert(saved)
console.log('PASS direct save, scope, replay, duplicate and approval checks')
