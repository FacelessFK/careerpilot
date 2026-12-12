const shell = (title: string, body: string) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:720px;margin:2rem auto;padding:0 1rem;color:#1b1f24}input,button{font:inherit;padding:.45rem .7rem;margin:.2rem 0}button{cursor:pointer}.card{border:1px solid #d0d7de;border-radius:8px;padding:1rem;margin:1rem 0}.tag{font-size:.8rem;padding:2px 8px;border-radius:99px;background:#eef}.ok{background:#dfd}.err{color:#b00}code{background:#f0f2f4;padding:1px 4px;border-radius:4px}.banner{background:#fff4ce;padding:.5rem 1rem;border-radius:6px}</style></head><body>
<p class="banner">CareerPilot Spike 0: synthetic data only. Not a product.</p>${body}</body></html>`;

export const signInPage = () => shell('Sign in', `<h1>Sign in</h1>
<form id="f"><input id="email" type="email" placeholder="email" required><br><input id="pw" type="password" placeholder="password (12+ chars)" required minlength="12"><br><input id="code" placeholder="invite code (sign-up only)"><br>
<button data-m="in">Sign in</button> <button data-m="up">Create synthetic account</button></form><p id="e" class="err"></p>
<script>
const q=location.search.slice(1);
document.getElementById('f').addEventListener('submit',async(ev)=>{ev.preventDefault();});
document.querySelectorAll('button').forEach(b=>b.addEventListener('click',async(ev)=>{ev.preventDefault();
 const email=document.getElementById('email').value,password=document.getElementById('pw').value;
 const path=b.dataset.m==='up'?'/api/auth/sign-up/email':'/api/auth/sign-in/email';
 const body={email,password,...(b.dataset.m==='up'?{name:email.split('@')[0],inviteCode:document.getElementById('code').value}:{})}; if(q) body.oauth_query=q;
 const r=await fetch(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 const j=await r.json().catch(()=>({}));
 if(!r.ok){document.getElementById('e').textContent=j.message||('Error '+r.status);return;}
 location.href=j.url||(q?('/api/auth/oauth2/authorize?'+q):'/dashboard');
}));
</script>`);

export const consentPage = () => shell('Authorize', `<h1>Authorize an AI app</h1><div id="c" class="card">Loading…</div>
<script>
const q=location.search.slice(1),p=new URLSearchParams(q);
const labels={'profile:read':'Read your synthetic profile and draft list','drafts:propose':'Propose resume drafts (you must still approve them here)','offline_access':'Stay connected until you revoke it'};
const scopes=(p.get('scope')||'').split(' ').filter(Boolean);
document.getElementById('c').innerHTML='<p>App id: <code>'+(p.get('client_id')||'?')+'</code><br>Will return to: <code id="h"></code></p><ul>'+scopes.map(s=>'<li><code>'+s+'</code>: '+(labels[s]||'')+'</li>').join('')+'</ul><p><strong>This app can never approve, export, delete or submit anything.</strong></p><button id="a">Allow</button> <button id="d">Deny</button>';
try{document.getElementById('h').textContent=new URL(p.get('redirect_uri')).host}catch{}
async function go(accept){const r=await fetch('/api/auth/oauth2/consent',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({accept,oauth_query:q})});const j=await r.json();location.href=j.url}
document.getElementById('a').onclick=()=>go(true);document.getElementById('d').onclick=()=>go(false);
</script>`);

export const dashboardPage = () => shell('Dashboard', `<h1>CareerPilot (spike)</h1><p id="me"></p>
<h2>Profile</h2><pre id="profile" class="card"></pre>
<h2>Resume drafts</h2><div id="drafts"></div>
<h2>Connected AI apps</h2><div id="conns"></div>
<p><button id="out">Sign out</button></p>
<script>
const j=async(u,o)=>{const r=await fetch(u,o);return {ok:r.ok,status:r.status,body:await r.json().catch(()=>null)}};
async function load(){
 const me=await j('/api/me'); if(!me.ok){location.href='/sign-in';return}
 document.getElementById('me').textContent='Signed in as '+me.body.email;
 document.getElementById('profile').textContent=JSON.stringify(me.body.profile,null,2);
 const d=await j('/api/drafts');
 document.getElementById('drafts').innerHTML=d.body.length?d.body.map(x=>'<div class="card" data-id="'+x.id+'"><b>'+esc(x.title)+'</b> <span class="tag '+(x.status==='approved'?'ok':'')+'">'+x.status+'</span><br><small>proposed by '+esc(x.proposedBy)+'</small><p>'+esc(x.summary)+'</p><ul>'+x.bullets.map(b=>'<li>'+esc(b)+'</li>').join('')+'</ul>'+(x.status==='proposed'?'<input type="password" class="pw" placeholder="re-enter password to approve"> <button class="ap">Approve</button> <span class="err"></span>':'<small>approved by '+x.approvedActor+'</small>')+'</div>').join(''):'<p>No drafts yet. Ask your AI to propose one.</p>';
 document.querySelectorAll('.ap').forEach(b=>b.onclick=async()=>{const c=b.closest('.card');const r=await j('/api/drafts/'+c.dataset.id+'/approve',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password:c.querySelector('.pw').value})});if(r.ok)load();else c.querySelector('.err').textContent=r.body&&r.body.error||('Error '+r.status)});
 const cs=await j('/api/auth/oauth2/get-consents');
 document.getElementById('conns').innerHTML=(cs.body&&cs.body.length)?cs.body.map(c=>'<div class="card"><code>'+esc(c.clientId)+'</code> scopes: '+esc((c.scopes||[]).join(' '))+' <button class="rv" data-id="'+c.id+'">Revoke</button></div>').join(''):'<p>None.</p>';
 document.querySelectorAll('.rv').forEach(b=>b.onclick=async()=>{await j('/api/connections/'+b.dataset.id+'/revoke',{method:'POST'});load()});
}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
document.getElementById('out').onclick=async()=>{await j('/api/auth/sign-out',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});location.href='/sign-in'};
load();
</script>`);
