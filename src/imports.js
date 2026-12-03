import {all,one,clean,shiftValues,createSql,stmt,fail} from './db.js';
export async function importSchedule(db,body,actor,now,confirm){
 if(!Array.isArray(body.rows)||!body.rows.length||body.rows.length>150)fail(422,'Import 1 to 150 rows at a time.');
 const id=clean(body.id,50);if(!/^[a-zA-Z0-9-]{16,50}$/.test(id))fail(422,'Reopen the import and try again.');
 if(confirm){const old=await one(db,'SELECT total FROM imports WHERE id=?',id);if(old)return {total:old.total}}
 const [people,models]=await Promise.all([all(db,'SELECT * FROM people WHERE active=1'),all(db,'SELECT * FROM models WHERE active=1')]);
 const key=v=>clean(v).toLowerCase(),seen=new Map(),errors={},accepted=[];
 for(const [idx,r] of body.rows.entries()){
  if(!r||typeof r!=='object'||Array.isArray(r)){errors[idx]='Enter a schedule row.';continue}
  if(r.exclude)continue;
  let s;
  try{
   const names=people.filter(p=>key(p.name)===key(r.employee)),handle=key(r.discord).replace(/^@/,'');
   const person=names.length===1?names[0]:names.find(p=>handle&&key(p.discord)===handle);
   if(!person)throw Error('Select a registered employee by name.');
   if(handle&&key(person.discord)!==handle)throw Error('Discord username does not match this employee.');
   const model=models.find(m=>key(m.name)===key(r.model));if(!model)throw Error('Select an active model.');
   s=shiftValues({...r,person:person.id,model:model.id});
   if((seen.get(s.person)||[]).some(x=>x.start<s.end&&x.end>s.start))throw Error('Duplicate or overlapping row in the file.');
  }catch(e){errors[idx]=e.message;continue}
  const existing=await one(db,'SELECT id FROM shifts WHERE person=? AND cancelled=0 AND start<? AND end>? LIMIT 1',s.person,s.end,s.start);
  if(existing){errors[idx]='This employee already has a shift at this time.';continue}
  if(!seen.has(s.person))seen.set(s.person,[]);seen.get(s.person).push(s);accepted.push(s);
 }
 if(!confirm)return {errors,total:accepted.length};
 if(Object.keys(errors).length||!accepted.length)fail(422,'Correct or exclude invalid rows, then review the import again.');
 // References and overlap guards run within the same transaction as the insert.
 await db.batch([stmt(db,'INSERT INTO imports(id,total,actor,at) VALUES(?,?,?,?)',id,accepted.length,actor,now),...accepted.flatMap(s=>createSql(db,s))]);
 return {total:accepted.length};
}
