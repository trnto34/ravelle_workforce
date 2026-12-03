import test from 'node:test';import assert from 'node:assert/strict';
import {interval,localTime,minute} from '../src/time.js';import {makeExport,parseFile} from '../ui/sheets.js';
import {fixture,owner,staff} from './support.mjs';
test('private roles, managed employee linking and independent sample employee view',async()=>{const f=fixture();await assert.rejects(f.req('state','GET',null,{}),e=>e.status===401);const {person}=await f.prepare();const s=await f.req('state','GET',null,staff);assert.equal(s.me.person,person);assert.ok(s.rows.every(r=>r.person===person));assert.ok(!s.people);await assert.rejects(f.req('people','POST',{name:'X'},staff),e=>e.status===403);const sample=await f.req('state','GET',null,{...owner,'x-ravelle-view':'employee'});assert.equal(sample.me.name,'Lena Hart');await assert.rejects(f.req('state','GET',null,{'oai-authenticated-user-id':'stranger','oai-authenticated-user-email':'unknown@example.test'}),e=>e.status===403);});
test('grace, lateness, no-show recovery, duplicate punches, no-show event and early departure',async()=>{const f=fixture();const {shift}=await f.prepare();const record=async()=>(await f.req('records?from=2026-12-01&to=2026-12-01','GET',null,staff)).rows.find(r=>r.id===shift);
 for(const [n,label] of [[5,'SCHEDULED'],[5.1,'LATE'],[30,'NO SHOW']]){f.set(f.base+n*minute);assert.equal((await record()).status,label)}
 f.set(f.base+40*minute);await f.req('clock/in','POST',{},staff);assert.equal((await record()).late,40);await assert.rejects(f.req('clock/in','POST',{},staff),e=>e.status===409);f.set(f.base+100*minute);await f.req('clock/out','POST',{},staff);assert.equal((await record()).actual,60*minute);assert.equal((await record()).status,'EARLY DEPARTURE');await assert.rejects(f.req('clock/out','POST',{},staff),e=>e.status===409);const log=await f.req('shifts/'+shift+'/history','GET',null,staff);assert.deepEqual(log.events.map(e=>e.kind),['NO SHOW','Clock-in','Clock-out']);});
test('admin correction stamps actor and time, filters and update after refresh',async()=>{const f=fixture();const {shift,person}=await f.prepare();await f.req('clock/in','POST',{},staff);f.set(f.base+300*minute);await f.req('clock/out','POST',{},staff);let r=(await f.req('records?from=2026-12-01&to=2026-12-01&person='+person)).rows[0];
 await f.req('shifts/'+shift+'/correct','PUT',{revision:r.revision,reason:'Verified with supervisor',clock_in:f.base-2*minute,clock_out:f.base+240*minute});r=(await f.req('records?from=2026-12-01&to=2026-12-01&status=COMPLETED&person='+person)).rows[0];assert.equal(r.actual,242*minute);const hist=(await f.req('shifts/'+shift+'/history')).events;assert.equal(hist.at(-1).actor,'owner@example.test');assert.equal(hist.at(-1).at,f.base+300*minute);assert.equal((await f.req('state')).rows.find(v=>v.id===shift).arrival,'ON TIME');});
