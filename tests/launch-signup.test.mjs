import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,testEnv} from './signup-fixture.mjs';
import {validEmail,createRedisStore,CONSENT_TEXT,readBody,syncLaunchContact} from '../src/lib/launch-signup.mjs';
import retired from '../api/apply.js';
const good={email:'owner@example.com',consent:true,token:'good-token'};
test('valid signup persists explicit consent and notifies Geoffrey with an authorized sender',async()=>{const f=fixture();const r=await f.call({...good,name:'Geoff',restaurant:'Local Kitchen'});assert.equal(r.statusCode,200);assert.equal(f.mail.length,1);const record=[...f.records.values()][0];assert.equal(record.status,'accepted');assert.equal(record.consent,true);assert.equal(record.consentText,CONSENT_TEXT);assert.match(record.submittedAt,/Z$/);assert.deepEqual(f.mail[0].payload.to,['Geoffrey@86chaos.com']);assert.equal(f.mail[0].payload.from,testEnv.BETA_FROM_EMAIL);assert.equal(f.mail[0].payload.reply_to,good.email);assert.equal(f.mail[0].payload.subject,'86 Chaos — New Launch Interest Signup');});
for(const email of ['invalid','a@b.com@@','a@@b.com','a@b','a@-b.com','a@b..com','a\r\n@b.com','a'.repeat(65)+'@example.com','a'.repeat(250)+'@example.com','.a@example.com','a..b@example.com','a@example.com<script>'])test('rejects invalid email '+JSON.stringify(email).slice(0,50),async()=>{const f=fixture();assert.equal((await f.call({...good,email})).statusCode,400);assert.equal(f.mail.length,0);});
for(const consent of [false,undefined,'true',1])test('requires explicit boolean consent '+consent,async()=>{const f=fixture();assert.equal((await f.call({...good,consent})).statusCode,400);assert.equal(f.records.size,0);});
test('optional fields may be absent',async()=>assert.equal((await fixture().call(good)).statusCode,200));
test('valid email syntax and accepted plus address',()=>assert(validEmail('owner+updates@restaurant.example')));
test('HTML fields are escaped and visitor email is never the sender',async()=>{const f=fixture();await f.call({...good,name:'<img src=x onerror=alert(1)>',restaurant:'<b> & " Kitchen'});assert(!f.mail[0].payload.html.includes('<img'));assert(f.mail[0].payload.html.includes('&lt;img'));assert(!f.mail[0].payload.from.includes(good.email));});
for(const fields of [{name:'a'.repeat(81)},{restaurant:'a'.repeat(161)},{name:42},{name:'a\nb'},{website:'bot'},{token:''},{token:'a'.repeat(2049)}])test('bounded fields and honeypot '+Object.keys(fields)[0]+JSON.stringify(fields).length,async()=>{const f=fixture();assert.equal((await f.call({...good,...fields})).statusCode,400);assert.equal(f.mail.length,0);});
test('duplicate email is normalized and does not send again',async()=>{const f=fixture();await f.call({...good,email:' OWNER@example.com '});await f.call(good);assert.equal(f.mail.length,1);assert.equal(f.records.size,1);});
for(const bot of [{success:false},{success:true,action:'wrong',hostname:'www.86chaos.com'},{success:true,action:'launch_signup',hostname:'attacker.example'}])test('verifies bot success/action/hostname '+JSON.stringify(bot),async()=>{const f=fixture();f.setBot(bot);assert.equal((await f.call(good)).statusCode,403);assert.equal(f.records.size,0);assert.equal(f.mail.length,0);});
test('server rate limits repeated IP attempts before bot/provider calls',async()=>{const f=fixture();for(let i=0;i<5;i++)await f.call({...good,email:`owner${i}@example.com`});const r=await f.call(good);assert.equal(r.statusCode,429);assert.equal(r.headers['Retry-After'],'600');assert.equal(f.mail.length,5);assert(![...f.rates.keys()].join().includes('127.0.0.1'));});
test('email rate limit spans client IPs',async()=>{const f=fixture();for(let i=0;i<5;i++)await f.call(good,{socket:{remoteAddress:`127.0.0.${i+1}`}});const r=await f.call(good,{socket:{remoteAddress:'127.0.0.8'}});assert.equal(r.statusCode,429);assert.equal(r.headers['Retry-After'],'3600');});
test('provider error never reports success and retains pending request for retry',async()=>{const f=fixture();f.setProvider(422,{message:'private provider info'});const r=await f.call();assert.equal(r.statusCode,502);assert(!JSON.stringify(r.body).includes('private provider'));assert.equal([...f.records.values()][0].status,'pending');});
test('provider acceptance must include an id',async()=>{const f=fixture();f.setProvider(200,{});assert.equal((await f.call()).statusCode,502);});
test('uncertain provider timeout retries with identical key and payload',async()=>{const f=fixture();f.timeout(true);assert.equal((await f.call()).statusCode,503);f.timeout(false);assert.equal((await f.call({...good,name:'Different retry name'})).statusCode,200);assert.deepEqual(f.mail[0],f.mail[1]);});
test('post-send store failure cannot pretend the signup was recorded',async()=>{const f=fixture();f.failSave(true);assert.equal((await f.call()).statusCode,503);f.failSave(false);assert.equal((await f.call()).statusCode,200);assert.deepEqual(f.mail[0],f.mail[1]);});
test('storage outage fails closed before email',async()=>{const f=fixture();f.failGet(true);assert.equal((await f.call()).statusCode,503);assert.equal(f.mail.length,0);});
test('concurrent requests send at most once',async()=>{const f=fixture();const results=await Promise.all([f.call(),f.call()]);assert.equal(f.mail.length,1);assert(results.some(x=>x.statusCode===200));assert(results.every(x=>[200,409].includes(x.statusCode)));});
test('uncertain older attempt cannot escape provider idempotency window',async()=>{let time=Date.now();const f=fixture({now:()=>time});f.timeout(true);await f.call();time+=24*3600*1000;f.timeout(false);assert.equal((await f.call()).statusCode,503);assert.equal(f.mail.length,1);});
for(const env of [{LAUNCH_FORM_ENABLED:'false'},{RESEND_API_KEY:''},{TURNSTILE_SECRET_KEY:''},{UPSTASH_REDIS_REST_TOKEN:''},{LAUNCH_HASH_SECRET:'short'},{PUBLIC_TURNSTILE_SITE_KEY:'1x00000000000000000000AA'},{BETA_FROM_EMAIL:'Visitor <owner@example.com>'}])test('missing/unsafe config fails closed '+Object.keys(env)[0],async()=>{const f=fixture({env:{...testEnv,...env}});assert.equal((await f.call()).statusCode,503);assert.equal((await f.call(undefined,{method:'GET'})).body.available,false);assert.equal(f.mail.length,0);});
test('GET exposes only readiness and public site key',async()=>{const f=fixture();const r=await f.call(undefined,{method:'GET'});assert.deepEqual(Object.keys(r.body).sort(),['available','siteKey']);assert.equal(r.headers['Cache-Control'],'no-store');assert(!JSON.stringify(r.body).includes('mock-private'));});
test('rejects cross-origin, unsupported content-type and method',async()=>{const f=fixture();assert.equal((await f.call(good,{headers:{origin:'https://evil.example','content-type':'application/json'}})).statusCode,403);assert.equal((await f.call(good,{headers:{origin:'https://www.86chaos.com','content-type':'text/plain'}})).statusCode,415);assert.equal((await f.call(good,{method:'DELETE'})).statusCode,405);});
test('limits body bytes and malformed JSON',async()=>{const f=fixture();assert.equal((await f.call('x'.repeat(8193))).statusCode,413);assert.equal((await f.call('{')).statusCode,400);});
test('streamed request length is bounded without Content-Length',async()=>{async function* stream(){yield Buffer.alloc(8193);}const req=stream();req.headers={};await assert.rejects(readBody(req),e=>e.status===413);});
test('Vercel IP must come from trusted edge header',async()=>{const f=fixture({env:{...testEnv,VERCEL:'1'}});assert.equal((await f.call()).statusCode,503);assert.equal((await f.call(good,{headers:{origin:'https://www.86chaos.com','content-type':'application/json','x-vercel-forwarded-for':'203.0.113.4'}})).statusCode,200);});
test('REST adapter sends atomic rate, conditional lock and retention commands',async()=>{const calls=[];const store=createRedisStore(testEnv,async(url,opts)=>{calls.push(JSON.parse(opts.body));return new Response(JSON.stringify({result:'OK'}));});await store.rate('hashed',600);await store.create('record',{status:'pending'});await store.lock('lock','token');await store.unlock('lock','token');assert.equal(calls[0][0],'EVAL');assert(calls[0][1].includes('EXPIRE'));assert.deepEqual(calls[1].slice(-3),['EX',15552000,'NX']);assert.deepEqual(calls[2].slice(-3),['EX',60,'NX']);assert(calls[3][1].includes("redis.call('GET'"));});
test('retired beta route cannot send mail',()=>{const res={setHeader(){},status(n){this.code=n;return this;},json(x){this.body=x;}};retired({},res);assert.equal(res.code,410);assert.equal(res.body.ok,false);});

