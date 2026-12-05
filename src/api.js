import {readJSON} from './body.js';
import {revenueRoute} from './revenue.js';
import {requests,submitRequest,decideRequest,correctionStatements} from './corrections.js';
import {seed,sampleEmployee} from './sample.js';
import {addDay,localDate,minute,measure,day} from './time.js';
import {joined,all,one,stmt,guard,event,noShowStmt,config,rows,bounds,shiftValues,checks,createSql,employeeClock,required,clean,totals,fail} from './db.js';
import {importSchedule} from './imports.js';

async function identity(req,env){
 const h=req.headers,db=env.DB,email=(h.get('oai-authenticated-user-email')||'').trim().toLowerCase(),sub=h.get('oai-authenticated-user-id');
 const service=env.RAVELLE_SERVICE_KEY&&h.get('authorization')==='Bearer '+env.RAVELLE_SERVICE_KEY;
 const owner=env.accountRole ? env.accountRole==='owner' : !!(sub&&email&&email===String(env.RAVELLE_OWNER_EMAIL||'').toLowerCase());
 if(sub&&env.accountRole==='admin')return {role:'admin',person:null,name:'Administrator',actor:email,owner:false};
 if(!service&&!sub)fail(401,'Sign in with your invited account.');
 if(owner||service){
  const who=service?'Ravelle integration':email;
  const discordId=service?h.get('x-ravelle-discord-id'):null;
  if(discordId){const p=await one(db,'SELECT id,name FROM people WHERE discord_id=? AND active=1',discordId);if(!p)fail(403,'Unknown or inactive Discord employee.');return {role:'employee',person:p.id,name:p.name,actor:who,owner:false}}
  if(h.get('x-ravelle-view')==='employee' && env.RAVELLE_DEMO_MODE!=='true')fail(403,'Sample employee access is disabled in production.');
  if(h.get('x-ravelle-view')==='employee')return {role:'employee',person:sampleEmployee,name:'Lena Hart',actor:who+' · sample employee',owner:true};
  return {role:'admin',person:null,name:owner?'Administrator':'Integration',actor:who,owner:true,manageAccounts:env.accountRole==='owner',demoAccess:env.RAVELLE_DEMO_MODE==='true'};
 }
 let p=await one(db,'SELECT * FROM people WHERE subject=?',sub);
 if(!p&&email&&!env.accountRole){
  await stmt(db,'UPDATE people SET subject=? WHERE email=? AND subject IS NULL AND active=1',sub,email).run();
  p=await one(db,'SELECT * FROM people WHERE subject=?',sub);
 }
 if(!p||!p.active)fail(403,'This account has no active employee profile. Ask your administrator to check your invitation and email.');
 return {role:'employee',person:p.id,name:p.name,actor:p.name,owner:false};
}
export async function handleApi(req,env,now=Date.now()){
 const url=new URL(req.url),path=url.pathname.slice('/api/'.length).split('/'),[area,id,tail]=path,method=req.method,db=env.DB;
 if(!db)fail(503,'The managed database is unavailable.');
 if(!['GET','POST','PUT','DELETE'].includes(method))fail(405,'Unsupported request.');
 if(method!=='GET'&&(req.headers.get('x-ravelle-request')!=='1'||(req.headers.get('origin')&&req.headers.get('origin')!==url.origin)))fail(403,'Invalid request origin.');
 if(!req.headers.get('oai-authenticated-user-id')&&!(env.RAVELLE_SERVICE_KEY&&req.headers.get('authorization')==='Bearer '+env.RAVELLE_SERVICE_KEY))fail(401,'Sign in with your invited account.');
 if(env.RAVELLE_DEMO_MODE==='true')await seed(db,now);
 const me=await identity(req,env),admin=me.role==='admin',today=localDate(now);
 if(area==='health'&&method==='GET'){
  if(!admin)fail(403,'Administrator access required.');
  const tables=['bootstrap','config','events','write_guard','imports','models','people','shifts',
   'correction_requests','revenue_audit','revenue_submissions','revenue_write_windows'];
  const schema=db.tableCount ? {installed:await db.tableCount(tables)} : await one(db,`SELECT count(*) AS installed FROM sqlite_master
   WHERE type='table' AND name IN (${tables.map(()=>'?').join(',')})`,...tables);
  if(schema?.installed!==tables.length)fail(503,'The managed database migrations are incomplete.');
  if(!env.EVIDENCE)fail(503,'Screenshot storage is unavailable.');
  try{await env.EVIDENCE.head('health/readiness')}
  catch{fail(503,'Screenshot storage is unavailable.')}
  return {status:'ok'};
 }
 let cfg=await config(db);if(!cfg){await stmt(db,'INSERT OR IGNORE INTO config(id,grace,absent) VALUES(1,5,30)').run();cfg=await config(db)}
 const needAdmin=()=>{if(!admin)fail(403,'Administrator access required.')};
 const body=(optional=false)=>readJSON(req,260000,optional);
 const secureShift=async()=>{const r=await one(db,'SELECT * FROM shifts WHERE id=? AND cancelled=0',id);if(!r||(!admin&&r.person!==me.person))fail(404,'Shift not found.');return r};
 if(area==='revenue'||area==='revenue-report')return revenueRoute(req,env,me,now,path);
 if(area==='state'&&method==='GET'){
  await noShowStmt(db,now,cfg.absent,me.person).run();
  const pending=(await one(db,"SELECT count(*) AS n FROM correction_requests WHERE status='pending'"+(admin?'':' AND person=?'),...(admin?[]:[me.person]))).n;
  if(!admin){
   const active=await one(db,'SELECT * FROM shifts WHERE person=? AND clock_in IS NOT NULL AND clock_out IS NULL',me.person);
   const list=await rows(db,{person:me.person,from:now-31*day,to:now+91*day,overlap:true},now,cfg);
   const next=list.find(r=>r.clock_in==null&&r.end>now)||null;
   return {me,now,today,cfg,pending,active:list.find(r=>r.id===active?.id)||null,next,rows:list,history:list.filter(r=>r.start<=now).reverse().slice(0,25)};
  }
  const [people,models]=await Promise.all([all(db,'SELECT id,name,email,discord,discord_id,active,sample,revision FROM people ORDER BY active DESC,name'),all(db,'SELECT * FROM models ORDER BY active DESC,name')]);
  const range=bounds(today,today),rs=await rows(db,{...range,overlap:true},now,cfg);
  const week=await rows(db,bounds(addDay(today,-6),today),now,cfg);
  const upcoming=(await all(db,'SELECT s.id,s.start,s.end,p.name AS employee,m.name AS model_name,s.sample FROM shifts s JOIN people p ON p.id=s.person JOIN models m ON m.id=s.model WHERE s.start>? AND s.cancelled=0 ORDER BY s.start LIMIT 6',now));
  const metrics={working:new Set(rs.filter(r=>r.active).map(r=>r.person)).size,scheduled:new Set(rs.filter(r=>r.start>=range.from&&r.start<range.to).map(r=>r.person)).size,late:new Set(rs.filter(r=>r.late||r.status==='LATE').map(r=>r.person)).size,absent:rs.filter(r=>r.status==='NO SHOW').length,completed:rs.filter(r=>r.clock_out>=range.from&&r.clock_out<range.to).length,upcoming:(await one(db,'SELECT count(*) AS n FROM shifts WHERE start>? AND start<? AND cancelled=0',now,range.to)).n};
  const trend=Array.from({length:7},(_,i)=>{const date=addDay(today,i-6),group=week.filter(r=>localDate(r.start)===date);return {date,...totals(group)}});
  return {me,now,today,cfg,pending,people,models,rows:rs,upcoming,metrics,trend};
 }
 if(area==='records'&&method==='GET'){
  const q=url.searchParams;await noShowStmt(db,now,cfg.absent,me.person).run();
  const list=await rows(db,{...bounds(q.get('from')||today,q.get('to')||today),person:admin?q.get('person'):me.person,model:q.get('model')},now,cfg);
  const result=q.get('status')?list.filter(r=>r.status===q.get('status')||r.arrival===q.get('status')):list;
  return {rows:result,totals:totals(result)};
 }
 if(area==='requests'){
  if(method==='GET'&&!id)return {requests:await requests(db,me,url.searchParams.get('status'),url.searchParams.get('shift'))};
  if(method==='POST'&&!id){const f=await body();return submitRequest(db,me,required(f.shift,'shift'),f,now)}
  if(method==='PUT'&&id)return decideRequest(db,me,id,await body(),now,cfg.absent);
  fail(405,'Unsupported request.');
 }
 if(area==='sample-shift'&&method==='POST'){
  if(env.RAVELLE_DEMO_MODE!=='true'||!me.owner||me.person!==sampleEmployee)fail(403,'Sample employee access required.');
  const end=now+30*minute,key=crypto.randomUUID();
  const imminent=await one(db,'SELECT start FROM shifts WHERE person=? AND cancelled=0 AND start>? AND start<? ORDER BY start LIMIT 1',sampleEmployee,now,end);
  const s={person:sampleEmployee,model:'sample-m0',start:now,end:imminent?.start??end};
  await db.batch([...createSql(db,s,key),stmt(db,'UPDATE shifts SET sample=1 WHERE id=?',key)]);return {id:key}
 }
 if(area==='clock'&&method==='POST'){
  if(admin)fail(403,'Open an employee workspace to clock in.');
  if(!['in','out'].includes(id))fail(404,'Action not found.');
  const {shift_id:expected=null}=await body(true);
  return employeeClock(db,me.person,id,now,cfg,me.actor,expected);
 }
 if(area==='shifts'&&id&&!tail&&method==='GET'){
  const r=await one(db,joined+' WHERE s.id=? AND s.cancelled=0'+(admin?'':' AND s.person=?'),id,...(admin?[]:[me.person]));
  if(!r)fail(404,'Shift not found.');return measure(r,cfg,now);
 }
 if(area==='shifts'&&id&&tail==='history'&&method==='GET'){await secureShift();await noShowStmt(db,now,cfg.absent,me.person).run();return {pending:!!await one(db,"SELECT id FROM correction_requests WHERE shift=? AND person=? AND status='pending'",id,me.person),events:await all(db,'SELECT kind,at,actor,detail FROM events WHERE shift=? ORDER BY at,rowid',id)}}
 needAdmin();
 if(area==='people'&&['POST','PUT'].includes(method)){
  const b=await body(),name=required(b.name,'full name',80),email=clean(b.email,254).toLowerCase()||null,discord=clean(b.discord,32).replace(/^@/,'').toLowerCase(),did=clean(b.discord_id,20)||null;
  if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail(422,'Enter a valid sign-in email.');
  if(discord&&!/^[a-z0-9_.]{2,32}$/.test(discord))fail(422,'Check the Discord username.');
  if(did&&!/^\d{15,20}$/.test(did))fail(422,'Discord user IDs contain 15–20 digits.');
  const active=b.active===false?0:1;
  if(method==='POST'){const key=crypto.randomUUID();await stmt(db,'INSERT INTO people(id,name,email,discord,discord_id,active) VALUES(?,?,?,?,?,?)',key,name,email,discord,did,active).run();return {id:key}}
  const old=await one(db,'SELECT * FROM people WHERE id=?',id);if(!old)fail(404,'Employee not found.');
  if(env.accountRole&&old.subject&&old.email!==email)fail(409,'A linked account must retain its verified email address.');
  if(env.RAVELLE_DEMO_MODE==='true'&&id===sampleEmployee&&!active)fail(422,'The sample login stays available for testing.');
  const statements=[guard(db,'EXISTS(SELECT 1 FROM people WHERE id=? AND revision=?)',id,b.revision??-1)];
  if(!active)statements.push(guard(db,'NOT EXISTS(SELECT 1 FROM shifts WHERE person=? AND clock_in IS NOT NULL AND clock_out IS NULL)',id));
  statements.push(stmt(db,'UPDATE people SET name=?,email=?,discord=?,discord_id=?,active=?,subject=CASE WHEN email IS ? THEN subject ELSE NULL END,revision=revision+1 WHERE id=?',name,email,discord,did,active,email,id));
  await db.batch(statements);return {ok:true};
 }
 if(area==='models'&&['POST','PUT'].includes(method)){
  const b=await body(),name=required(b.name,'model name',80),active=b.active===false?0:1;
  if(method==='POST'){const key=crypto.randomUUID();await stmt(db,'INSERT INTO models(id,name,active) VALUES(?,?,?)',key,name,active).run();return {id:key}}
  await db.batch([guard(db,'EXISTS(SELECT 1 FROM models WHERE id=? AND revision=?)',id,b.revision??-1),stmt(db,'UPDATE models SET name=?,active=?,revision=revision+1 WHERE id=?',name,active,id)]);return {ok:true};
 }
 if(area==='shifts'&&method==='POST'&&!id){const b=await body(),s=shiftValues(b),key=crypto.randomUUID();await db.batch(createSql(db,s,key));return {id:key}}
 if(area==='shifts'&&id&&['PUT','DELETE'].includes(method)){
  const r=await secureShift(),b=await body(),rev=Number(b.revision);
  const lock=guard(db,'EXISTS(SELECT 1 FROM shifts WHERE id=? AND revision=? AND cancelled=0)',id,rev);
  if(tail==='correct'&&method==='PUT'){
   const reason=required(b.reason,'correction reason',500),inc=b.clock_in,out=b.clock_out;
   await db.batch(correctionStatements(db,r,rev,inc,out,reason,me.actor,now,cfg.absent));return {ok:true};
  }
  if(await one(db,'SELECT id FROM revenue_submissions WHERE shift=?',id))fail(409,'This shift has a revenue submission and cannot be rescheduled or deleted.');
  if(r.clock_in!=null)fail(409,'Attendance exists for this shift. Use Correct attendance to update its clock times.');
  if(method==='DELETE'){await db.batch([lock,stmt(db,'UPDATE shifts SET cancelled=1,revision=revision+1 WHERE id=?',id),event(db,id,'Shift deleted',now,me.actor,'Removed from schedule.')]);return {ok:true}}
  const s=shiftValues(b);await db.batch([lock,...checks(db,s,id),stmt(db,'UPDATE shifts SET person=?,model=?,start=?,end=?,revision=revision+1 WHERE id=?',s.person,s.model,s.start,s.end,id),event(db,id,'Shift edited',now,me.actor,'Schedule updated.')]);return {ok:true};
 }
 if(area==='settings'&&method==='PUT'){const b=await body();if(!Number.isInteger(b.grace)||!Number.isInteger(b.absent)||b.grace<0||b.grace>120||b.absent<=b.grace||b.absent>720)fail(422,'Use a grace period of 0–120 minutes and a later no-show threshold up to 720 minutes.');await stmt(db,'UPDATE config SET grace=?,absent=? WHERE id=1',b.grace,b.absent).run();return {ok:true}}
 if(area==='import'&&method==='POST'&&['review','confirm'].includes(id))return importSchedule(db,await body(),me.actor,now,id==='confirm');
 fail(404,'Page not found.');
}