test('calendar creation, reassignment, copy, deletion, conflict and archived history',async()=>{const f=fixture();const {shift,person,model}=await f.prepare();const other=(await f.req('models','POST',{name:'Another model'})).id;const values={person,model:other,date:'2026-12-02',start:'22:00',end:'06:00'};await f.req('shifts/'+shift,'PUT',{...values,revision:1});const copied=await f.req('shifts','POST',{...values,date:'2026-12-03'});await assert.rejects(f.req('shifts','POST',values));await f.req('shifts/'+copied.id,'DELETE',{revision:1});await f.req('models/'+other,'PUT',{name:'Archived',active:false,revision:1});const got=await f.req('records?from=2026-12-02&to=2026-12-03&model='+other);assert.equal(got.rows.length,1);assert.equal(got.rows[0].scheduled,8*3600000);});
test('validated atomic spreadsheet import and idempotent confirmation',async()=>{const f=fixture();await f.prepare();const model=(await f.req()).models[0].name;const row={date:'2026-12-12',employee:'Test employee',discord:'@staff',model,start:'09:00',end:'17:00'};const b={id:crypto.randomUUID(),rows:[row,{...row},{...row,employee:'Missing'}]};assert.deepEqual(Object.keys((await f.req('import/review','POST',b)).errors),['1','2']);await assert.rejects(f.req('import/confirm','POST',b));b.rows[1].date='2026-12-13';b.rows[2].exclude=true;assert.equal((await f.req('import/confirm','POST',b)).total,2);assert.equal((await f.req('import/confirm','POST',b)).total,2);assert.equal((await f.req('import/review','POST',{id:crypto.randomUUID(),rows:[row]})).total,0);});
test('configurable rules, dates and overnight daylight saving',async()=>{const f=fixture();await f.req();await f.req('settings','PUT',{grace:7,absent:31});assert.equal((await f.req()).cfg.absent,31);await assert.rejects(f.req('settings','PUT',{grace:20,absent:5}));const [a,b]=interval('2026-03-28','22:00','06:00');assert.equal(b-a,7*3600000);assert.throws(()=>localTime('2026-03-29','02:30'));assert.throws(()=>localTime('2026-10-25','02:30'));});
test('CSV and Excel both round-trip through the production spreadsheet functions',async()=>{const grid=[['Date','Employee','Discord Username','Model','Start Time','End Time'],['2026-12-12','Ava, Jules','ava','Model A','09:00','17:00']];for(const fmt of ['csv','xlsx']){const blob=await makeExport(grid,fmt);const file=new File([blob],'test.'+fmt);const [row]=await parseFile(file);assert.equal(row.employee,'Ava, Jules');assert.equal(row.end,'17:00');}await assert.rejects(parseFile(new File(['abc'],'bad.xlsx')));});
test('registered Discord service scope is limited to the selected employee',async()=>{const f=fixture();const {person}=await f.prepare();const h={authorization:'Bearer unit-service-key','x-ravelle-discord-id':'123456789012345678'};assert.equal((await f.req('state','GET',null,h)).me.person,person);await assert.rejects(f.req('models','POST',{name:'No'},h),e=>e.status===403);});


test('employee proposes times, admin approves once, hours and decision persist',async()=>{
 const f=fixture(),{shift}=await f.prepare();f.set(f.base+120*minute);
 const form={shift,revision:1,clock_in:f.base,clock_out:f.base+60*minute,reason:'Forgot to clock in'};
 const submitted=await f.req('requests','POST',form,staff);
 assert.equal((await f.req('state')).pending,1);
 assert.equal((await f.req('shifts/'+shift,'GET',null,staff)).clock_in,null);
 await assert.rejects(f.req('requests','POST',form,staff),e=>e.status===409);
 await assert.rejects(f.req('requests/'+submitted.id,'PUT',{status:'approved'},staff),e=>e.status===403);
 await f.req('requests/'+submitted.id,'PUT',{status:'approved',note:'Confirmed with lead'});
 assert.equal((await f.req('shifts/'+shift,'GET',null,staff)).actual,60*minute);
 const list=await f.req('requests?status=approved','GET',null,staff);
 assert.equal(list.requests[0].note,'Confirmed with lead');
 assert.equal((await f.req('state')).pending,0);
 await assert.rejects(f.req('requests/'+submitted.id,'PUT',{status:'approved'}),e=>e.status===409);
});
test('requests stay private and stale requests cannot overwrite an intervening change',async()=>{
 const f=fixture(),{shift}=await f.prepare();f.set(f.base+60*minute);
 const sample={...owner,'x-ravelle-view':'employee'};
 await assert.rejects(f.req('requests','POST',{shift,revision:1,clock_in:f.base,clock_out:null,reason:'Other employee'},sample),e=>e.status===404);
 const {id}=await f.req('requests','POST',{shift,revision:1,clock_in:f.base-1000,clock_out:f.base+minute,reason:'Missed clock times'},staff);
 assert.deepEqual((await f.req('requests','GET',null,sample)).requests,[]);
 await f.req('clock/in','POST',{shift_id:shift},staff);
 await assert.rejects(f.req('requests/'+id,'PUT',{status:'approved'}),e=>e.status===409);
 await f.req('requests/'+id,'PUT',{status:'declined',note:'Please check the new clock time.'});
 assert.equal((await f.req('shifts/'+shift,'GET',null,staff)).clock_out,null);
 assert.equal((await f.req('requests','GET',null,staff)).requests[0].status,'declined');
 await assert.rejects(f.req('clock/out','POST',{shift_id:'old-tab-shift'},staff),e=>e.status===409);
 assert.equal((await f.req('shifts/'+shift,'GET',null,staff)).active,true);
});

