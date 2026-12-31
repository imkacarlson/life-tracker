import {prepare} from './daily.mjs'
import {build,projected} from './document.mjs'
import {createHash} from 'node:crypto'
import {convert,render} from './render.cjs'
import assert from 'node:assert/strict'
import {write,read,standard,mentioned} from './readable.mjs'
import {isSection} from './sections.mjs'
import changes from './changes.cjs'
// The exact text to send as save_changes proposals. Pass every full export the proposals
// were built from, including pages that links or copies point to. A batch that creates,
// moves or renames sections (see sections.mjs) also needs the list_sections result.
export function approvalText(proposals,exports,tree){
 const all=[proposals].flat(),pages=new Map()
 const list=[...all.filter(isSection),...all.filter(p=>!isSection(p))]
 assert(list.filter(isSection).length<=10&&list.filter(p=>!isSection(p)).length<=4,'too many changes for one save')
 for(const p of list.filter(p=>isSection(p)&&!p.create)){
  const now=tree?.notebooks.flatMap(n=>n.sections).find(s=>s.id===p.section_id)
  assert(now?.updated_at===p.updated_at,'read list_sections again')
 }
 const {apply,hash,seedFor}=changes
 for(const id of [...list.map(p=>p.page_id).filter(Boolean),...mentioned(list)]){
  const found=exports.filter(x=>x.id===id)
  assert(found.length,'missing page export')
  pages.set(id,{title:found[0].title,section_id:found[0].section_id,docs:found.filter(x=>x.blocks).map(x=>x.blocks)})
 }
 for(const p of list.filter(p=>p.format==='tracker-review-2')){
  const page=exports.find(x=>x.id===p.page_id&&hash(x)===p.before)
  assert(page,'use the export this proposal was drafted from')
  // Replay without the generated IDs, exactly as the server will.
  const {root}=apply({type:'doc',content:page.blocks},standard(p).edits,false,seedFor(page.id,page.updated_at))
  assert.equal(hash({...page,blocks:root.content}),p.after,'draft again without explicit new IDs')
  pages.set(p.page_id,{...pages.get(p.page_id),docs:[page.blocks,root.content]})
 }
 const text=write(list,pages,tree)
 assert.deepEqual(read(text).proposals,list.map(p=>standard(p,pages.get(p.page_id),tree)),'text does not match the proposal')
 assert(text.length<=110000,'too large, use smaller batches')
 return text
}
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