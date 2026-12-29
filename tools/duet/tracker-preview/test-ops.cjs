const assert=require('node:assert/strict')
const {draft}=require('./draft.cjs')
const page=require('./daily.json'),cell=page.blocks[1].content[0].content[0],list=cell.content[1]
const [a,b]=list.content,id=a.content[0].id,anchor=b.content[0].id
const from=a.content[0].content.map(t=>t.text).join('')
const initial=JSON.stringify(page)
const steps=[
 {op:'check',id,from:false,to:true},
 {op:'move',id,from,anchor,position:'after'},
 {op:'date',id,run:1,from:'12/31',to:'1/2/2031'},
 {op:'add',id:anchor,position:'after',text:'Test task',date:'2/28',checked:false},
 {op:'remove',id:anchor,from:'Check mailbox'}
]
const result=draft(page,steps),items=result.after.blocks[1].content[0].content[0].content[1].content
assert.equal(items.length,2)
assert.equal(items[0].checked,false)
assert.equal(items[1].checked,true)
assert.deepEqual(items[1].content[1],a.content[1])
assert.equal(items[1].content[0].content[1].highlight,a.content[0].content[1].highlight)
assert.equal(items[0].content[0].content[1].text,'2/28')
assert.equal(JSON.stringify(page),initial)
assert.deepEqual(draft(page,JSON.parse(JSON.stringify(result.proposal.edits))).proposal,result.proposal)
for(const step of [
 {op:'remove',id,from},{op:'check',id,from:true,to:false},
 {...steps[1],anchor:id},{...steps[2],to:'2/29/2031'},
 {...steps[3],new_id:id},{...steps[4],from:'stale'},
 {...steps[0],approved:true},{op:'date',id,to:'1/1'}
])assert.throws(()=>draft(page,[step]))
const bad=structuredClone(page),sub=bad.blocks[1].content[0].content[0].content[1].content[0].content[1]
sub.type='taskList';sub.content[0].type='taskItem'
assert.throws(()=>draft(bad,[{...steps[1],anchor:sub.content[0].content[0].id}]),/descendant/)
assert.ok(draft(page,[{op:'date',id:anchor,to:'12/30'}]).after)
console.log('line, nested, task and date checks passed')
module.exports={page,steps,result}