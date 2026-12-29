// Offline. Provide {snapshot, enrichment?, edited?} on stdin. No local persistence.
import {plan, blocks} from './tracker-daily.mjs';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const dateOK = s => /^20\d\d-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s))
  && new Date(s).toISOString().slice(0,10) === s;
function check(ok, why){ if (!ok) throw Error(why); }
export function prepare({snapshot:s, enrichment={}, edited}){
  check(s.id && s.updated_at && dateOK(s.as_of) && Array.isArray(s.template), 'Incomplete snapshot');
  const ids = new Map();
  for (const r of s.rows){
    check(r.cid && r.block_id && !ids.has(r.cid), 'Missing or duplicate source key');
    if (r.candidate) check(r.candidate.cid===r.cid && dateOK(r.candidate.deterministicIso), 'Check candidate');
    ids.set(r.cid,r);
  }
  const seen=new Set();
  for(const k of ['resolutions','flagged']) for (const e of enrichment[k]??[]){
    const r=ids.get(e.cid);
    check(r && !seen.has(e.cid) && Boolean(r.candidate)===(k==='resolutions'), 'Invalid enrichment source');
    seen.add(e.cid);
    if(k==='flagged'||e.iso_date!=null) check(dateOK(e.iso_date),'Invalid enriched date');
    if(r.candidate && e.iso_date!=null){
      const c=r.candidate;
      check(c.deterministicIso.slice(5)===e.iso_date.slice(5) &&
        (c.needsAiYear || c.deterministicIso===e.iso_date),'Cannot override parsed date');
    }
  }
  const base=plan(s,enrichment), chosen=edited??base;
  const lines=[];
  for (const k of ['asap','fyi']){
    check(Array.isArray(chosen[k]), 'Send both lists');
    lines.push(k.toUpperCase());
    for (const item of chosen[k]){
      check(typeof item.task==='string' && item.task.trim() && Array.isArray(item.block_ids),'Invalid item');
      lines.push('☐ '+item.task.replace(/[\r\n]+/g,' '));
    }
    if(!chosen[k].length) lines.push('—');
  }
  const fragments=blocks(s,chosen);
  const refs=[];
  function visit(o){
    if(!o || typeof o!=='object') return;
    if(o.reference) {
      check(o.reference.page_id===s.id,'Wrong source page');
      refs.push(o.reference.block_id);
    }
    Object.values(o).forEach(visit);
  }
  visit(fragments);
  const wanted=[...chosen.asap,...chosen.fyi].flatMap(x=>x.block_ids);
  check(JSON.stringify(refs)===JSON.stringify(wanted),'Verify template or references');
  return {asap:chosen.asap,fyi:chosen.fyi,preview:lines.join('\n'),fragments,feedback:base.feedback};
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  console.log(JSON.stringify(prepare(JSON.parse(readFileSync(0,'utf8')))));
}
