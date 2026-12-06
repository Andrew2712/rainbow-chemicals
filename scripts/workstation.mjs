import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {resolve} from 'node:path';
import dotenv from 'dotenv';
await mkdir('.uat',{recursive:true});
try{await writeFile('.uat/compose.env','POSTGRES_PASSWORD='+randomBytes(24).toString('hex')+'\n',{flag:'wx',mode:0o600})}catch(e){if(e.code!=='EEXIST')throw e}
const cfg=dotenv.parse(await readFile('.uat/compose.env'));
if(!/^[a-f0-9]{32,128}$/i.test(cfg.POSTGRES_PASSWORD||''))throw Error('The UAT password must be a generated hex string.');
const env={...process.env,DATABASE_URL:'postgresql://rainbow:'+cfg.POSTGRES_PASSWORD+'@127.0.0.1:15433/rainbow_uat',APP_ORIGIN:'http://localhost:3100',APP_ENV:'uat',NODE_ENV:'development',MAILPIT_HOST:'127.0.0.1',MAILPIT_PORT:'1026',EMAIL_MODE:'sandbox',DEMO_ACCOUNTS_FILE:resolve('.uat/.test-accounts'),UPLOAD_DIR:resolve('.uat/uploads'),R2_BUCKET:'',CLAMD_HOST:''};
function run(cmd,args,extra={}){
 return new Promise((ok,fail)=>{const child=spawn(cmd,args,{env:{...env,...extra},stdio:'inherit',windowsHide:true});child.on('error',fail);child.on('exit',code=>code===0?ok():fail(Error('Command failed: '+cmd+' (exit '+code+')')))});
}
await run('docker',['compose','--env-file','.uat/compose.env','-f','compose.workstation.yaml','up','-d','--wait']);
for(const mode of ['migrate','demo'])await run(process.execPath,['scripts/setup.mjs',mode]);
await run(process.execPath,['scripts/examples.mjs']);
console.log('MVP: http://localhost:3100   Inbox: http://localhost:8026   Tester passwords: .uat/.test-accounts');
await run(process.execPath,['node_modules/next/dist/bin/next','dev','-H','127.0.0.1','-p','3100']);

