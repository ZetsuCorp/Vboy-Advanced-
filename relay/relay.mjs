// Node 22+. Run behind a TLS WebSocket reverse proxy. Environment only:
// YELLOWSTONE_ENDPOINT, YELLOWSTONE_TOKEN, POOLS (comma separated), PORT (optional).
// The browser only gets public pool event logs. One upstream per server.
import Client,{CommitmentLevel,SubscribeRequest} from '@triton-one/yellowstone-grpc';
import {WebSocketServer} from 'ws';
import bs58 from 'bs58';
const {YELLOWSTONE_ENDPOINT:endpoint,YELLOWSTONE_TOKEN:token,POOLS='',PORT=8080}=process.env;
const pools=[...new Set(POOLS.split(',').map(s=>s.trim()).filter(Boolean))];
if(!endpoint?.startsWith('https://')||!pools.length||pools.some(p=>bs58.decode(p).length!==32))
 throw Error('Configure a TLS Yellowstone endpoint and allowed POOLS');
const program='pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA';
const client=new Client(endpoint,token,undefined);
await client.connect();
const transactions=Object.fromEntries(pools.map(pool=>[pool,{vote:false,failed:false,accountInclude:[pool],accountRequired:[program],accountExclude:[]}]));
const stream=await client.subscribe(SubscribeRequest.fromPartial({commitment:CommitmentLevel.PROCESSED,transactions}));
const server=new WebSocketServer({host:'127.0.0.1',port:Number(PORT),maxPayload:1024});
server.on('connection',(ws,req)=>{
 ws.on('error',()=>ws.terminate());
 ws.pool=new URL(req.url,'http://localhost').searchParams.get('pool');
 if(!pools.includes(ws.pool))ws.close(1008);
});
function send(ws,message){
 if(ws.readyState!==1)return;
 if(ws.bufferedAmount>262144)ws.terminate();else ws.send(message)
}
stream.on('data',update=>{
 if(update.ping)stream.write(SubscribeRequest.fromPartial({ping:{id:1}}));
 const entry=update.transaction,t=entry?.transaction;
 if(!t?.meta?.logMessages?.length||t.meta.err||t.isVote)return;
 const value={signature:bs58.encode(t.signature),logs:t.meta.logMessages};
 const data=JSON.stringify({context:{slot:Number(entry.slot)},value});
 for(const ws of server.clients)if(update.filters.includes(ws.pool))send(ws,data)
});
setInterval(()=>{for(const ws of server.clients)send(ws,'{}')},10000);
// Let the supervisor restart the upstream. Browsers retain the public feed.
for(const event of ['error','end','close'])stream.once(event,()=>process.exit(1));