test('production defaults to empty business tables, retains settings and disables sample identities', async()=>{
 const f=fixture({bindings:{RAVELLE_DEMO_MODE:undefined,EVIDENCE:{head:async()=>null}}});
 try{
 const s=await f.req();assert.equal(s.people.length,0);assert.equal(s.models.length,0);assert.equal(s.rows.length,0);assert.equal(s.me.role,'admin');assert.equal(s.me.demoAccess,false);
 await f.req('settings','PUT',{grace:8,absent:40});assert.equal((await f.req()).cfg.grace,8);
 await assert.rejects(f.req('state','GET',null,{...owner,'x-ravelle-view':'employee'}),e=>e.status===403);
 await assert.rejects(f.req('sample-shift','POST',{}),e=>e.status===403);
 assert.equal((await f.req('health')).status,'ok');
 const person=(await f.req('people','POST',{name:'Employee',email:'staff@example.test'})).id;
 const model=(await f.req('models','POST',{name:'Production Model'})).id;
 await f.req('shifts','POST',{person,model,date:'2026-12-01',start:'12:00',end:'14:00'});
 assert.equal((await f.req('state','GET',null,staff)).me.person,person);
 await assert.rejects(f.req('health','GET',null,staff),e=>e.status===403);
 await f.req('people/'+person,'PUT',{revision:1,name:'Renamed employee',email:'staff@example.test',active:false});
 await assert.rejects(f.req('state','GET',null,staff),e=>e.status===403);
 }finally{f.raw.close()}
});
test('unchunked and streamed form requests use the same byte limit',async()=>{
 const {readJSON}=await import('../src/body.js');
 const raw='{"name":"Employee"}';
 const request=(headers={})=>new Request('https://example.test/form',{method:'POST',body:raw,headers});
 await assert.rejects(readJSON(request(),5),e=>e.status===413);
 await assert.rejects(readJSON(request({'content-length':'10000'}),5),e=>e.status===413);
 assert.deepEqual(await readJSON(request()),{name:'Employee'});
});


test('readiness requires the latest schema and reports a failed evidence check', async (t) => {
 const missing = fixture({ bindings: { RAVELLE_DEMO_MODE: undefined, EVIDENCE: { head: async () => null } } });
 const unavailable = fixture({ bindings: { RAVELLE_DEMO_MODE: undefined, EVIDENCE: { head: async () => { throw Error('storage disconnected'); } } } });
 t.after(() => { missing.raw.close(); unavailable.raw.close(); });
 missing.raw.exec('DROP TABLE revenue_write_windows');
 await assert.rejects(missing.req('health'), (e) => e.status === 503 && /migrations/i.test(e.message));
 await assert.rejects(unavailable.req('health'), (e) => e.status === 503 && /screenshot storage/i.test(e.message));
});

test('schedule import reports malformed rows and refuses partial confirmation', async (t) => {
 const f = fixture();
 t.after(() => f.raw.close());
 const { model } = await f.prepare();
 const modelName = f.raw.prepare('SELECT name FROM models WHERE id=?').get(model).name;
 const id = crypto.randomUUID();
 const date = '2026-12-20';
 const row = { date, employee: 'Test employee', model: modelName, start: '09:00', end: '10:00' };
 const submission = { id, rows: [row, null] };
 const result = await f.req('import/review', 'POST', submission);
 assert.equal(result.total, 1);
 assert.deepEqual(result.errors, { 1: 'Enter a schedule row.' });
 await assert.rejects(f.req('import/confirm', 'POST', submission), (e) => e.status === 422);
 assert.equal((await f.req(`records?from=${date}&to=${date}`)).rows.length, 0);
 f.raw.exec('ALTER TABLE shifts RENAME TO unavailable_shifts');
 await assert.rejects(f.req('import/review', 'POST', { id, rows: [row] }), /no such table: shifts/);
});

