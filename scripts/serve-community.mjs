// Dependency-free, loopback-only local launcher. No player file is accessed by this server.
import http from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
const project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),args=process.argv.slice(2),port=Number(args.find(a=>a.startsWith('--port='))?.slice(7)||8765);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid local port');
let root=project;if(!args.includes('--source'))try{await stat(path.join(project,'dist/index.html'));root=path.join(project,'dist');}catch{}
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.wasm':'application/wasm','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.txt':'text/plain; charset=utf-8','.mp3':'audio/mpeg','.ogg':'audio/ogg','.wav':'audio/wav','.woff2':'font/woff2'};
const server=http.createServer(async(req,res)=>{try{
 if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return;}
 const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname),relative=pathname==='/'?'index.html':pathname.replace(/^\//,'');
 if(relative.split(/[\\/]/).some(p=>p.startsWith('.'))||!(/^(index\.html|404\.html|LICENSE\.txt|THIRD_PARTY_NOTICES\.txt|game-manifest\.json|(?:css|js|img|res|assets|vendor|licenses)\/)/.test(relative))){res.writeHead(404);res.end('Not found');return;}
 const target=path.resolve(root,relative),rel=path.relative(root,target);if(rel.startsWith('..')||path.isAbsolute(rel))throw Error('Outside root');
 const data=await readFile(target);res.writeHead(200,{'Content-Type':mime[path.extname(target)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(req.method==='HEAD'?undefined:data);
 }catch{res.writeHead(404);res.end('Not found');}});
server.on('error',e=>{console.error(e.code==='EADDRINUSE'?'Port '+port+' is already in use. Close the previous game server or add --port=8766.':e.message);process.exitCode=1;});
server.listen(port,'127.0.0.1',()=>{const url='http://127.0.0.1:'+port+'/';console.log('Metro Game community '+url+'\nServing '+root+'\nKeep this window open while playing. Ctrl+C stops the server.');if(args.includes('--open')){const child=spawn('cmd.exe',['/c','start','',url],{windowsHide:true,stdio:'ignore'});child.on('error',()=>console.log('Open '+url+' in your browser.'));child.unref();}});