const segmentId='78261eea-8f8b-4381-83c6-79fa7120f1cf';
const contactId='e169aa45-1ecf-4183-9955-b1499d5701d3';
const audience={segment:segmentId,key:'mock-private-contacts'};
const response=(data,status=200)=>new Response(JSON.stringify(data),{status});
test('new consented contact is created in the launch segment with no unsubscribe override',async()=>{
  const calls=[];const result=await syncLaunchContact({email:'owner@example.com',name:'Owner',consent:true},audience,async(url,opts)=>{
    calls.push({url,opts});return calls.length===1?response({},404):response({id:contactId});
  });assert.deepEqual(result,{state:'synced',contactId,newContact:true});
  assert.equal(calls[1].url,'https://api.resend.com/contacts');
  assert.deepEqual(JSON.parse(calls[1].opts.body),{email:'owner@example.com',first_name:'Owner',segments:[{id:segmentId}]});
});
test('existing global unsubscribe is preserved without mutation',async()=>{
  let calls=0;const result=await syncLaunchContact({...good},audience,async(url,opts)=>{
    calls++;assert.equal(opts.method,'GET');return response({id:contactId,unsubscribed:true});
  });assert.equal(calls,1);assert.equal(result.state,'opted_out');
});
test('existing subscribed contact gets membership only, no profile or opt-out changes',async()=>{
  const calls=[];const result=await syncLaunchContact(good,audience,async(url,opts)=>{
    calls.push({url,opts});return calls.length===1?response({id:contactId,unsubscribed:false}):response({id:segmentId});
  });assert.equal(result.state,'synced');assert.equal(calls[1].opts.method,'POST');assert.equal(calls[1].url,'https://api.resend.com/contacts/'+contactId+'/segments/'+segmentId);assert.equal(calls[1].opts.body,undefined);
});
test('existing segment membership is recognized after a conflicting response',async()=>{
  let calls=0;const result=await syncLaunchContact(good,audience,async()=>{
    calls++;return calls===1?response({id:contactId,unsubscribed:false}):calls===2?response({},409):response({data:[{id:segmentId}]});
  });assert.equal(result.state,'synced');assert.equal(calls,3);
});
test('missing consent and contact API permission errors cannot enroll a contact',async()=>{
  await assert.rejects(syncLaunchContact({...good,consent:false},audience,async()=>{throw new Error('unexpected network call');}),/consent/);
  let calls=0;await assert.rejects(syncLaunchContact(good,audience,async()=>{calls++;return response({},403);}),/lookup/);assert.equal(calls,1);
});
test('audience outage preserves owner receipt; retry completes signup and sends one welcome',async()=>{
  let fail=true,owner=0,welcome=0,create=0;
  const f=fixture({env:{...testEnv,RESEND_LAUNCH_SEGMENT_ID:segmentId,RESEND_CONTACTS_API_KEY:audience.key},fetcher:async(url,opts)=>{
    if(url.includes('siteverify'))return response({success:true,action:'launch_signup',hostname:'www.86chaos.com'});
    if(url.endsWith('/emails')){const payload=JSON.parse(opts.body);if(payload.to[0]==='Geoffrey@86chaos.com')owner++;else welcome++;return response({id:'mail-id'});}
    if(url.includes('/contacts/'))return fail?response({},403):response({},404);
    if(url.endsWith('/contacts')){create++;return response({id:contactId});}
    throw new Error('unexpected request');
  }});
  assert.equal((await f.call(good)).statusCode,503);assert.equal(owner,1);assert.equal([...f.records.values()][0].audienceSync,'pending');
  fail=false;assert.equal((await f.call(good)).statusCode,200);assert.equal((await f.call(good)).statusCode,200);
  assert.equal(owner,1);assert.equal(create,1);assert.equal(welcome,1);assert.equal([...f.records.values()][0].audienceSync,'synced');
});