test('overview metrics follow an employee across Sarajevo grace, absence, attendance and completion', async (t) => {
 const f = fixture({bindings:{RAVELLE_DEMO_MODE:undefined}});
 t.after(() => f.raw.close());
 const empty = {working:0,scheduled:0,late:0,absent:0,completed:0,upcoming:0};
 assert.deepEqual((await f.req()).metrics, empty);
 const person = (await f.req('people','POST',{name:'Test Analyst',email:'staff@example.test'})).id;
 const model = (await f.req('models','POST',{name:'Test Portfolio'})).id;
 await f.req('shifts','POST',{person,model,date:'2026-12-01',start:'12:00',end:'13:00'});
 f.set(f.base - minute);
 assert.deepEqual((await f.req()).metrics, {...empty,scheduled:1,upcoming:1});
 f.set(f.base + 5 * minute);
 assert.deepEqual((await f.req()).metrics, {...empty,scheduled:1});
 f.set(f.base + 6 * minute);
 assert.deepEqual((await f.req()).metrics, {...empty,scheduled:1,late:1});
 f.set(f.base + 30 * minute);
 assert.deepEqual((await f.req()).metrics, {...empty,scheduled:1,absent:1});
 await f.req('clock/in','POST',{},staff);
 assert.deepEqual((await f.req()).metrics, {...empty,scheduled:1,late:1,working:1});
 f.set(f.base + 60 * minute);
 await f.req('clock/out','POST',{},staff);
 const final = await f.req();
 assert.deepEqual(final.metrics, {...empty,scheduled:1,late:1,completed:1});
 assert.equal(final.trend.at(-1).actual, 30 * minute);
 assert.equal(final.rows[0].model_name,'Test Portfolio');
 assert.deepEqual(f.raw.prepare('PRAGMA foreign_key_check').all(), []);
});

test('directory validation, unique account links and renamed employee history', async (t) => {
 const f = fixture();
 t.after(() => f.raw.close());
 const { person, model, shift } = await f.prepare();
 await assert.rejects(f.req('people','POST',{name:'  '}), e => e.status === 422);
 await assert.rejects(f.req('people','POST',{name:'Invalid email',email:'missing-domain'}), e => e.status === 422);
 await assert.rejects(f.req('people','POST',{name:'Duplicate',email:'STAFF@example.test'}), /unique/i);
 await assert.rejects(f.req('people','POST',{name:'Duplicate Discord',discord_id:'123456789012345678'}), /unique/i);
 const original = (await f.req()).models.find(m => m.id === model);
 await assert.rejects(f.req('models','POST',{name:original.name}), /unique/i);
 await f.req('people/'+person,'PUT',{revision:1,name:'Renamed Analyst',email:'staff@example.test'});
 assert.equal((await f.req('state','GET',null,staff)).me.person,person);
 await f.req('models/'+model,'PUT',{revision:original.revision,name:'Renamed Model'});
 const detail = await f.req('shifts/'+shift,'GET',null,staff);
 assert.equal(detail.employee,'Renamed Analyst');
 assert.equal(detail.model_name,'Renamed Model');
 await f.req('people/'+person,'PUT',{revision:2,name:'Renamed Analyst',email:'staff@example.test',active:false});
 await assert.rejects(f.req('state','GET',null,staff), e => e.status === 403);
 assert.equal((await f.req('shifts/'+shift)).person, person);
});

test('early and on-time arrival boundaries, invalid intervals and the autumn clock change', async (t) => {
 for (const offset of [-30,0,5]) {
   const f = fixture();
   t.after(() => f.raw.close());
   const { shift } = await f.prepare();
   f.set(f.base - 31 * minute);
   await assert.rejects(f.req('clock/in','POST',{},staff),e => e.status === 409);
   await assert.rejects(f.req('clock/out','POST',{},staff),e => e.status === 409);
   f.set(f.base + offset * minute);
   await f.req('clock/in','POST',{shift_id:shift},staff);
   const row = await f.req('shifts/'+shift,'GET',null,staff);
   assert.equal(row.arrival,'ON TIME');
   assert.equal(row.clock_in,f.base + offset * minute);
 }
 assert.throws(() => interval('2026-12-01','12:00','12:00'));
 assert.throws(() => interval('2026-02-30','12:00','13:00'));
 const [start,end] = interval('2026-10-24','22:00','06:00');
 assert.equal(end-start, 9 * 60 * minute * 60);
});
