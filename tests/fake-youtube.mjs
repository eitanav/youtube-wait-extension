// A stand-in for YouTube, so the tests never touch the real site. It copies what
// matters here: page addresses, moves without a reload, youtu.be and /redirect.
import https from 'node:https'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { execFileSync } from 'node:child_process';
const video = fs.readFileSync(new URL('./fixtures/video.webm', import.meta.url));
const app = (path) => `<!doctype html><html><head><meta charset=utf-8><title>YouTube</title></head><body style="background:#0f0f0f;color:#fff;font-family:Arial">
<ytd-app><header><a id="logo" href="/" class="spa">YouTube logo</a>
<a class="spa" id="shorts" href="/shorts/abc123def45">Shorts</a>
<a id="settings" href="/account">Settings</a> <a id="upload" href="https://studio.youtube.com/channel/UC/videos/upload">Upload</a></header>
<ytd-mini-guide-entry-renderer><a title="Shorts" href="/shorts/">Shorts</a></ytd-mini-guide-entry-renderer>
<main id="main"></main></ytd-app>
<script>
function render(){const p=location.pathname;const m=document.getElementById('main');
 let h='<h1 id=kind>'+p+'</h1>';
 if(p==='/')h+='<ytd-browse page-subtype="home"><ytd-rich-grid-renderer>'+[1,2,3].map(i=>'<p><a class="spa vid" href="/watch?v=video00000'+i+'">Video '+i+'</a></p>').join('')+'</ytd-rich-grid-renderer></ytd-browse><grid-shelf-view-model>shorts shelf</grid-shelf-view-model>';
 if(p==='/results')h+='<a class="spa vid" href="/watch?v=result00001">Result</a>';
 if(p==='/watch'||p.startsWith('/shorts/'))h+='<ytd-watch-flexy><video class="html5-main-video" src="/v.webm" autoplay muted loop controls width=640></video><div class="ytp-autonav-toggle-button" aria-checked="true" onclick="this.setAttribute(\\'aria-checked\\',this.getAttribute(\\'aria-checked\\')!==\\'true\\')"></div><div id=description><a id=ext target=_blank href="https://www.youtube.com/redirect?event=video_description&q=https%3A%2F%2Fexample.com%2F">example.com</a></div><textarea id=draft></textarea></ytd-watch-flexy><div id=secondary><div id=related>recs</div></div><ytd-comments id=comments>comments</ytd-comments>';
 m.innerHTML=h;}
document.addEventListener('click',e=>{const a=e.target.closest('a.spa');if(!a||e.ctrlKey||e.metaKey)return;e.preventDefault();history.pushState({},'',a.href);setTimeout(render,30)});
addEventListener('popstate',render);render();
</script></body></html>`;
export function startServer() {
 let prerendered=false;
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wait-cert-'));
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',path.join(dir,'key.pem'),'-out',path.join(dir,'cert.pem'),'-days','2','-subj','/CN=youtube.com'],{stdio:'ignore'});
 const server=https.createServer({key:fs.readFileSync(path.join(dir,'key.pem')),cert:fs.readFileSync(path.join(dir,'cert.pem'))},(q,r)=>{
 if(/prerender/.test(q.headers['sec-purpose']||''))prerendered=true;
 const host=q.headers.host.split(':')[0]; const u=new URL(q.url,'https://'+host);
 const html=(b,h={})=>{r.writeHead(200,{'content-type':'text/html; charset=utf-8',...h});r.end(b)};
 if(host==='youtu.be'){r.writeHead(303,{location:'https://www.youtube.com/watch?v='+u.pathname.slice(1)+'&feature=youtu.be'});return r.end()}
 if(host==='example.com')return html('<title>Example</title><h1 id=ex>Example external</h1><a id=toyt href="https://www.youtube.com/">yt</a> <a id=short href="https://youtu.be/shared00001">short</a>');
 if(host==='studio.youtube.com')return html('<title>Studio</title><h1 id=studio>Studio</h1>');
 if(host!=='www.youtube.com'&&host!=='youtube.com'&&host!=='m.youtube.com'&&host!=='music.youtube.com')return html('<title>'+host+'</title><h1 id=other>'+host+'</h1>');
 if(host==='youtube.com'){r.writeHead(301,{location:'https://www.youtube.com'+q.url});return r.end()}
 if(u.pathname==='/v.webm'){const m=/bytes=(\d+)-(\d*)/.exec(q.headers.range||'');if(m){const s=+m[1],e=m[2]?+m[2]:video.length-1;r.writeHead(206,{'content-type':'video/webm','accept-ranges':'bytes','content-range':`bytes ${s}-${e}/${video.length}`,'content-length':e-s+1});return r.end(video.subarray(s,e+1))}r.writeHead(200,{'content-type':'video/webm','content-length':video.length,'accept-ranges':'bytes'});return r.end(video)}
 if(u.pathname==='/account')return html('<title>Settings</title><h1 id=account>Settings</h1><a id=home href="/">home</a><script type="speculationrules">{"prerender":[{"urls":["/"],"eagerness":"immediate"}]}</script>');
 if(u.pathname==='/redirect'){r.writeHead(303,{location:u.searchParams.get('q')});return r.end()}
 if(u.pathname==='/favicon.ico'){r.writeHead(404);return r.end()}
 html(app(u.pathname), {'content-security-policy':"style-src 'unsafe-inline'"});
 });
 return new Promise(ok=>server.listen(0,'127.0.0.1',()=>ok({port:server.address().port,prerendered:()=>prerendered,close:()=>{server.closeAllConnections();server.close()}})));
}
