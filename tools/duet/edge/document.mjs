import {edit} from './native-edit.mjs'
import {check,locate,isId,validText,inspect} from './native-model.mjs'
import {isLocalName} from './sections.mjs'
import {prepareAssets} from './native-assets.mjs'
// newSections: Map of local_id -> section ID for sections created in the same batch.
// A local preview has no IDs yet, so it leaves the map out.
export async function build(change,read,owner,newSections=null){
 const {page_id,updated_at,create=false,title,new_section,operations=[]}=change
 let {section_id}=change
 if(new_section!==undefined){
  check(isLocalName(new_section)&&section_id===undefined)
  section_id=newSections?newSections.get(new_section):crypto.randomUUID()
  check(section_id)
 }
 check(typeof create==='boolean'&&Array.isArray(operations)&&operations.length<=50)
 check(Object.keys(change).every(k=>['page_id','updated_at','create','title','section_id','new_section','operations','format'].includes(k)))
 check(create?!page_id&&!updated_at&&isId(section_id)&&title:isId(page_id)&&updated_at)
 const base=create?null:await read(page_id)
 if(!create)check(base?.updated_at===updated_at,'refresh_version',409)
 if(title!==undefined)check(validText(title)&&title.trim()&&title.length<=200)
 if(section_id!==undefined)check(isId(section_id))
 const p={id:base?.id??crypto.randomUUID(),title:title??base.title,section_id:section_id??base?.section_id,base,removed:[],sources:[],names:{}}
 const initial=base?.content??{type:'doc',content:[]}
 const refs=new Map(),sources=new Map(),ops=structuredClone(operations)
 const get=async id=>{
  check(isId(id))
  if(!sources.has(id)){
   check(sources.size<8)
   const src=await read(id)
   check(src?.id===id&&src.content)
   sources.set(id,src.content)
   p.sources.push({id,updated_at:src.updated_at,section_id:src.section_id,notebook_id:src.notebook_id})
   const params=new URLSearchParams()
   if(src.notebook_id)params.set('nb',src.notebook_id)
   if(src.section_id)params.set('sec',src.section_id)
   params.set('pg',id)
   refs.set(id+'|','#'+params)
  }
  return sources.get(id)
 }
 async function visit(x,d=0){
  check(d<45)
  if(!x||typeof x!=='object')return
  if(x.reference){
   const {page_id:id,block_id:b}=x.reference
   const doc=await get(id)
   if(b){check(isId(b));locate(doc,b);refs.set(id+'|'+b,refs.get(id+'|')+'&block='+b)}
  }
  for(const key of Object.keys(x))await visit(x[key],d+1)
 }
 for(const o of ops){
  check(['insert','link','webLink','image','copy','format','replace','setBlock','check','move','copyStyle','setCellStyle'].includes(o.op))
  // Only the background of one table cell. The engine could also resize or restyle whole ranges.
  if(o.op==='setCellStyle')check(Object.keys(o).every(k=>['op','target','patch'].includes(k))&&Number.isInteger(o.target?.row)&&Number.isInteger(o.target.column)&&Object.keys(o.patch??{}).join()==='backgroundColor')
  if(o.source_page){
   await get(o.source_page)
   check(p.sources.find(s=>s.id===o.source_page).updated_at===o.source_version)
  }
  await visit(o)
 }
 const uploads=prepareAssets(ops,p,{owner,add_media:true,add_web_links:true})
 p.content=edit(initial,ops,refs,p.names,sources,uploads)
 check(p.content.content?.length&&(!base||p.title!==base.title||p.section_id!==base.section_id||JSON.stringify(initial)!==JSON.stringify(p.content)),'no_change')
 return p
}
export function projected(doc){return doc.content.map(n=>inspect(n))}