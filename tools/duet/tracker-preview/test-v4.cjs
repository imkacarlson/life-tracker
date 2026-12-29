const assert=require('node:assert/strict'),{draft}=require('./draft.cjs')
const {randomUUID}=require('node:crypto')
const id=randomUUID(),other=randomUUID(),target=randomUUID()
const p={id:randomUUID(),updated_at:'v',next_offset:null,blocks:[
 {type:'paragraph',id,content:[{type:'text',text:'Task '},{type:'text',text:'[1]',link:true,reference:target}]},
 {type:'paragraph',id:other,content:[{type:'text',text:'EOD 12/30',highlight:'#abc'}]},
 {type:'paragraph',id:target,content:[{type:'text',text:'Original'}]}]}
const steps=[{op:'remove',id,from:'Task [1]'},{op:'date',id:other,run:0,from:'EOD 12/30',to:'1/2/2027'},{op:'add',id:other,text:'Return book',date:'EOD 1/3',position:'after'}]
const result=draft(p,steps)
assert.deepEqual(result.after.blocks[2],p.blocks[2])
assert.equal(result.after.blocks[0].content[0].text,'EOD 1/2/2027')
assert.equal(result.after.blocks[0].content[0].highlight,'#abc')
assert.equal(result.after.blocks[1].content[1].highlight,'#67e8f9')
for(const op of ['edit','date'])for(const to of ['EOD 2/29/2027','4/31','12/30/27','12/30 and 1/2'])assert.throws(()=>draft(p,[{...steps[1],op,to}]))
const del={op:'remove',id:target,from:'Original'}
assert.throws(()=>draft(p,[del]))
assert.throws(()=>draft(p,[steps[0],del]))
console.log('linked removal, cyan, contextual dates PASS')
module.exports={p,result}