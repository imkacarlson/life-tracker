const assert=require('node:assert/strict'),{render}=require('./render.cjs');
for (const [name,signals] of Object.entries({daily:['Return library books','Check mailbox','<s>','<mark','<input'],table:['colspan="2"','Measure twice','<br'],mixed:['&lt;markup&gt;','[Attachment hidden]','<blockquote']})){
 const d=require('./'+name+'.json'), before=JSON.stringify(d), html=render(d);
 for(const token of signals) assert(html.includes(token),name+' lacks '+token);
 assert.equal(JSON.stringify(d),before);
 assert.throws(()=>render({...d,next_offset:50}));
 assert.throws(()=>render({...d,blocks:[{type:'paragraph',runs:[]}]}));
 console.log(name+' passed');
}
const {convert}=require('./render.cjs')
for(const c of ['rgb(123, 45, 67)','rgba(1, 2, 3, 0.5)','#123456','red']){
 assert.equal(convert({type:'tableCell',backgroundColor:c}).attrs.backgroundColor,c)
 assert.equal(convert({type:'text',text:'example',color:c}).marks[0].attrs.color,c)
}
for(const c of ['rgb(0,0,0);background:url(x)','url(x)','rgb(1,2,3'])assert.throws(()=>convert({type:'tableCell',backgroundColor:c}))
console.log('color tests passed')
