import {readFileSync,existsSync,readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
for(const file of ['src/lib/launch-signup.mjs','api/launch-signup.js','api/apply.js','api/beta-application.js','scripts/preview-website.mjs']) {
  const result = spawnSync(process.execPath,['--check',file],{stdio:'inherit'}); assert.equal(result.status,0,file);
}
const files=['dist/index.html','dist/privacy.html',...readdirSync('dist/_astro').filter(x=>/\.(js|css)$/.test(x)).map(x=>'dist/_astro/'+x)];
for(const file of files){
  const source=readFileSync(file,'utf8');
  assert(!/\$\s*\d|\b(?:USD|US\$)\s*\d|\d+\s*(?:dollars|\/mo(?:nth)?)/i.test(source),'No price amounts: '+file);
  assert(!/RESEND_API_KEY|TURNSTILE_SECRET_KEY|UPSTASH_REDIS_REST_TOKEN|LAUNCH_HASH_SECRET|cheers-34b8d|chaos-test-d1601/.test(source),'No server secrets/Firebase in marketing bundle: '+file);
  assert(!/console\.log|innerHTML\s*=/.test(source),'No public PII logging or unsafe HTML sinks: '+file);
}
const home=readFileSync('dist/index.html','utf8');
// Website design rule: use words or icons for card headings and workflow markers, never decorative numbers.
const homeSource=readFileSync('src/pages/index.astro','utf8');
const siteCss=readFileSync('src/styles/teaser.css','utf8');
for(const source of [homeSource,home]){
  assert(!/feature-num|<span\b[^>]*>\s*0[1-9]\d*(?:\s*\/)?\s*<\/span>/i.test(source),'No numbered feature cards or decorative sequence labels');
  assert(!/<(?:span|div)\b[^>]*class=["'][^"']*(?:card-num|card-number|step-num|step-number|feature-number)[^"']*["']/i.test(source),'No numbered card markers');
}
assert(!/counter-(?:increment|reset)\s*:\s*step\b|content\s*:\s*counter\(step\)/i.test(siteCss),'No generated workflow sequence numbers');
for(const id of ['catering','employees','academy','locations','security']) assert(home.includes('id="'+id+'"'),'New marketing section: '+id);

// Keep the public marketing design free of decorative counts and unfinished captions.
assert(!/\bapproximately\b/i.test(home),'Founder wording must not say approximately');
assert(!/<(?:small|p)\b[^>]*>\s*(?:Illustration|Workflow illustration|Illustrative learning journey)\s*<\/(?:small|p)>/i.test(home),'No placeholder illustration captions');
assert(/class="footer-logo"[^>]*>[\s\S]*?<img[^>]*src="\/assets\/logo-main\.png"/i.test(home),'Use the official logo in the footer');
assert.equal((home.match(/class="feature-visual"/g)||[]).length,6,'Each feature card has its own visual');
assert(!/<(?:span|div)\b[^>]*>\s*\d{1,2}(?:\s*\/)?\s*<\/(?:span|div)>/i.test(home.replace(/<div class="founder-number"><span>25<\/span>/g,'')),'No standalone decorative number labels');
for(const expected of ['Coming soon','No hidden charges','No long-term contracts','Chilton App Works LLC','/privacy']) assert(home.includes(expected),expected);
// Owner 2026-10-26: the public site does not describe features as planned, pending or future roadmap work.
for(const page of ['dist/index.html','dist/privacy.html']){const text=readFileSync(page,'utf8').replace(/<script[\s\S]*?<\/script>/g,' ').replace(/<[^>]+>/g,' ');assert(!/\b(planned|pending|future development|in development|part of the plan|roadmap)\b/i.test(text),'No roadmap-status wording: '+page);}
assert(!/<script(?![^>]*src=)[^>]*>/.test(home),'External scripts required by strict CSP');
assert.equal((home.match(/<h1\b/g)||[]).length,1);
assert(!/checkout|Buy now|Start free trial|testimonials/i.test(home));
for(const legacy of ['pricing.html','beta.html','features.html','all-features.html']) assert(!existsSync('dist/'+legacy),'No old marketing page in deploy output: '+legacy);
console.log('PASS: syntax, public-copy policy, retired-page output and browser-bundle boundaries.');
