import {prepare} from './daily.mjs'
import {build,projected} from './document.mjs'
import {createHash} from 'node:crypto'
import {convert,render} from './render.cjs'
import assert from 'node:assert/strict'
export function proposal(change){
 const body={format:'document-1',...change}
 return {...body,revision:createHash('sha256').update(JSON.stringify(body)).digest('hex')}
}
export async function preview(change,snapshots){
 const p=await build(change,async id=>{
  const s=snapshots.find(x=>x.id===id)
  assert(s&&s.next_offset===null)
  return {...s,content:{type:'doc',content:s.blocks.map(convert)}}
 },'preview')
 return {proposal:proposal(change),after:{blocks:projected(p.content),next_offset:null},urls:p.urls}
}
export async function dailyDraft(snapshot,destination,enrichment={},edited,at={position:'start'}){
 const plan=prepare({snapshot,enrichment,edited})
 assert(plan.fragments.length&&destination.next_offset===null)
 const heading=plan.fragments.find(x=>x.type==='heading')?.runs.map(r=>r.text).join('')
 assert(heading&&!destination.blocks.some(n=>n.type==='heading'&&n.content?.map(x=>x.text).join('').trim()===heading.trim()),'duplicate day or missing heading')
 const change={page_id:destination.id,updated_at:destination.updated_at,operations:[{op:'insert',at,blocks:plan.fragments}]}
 const source={...snapshot,blocks:snapshot.rows.filter(r=>r.block_id).map(r=>({type:'paragraph',id:r.block_id,content:[]})),next_offset:null}
 const {after,proposal:request}=await preview(change,[destination,source])
 const start=at.position==='start'?0:at.position==='end'?destination.blocks.length:destination.blocks.findIndex(b=>b.id===at.id)+Number(at.position==='after')
 const section={blocks:after.blocks.slice(start,start+plan.fragments.length),next_offset:null}
 render(section)
 return {plan,proposal:request,section}
}