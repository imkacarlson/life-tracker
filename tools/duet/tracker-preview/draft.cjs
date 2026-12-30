const {render}=require('./render.cjs')
const {hash,apply,seedFor}=require('./changes.cjs')
const assert=require('node:assert/strict')
function draft(page,steps){
 assert(page.id&&page.updated_at&&page.next_offset===null)
 render(page)
 const {root,ops,changes}=apply({type:'doc',content:page.blocks},steps,false,seedFor(page.id,page.updated_at))
 const after={...structuredClone(page),blocks:root.content}
 render(after)
 const body={format:'tracker-review-2',page_id:page.id,updated_at:page.updated_at,before:hash(page),after:hash(after),edits:ops}
 return {after,changes,proposal:{...body,revision:hash(body)}}
}
module.exports={draft}