import assert from 'node:assert/strict'
import {handle} from './index.js'
import {createHash} from 'node:crypto'
globalThis.Deno={env:{get:()=> 'https://example.invalid'}}
const key='dtr_'+'1'.repeat(64), page_id=crypto.randomUUID(),id=crypto.randomUUID()
const sha=s=>createHash('sha256').update(s).digest('hex')
const page={id:page_id,updated_at:'v1',content:{type:'doc',content:[{type:'paragraph',attrs:{id},content:[{type:'text',text:'Sample',marks:[{type:'link',attrs:{href:'hidden'}}]}]}]}}
let ticket
async function db(action,h,a){
 if(action==='redeem'){
  if(!ticket||ticket.ticket!==a.ticket)return {status:410}
  const result={...ticket,status:200,pages:[page]};ticket=null;return result
 }
 if(h!==sha('duet-read-v1:'+key))return {status:401}
 if(action==='read'&&(a.q||a.offset))return {status:404}
 if(action==='issue')ticket=a
 return {status:200,pages:[page]}
}
const post=(body,path='mcp',k=key)=>handle(new Request('https://example.invalid/functions/v1/tracker-duet-read/'+path,{method:'POST',headers:{'content-type':'application/json','x-api-key':k},body:JSON.stringify(body)}),db)
const call=async(name,args)=> (await post({id:1,jsonrpc:'2.0',method:'tools/call',params:{name,arguments:args}})).json()
assert.equal((await post({},'mcp','')).status,401)
assert.equal((await post({},'mcp',key.replaceAll('1','2'))).status,401)
assert.equal((await call('write_page',{})).error.code,-32602)
assert.equal((await call('inspect_page',{page_id,owner_id:id})).error.code,-32602)
assert.ok((await call('inspect_page',{page_id,updated_at:'bad'})).result.isError)
assert.ok((await call('inspect_page',{page_id,target:{id:crypto.randomUUID()}})).result.isError)
for(const [op,args] of [['export_document',{page_id,target:{id}}],['export_dates',{page_id,as_of:'2026-12-29'}]]){
 const receipt=JSON.parse((await call(op,args)).result.content[0].text)
 assert.equal(receipt.method,'POST')
 const bytes=await (await post(receipt.body,'download','')).text()
 assert.equal(sha(bytes),receipt.sha256)
 assert.equal(Buffer.byteLength(bytes),receipt.bytes)
 assert.ok(!bytes.includes('hidden'))
 if(op==='export_document')assert.ok(bytes.includes('Sample'))
 assert.equal((await post(receipt.body,'download','')).status,410)
}
console.log('PASS')
const tid=crypto.randomUUID()
const table={type:'table',attrs:{id:tid},content:Array.from({length:36},(_,i)=>({type:'tableRow',content:[{type:'tableCell',content:[{type:'paragraph',content:[{type:'text',text:'Task '+i}]}]}]}))}
page.content.content.push(table)
const unpack=async(name,args)=>JSON.parse((await call(name,args)).result.content[0].text)
const first=await unpack('list_rows',{page_id})
assert.equal(first.next_offset,30)
assert.equal((await unpack('list_rows',{page_id,offset:30,updated_at:'v1'})).rows.length,6)
assert.ok((await call('list_rows',{page_id,offset:30})).result.isError)
const found=await unpack('list_rows',{page_id,q:'TASK 33'})
assert.equal(found.total,1)
assert.deepEqual(found.rows[0].target,{id:tid,row:33})
const scoped=await unpack('export_document',{page_id,target:found.rows[0].target,updated_at:found.updated_at})
const doc=await (await post(scoped.body,'download','')).json()
assert.equal(doc.blocks[0].content.length,1)
assert.ok(JSON.stringify(doc).includes('Task 33'))
table.content[0].content[0].attrs={rowspan:2}
assert.equal((await unpack('list_rows',{page_id})).rows[0].target,null)
console.log('row index PASS')
delete table.content[0].content[0].attrs
const nested=structuredClone(table)
nested.attrs.id=crypto.randomUUID()
nested.content=nested.content.slice(0,1)
nested.content[0].content[0].content[0].content[0].text='Private 0123'
table.content[0].content[0].content.unshift(nested)
const safe=await unpack('list_rows',{page_id})
assert.equal(safe.total,36)
assert.equal(safe.rows[0].label,'Task 0')
assert(!JSON.stringify(safe).includes('Private'))
for(const q of ['0123','no such word']){
 const result=await unpack('list_rows',{page_id,q})
 assert.deepEqual(result.rows,[])
 assert.equal(result.next_offset,null)
 assert.equal(result.total,0)
}
const opted=await unpack('list_rows',{page_id,q:'private',include_nested:true})
assert.equal(opted.total,1)
assert.deepEqual(opted.rows[0].target,{id:nested.attrs.id,row:0})
assert.equal((await unpack('list_rows',{page_id,q:'  task   33 '})).total,1)
assert.equal((await unpack('list_rows',{page_id,q:'task',offset:30,updated_at:'v1'})).rows.length,6)
assert.equal((await unpack('inspect_page',{page_id,offset:50,updated_at:'v1'})).blocks.length,0)
console.log('filtered reads and nested isolation PASS')