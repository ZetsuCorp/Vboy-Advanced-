'use strict';
const $=id=>document.getElementById(id),put=(id,s,c)=>{let e=$(id);e.textContent=s;if(c!==undefined)e.className=c},col=n=>n>0?'g':n<0?'r':'y',money=n=>(n<0?'−':n>0?'+':'')+'$'+Math.abs(n).toFixed(4),pct=n=>(n>0?'+':'')+n.toFixed(3)+'%',side=d=>d===1?'BUY':'SELL',clock=t=>Math.floor(t/60).toString().padStart(2,'0')+':'+Math.floor(t%60).toString().padStart(2,'0');
const api='https://api.geckoterminal.com/api/v2/networks/solana/',zone='America/Detroit',dayKey=t=>new Date(t).toLocaleDateString('en-US',{timeZone:zone});
const simulated=broker.simulated===true;
const marketQuery=new URLSearchParams(location.search);
const mint=(marketQuery.get('mint')||'').trim();
const chosenPool=simulated?'':marketQuery.get('pool')||'';
let coin='Token',pool='',leg='',venue='',feedNote='Paste a Solana mint address and press Load.',historyNote='',historyRetry=0;
let quote=null,opening=0,dateKey='',series=[],daily=[],moves=[],price=0,historyBusy=false,historyStamp=0;
// Pace cached swap batches by their original timestamps. The round timer still uses wall time.
const feedDelay=0,feedNow=()=>Date.now()-feedDelay;
let queue=[],tail=null,seq=0,feedConnected=false;
function validMint(s){
 if(!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s))return false;
 let n=0n;
 for(const c of s)n=n*58n+BigInt('123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'.indexOf(c));
 return s.match(/^1*/)[0].length+(n?Math.ceil(n.toString(16).length/2):0)===32
}
async function request(path,timeout=12000){
 const r=await fetch(api+path,{cache:'no-store',signal:AbortSignal.timeout(timeout)});
 if(!r.ok)throw Error(r.status===429?'Solana feed rate limited':'Solana data unavailable');
 return r.json()
}
function normalize(row){
 const a=row.attributes,time=Date.parse(a.block_timestamp);
 const p=Number(a.from_token_address===mint?a.price_from_in_usd:a.to_token_address===mint?a.price_to_in_usd:0);
 if(!row.id||!Number.isFinite(time)||time>Date.now()+5000||!Number.isFinite(p)||p<=0)throw Error('Incomplete trade record');
 const usd=Number(a.volume_in_usd);
 const flow=Number.isFinite(usd)&&usd>0?(a.to_token_address===mint?usd:-usd):0;
 return {key:row.id,signature:a.tx_hash,time,p,flow,marketCapUsd:reportedCap(a)}
}
// A response can omit the last ID or arrive out of order. Join batches by
// any shared swap, retaining disconnected batches until they overlap or age out.
let segments=[],poolLiquidity=0;
function linkBatch(batch,cutoff){
 const ids=new Set(batch.map(q=>q.key)),keep=[];
 let first=batch[0].time,last=batch.at(-1).time;
 for(const part of segments){
  if(part.last<=cutoff)continue;
  if(!batch.some(q=>part.ids.has(q.key))){keep.push(part);continue}
  first=Math.min(first,part.first);last=Math.max(last,part.last);
  for(const id of part.ids)ids.add(id)
 }
 segments=[...keep,{ids,first,last}].sort((a,b)=>a.first-b.first)
}
function partialHistory(){
 const now=feedNow();
 return segments.filter(s=>s.last>now-300000&&s.first<=now).length>1
}
function ingest(data,stream=false){
 if(!data.length){drain();return}
 const seen=new Set(),now=feedNow(),cutoff=now-300000;
 const batch=(stream?data:data.map(normalize).reverse()).sort((a,b)=>a.time-b.time).filter(q=>!seen.has(q.key)&&seen.add(q.key));
 const newest=batch.at(-1);

 if(!tail||newest.time>=tail.time)tail=newest;
 // Preserve the latest 25 trades and chart history even on a thin market. Older swaps
 // never enter the rolling activity counts or trigger historical orders.
 if(batch[0].time<=cutoff)rememberOlder(batch.filter(q=>q.time<=cutoff));
 if(!quote&&newest.time<=cutoff){
  // Seed the chart only. The existing freshness check still guards execution.
  quote={...newest,id:++seq};price=quote.p
 }
 const inRange=batch.filter(q=>q.time>cutoff);
 if(inRange.length){
  if(stream&&segments.length){
   const part=segments.at(-1);
   part.last=Math.max(part.last,newest.time);
   for(const q of inRange)part.ids.add(q.key)
  }
  else linkBatch(inRange,cutoff);
  const known=new Set([...tape,...queue].map(q=>q.key));
  let recovered=false,queued=false;
  for(const q of inRange){
   if(known.has(q.key)||q.signature&&known.has(q.signature))continue;
   // Backfill statistics only. Never replay a late swap as a fresh decision.
   if(quote&&(q.time<quote.time||!stream&&q.time===quote.time)){
    tape.push(q);recovered=true
   }else{queue.push(q);queued=true}
  }
  if(recovered){
    chart=null; // Rebuild after inserting historical swaps.
   tape.sort((a,b)=>a.time-b.time||(a===quote?1:b===quote?-1:0));
   series=tape.slice(-85).map(q=>q.p);
   moves=tape.slice(-13).slice(1).map((q,i)=>Math.sign(q.p-tape.slice(-13)[i].p))
  }
  if(queued)queue.sort((a,b)=>a.time-b.time)
 }
 drain();
 // Bound ID retention to the rolling five minutes plus the delayed queue.
 const retained=new Set([...tape,...queue].map(q=>q.key));
 for(const part of segments)for(const key of part.ids)if(!retained.has(key))part.ids.delete(key);
 segments=segments.filter(part=>part.ids.size)
}
function drain(){
 const now=feedNow();
 while(queue.length&&queue[0].time<=now){
  const q=queue.shift();
  q.id=++seq;
  if(!simulated&&displayMarketCap(q.marketCapUsd))capQuoteId=q.id;
  if(quote)accept(q);
  else {quote=q;price=q.p;series=[price];tape.push(q)}
 }
 prune(now);
 updateCapture();
 if(active&&!position&&!over)startObservedRound();
 if(!simulated&&quote)refreshMarketCap();
}
async function fetchSwaps(address){
 try{
  const batch=await request('pools/'+address+'/trades',6000);
  if(Array.isArray(batch?.data))return batch.data
 }catch(e){
  if(e.message.includes('limited'))throw e
 }
 if(!simulated){
  try{
   const auth=window.VHouseAuth;
   await auth.ready;
   const {data,error}=await auth.getClient().functions.invoke('vboy-market-feed',{body:{pool:address},signal:AbortSignal.timeout(9000)});
   if(error?.context?.status===429)throw Error('Solana feed rate limited');
   if(!error&&Array.isArray(data?.data))return data.data
  }catch(e){if(e.message.includes('limited'))throw e}
 }
 throw Error('Swap feed unavailable')
}
// One subscription per chart. Fetch only the transactions this pool mentions.
async function chartRPC(method,...params){
 const res=await fetch('https://solana-rpc.publicnode.com',{
  method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(6000),
  body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})
 });
 if(!res.ok)throw Error('Chart RPC unavailable');
 const response=await res.json();
 if(response.error)throw Error('Chart RPC unavailable');
 return response.result
}
function addressBytes(key){
 const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
 let n=0n,bytes='';
 for(const c of key)n=n*58n+BigInt(alphabet.indexOf(c));
 for(let i=0;i<32;i++){bytes=String.fromCharCode(Number(n&255n))+bytes;n>>=8n}
 return bytes
}
// Limit routed transactions to the two vaults of the selected pool.
function poolSwap(tx,other,state,usd){
 const meta=tx?.meta;
 if(!meta||meta.err||!tx.blockTime||!(usd>0))return;
 const accounts=tx.transaction.message.accountKeys;
 if(!accounts.some(a=>a.pubkey===pool))return;
 let amount=0,counter=0;
 for(const pre of meta.preTokenBalances||[]){
  if(pre.mint!==mint&&pre.mint!==other)continue;
  if(pre.owner!==pool&&!state.includes(addressBytes(accounts[pre.accountIndex].pubkey)))continue;
  const post=meta.postTokenBalances.find(b=>b.accountIndex===pre.accountIndex&&b.mint===pre.mint);
  if(!post)continue;
  const change=Number(BigInt(post.uiTokenAmount.amount)-BigInt(pre.uiTokenAmount.amount))/10**pre.uiTokenAmount.decimals;
  if(pre.mint===mint)amount+=change;else counter+=change
 }
 if(!(amount*counter<0))return;
 const flow=counter*usd;
 return {key:tx.transaction.signatures[0],time:tx.blockTime*1000,p:-flow/amount,flow}
}
// PumpSwap Anchor BuyEvent and SellEvent, pump-public-docs/idl/pump_amm.json.
// Read actual vault deltas (including LP fees), never max/min order limits.
const pumpAMM='pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA';
function pumpDecoder(state,other,decimals){
 const base=state.slice(43,75),counter=state.slice(75,107);
 const token=addressBytes(mint),reverse=counter===token;
 if((reverse?base:counter)!==addressBytes(other)||(!reverse&&base!==token))return;
 const scale=[mint,other].map(m=>decimals.get(m));
 if(!scale.every(d=>Number.isInteger(d)&&d>=0&&d<=255))return;
 const target=addressBytes(pool);
 return function decode(v,usd){
  if(v.err||!v.signature||!(usd>0))return;
  let amount=0n,quoteAmount=0n,time=0;
  const stack=[];
  for(const line of v.logs||[]){
   if(line==='Log truncated')return;
   if(line.startsWith('Program ')&&line.includes(' invoke [')){stack.push(line.split(' ')[1]);continue}
   if(/^Program \w+ (success|failed:)/.test(line)){
    if(line.includes('failed:'))return;
    stack.pop();continue
   }
   if(stack.at(-1)!==pumpAMM||!line.startsWith('Program data: '))continue;
   let raw;
   try{raw=atob(line.slice(14))}catch{return}
   if(raw.length<152||raw.slice(120,152)!==target)continue;
   const data=new DataView(Uint8Array.from(raw.slice(0,112),c=>c.charCodeAt(0)).buffer);
   const id=data.getBigUint64(0);
   const side=id===0x67f4521f2cf57777n?1n:id===0x3e2f370aa503dc2an?-1n:0n;
   if(!side)continue;
   time=Number(data.getBigInt64(8,true))*1000;
   amount-=side*data.getBigUint64(16,true);
   quoteAmount+=side*data.getBigUint64(104,true)
  }
  if(stack.length||time<=0||time>Date.now()+5000)return;
  const volume=Number(reverse?quoteAmount:amount)/10**scale[0];
  const flow=Number(reverse?amount:quoteAmount)/10**scale[1]*usd;
  if(volume*flow<0&&Number.isFinite(flow/volume))return {key:v.signature,time,flow,p:-flow/volume}
 }
}
function streamChart(pair,decimals){
 const otherLeg=leg==='base'?'quote':'base';
 const other=pair.relationships[otherLeg+'_token'].data.id.replace(/^solana_/,'');
 let usd=Number(pair.attributes[otherLeg+'_token_price_usd']),rateAt=Date.now();
 let socket,retry=1000,stopped=false,frame=0,state='',program='';
 const refresh=()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;render()})};
 async function updateRate(){
  rateAt=Date.now();
  try{
   const value=other===window.VHouseMarketData.assets[0].mint?await window.VHouseMarketData.solPrice():
    Number((await request('tokens/'+other)).data.attributes.price_usd);
   if(value>0)usd=value
  }catch{}
 }
 if(!(usd>0))updateRate();
 // The provider can lag at either commitment. Merge by signature and slot.
 let decode,latestSlot=0;
 const extras=new Set();
 function known(key){return tape.some(s=>s.key===key||s.signature===key)||queue.some(s=>s.key===key||s.signature===key)}
 function publish(q,slot,source){
  if(!q||known(q.key)||slot<latestSlot||q.time<(quote?.time||0))return;
  latestSlot=slot;
  if(!simulated){q.marketCapUsd=reportedCap(source);feeLedger.observePoolFee(source)}
  ingest([q],true);
  // Let the existing controller act on this tick before the next paint.
  if(active&&position&&watching()&&(!simulated||!broker.busy)){if(simulated)displayTurn();broker.render()}
  refresh()
 }
 function parallel(primary,url,relay=false){
  if(stopped||primary!==socket||primary.readyState!==WebSocket.OPEN)return;
  const fast=new WebSocket(url);
  extras.add(fast);
  let sub,timer;
  timer=setTimeout(()=>fast.close(),25000);
  fast.onopen=()=>{
   if(relay)return;
   fast.send(JSON.stringify({jsonrpc:'2.0',id:1,method:'logsSubscribe',params:[{mentions:[pool]},{commitment:'processed'}]}));
  };
  fast.onmessage=({data})=>{
   if(stopped||primary!==socket||!extras.has(fast))return;
   const msg=JSON.parse(data);
   if(msg.error){fast.close();return}
   if(msg.id===1)sub=msg.result;
   if(relay||sub!==undefined)clearTimeout(timer);
   if(!relay&&(msg.method!=='logsNotification'||sub===undefined||msg.params.subscription!==sub))return;
   const result=relay?msg:msg.params.result;
   const v=result.value,slot=result.context?.slot;
   if(!v||v.err||!Number.isSafeInteger(slot)||slot<latestSlot||known(v.signature))return;
   if(Date.now()-rateAt>30000)updateRate();
   publish(decode(v,usd),slot,v)
  };
  fast.onclose=()=>{
   clearTimeout(timer);
   if(extras.delete(fast))setTimeout(()=>parallel(primary,url,relay),5000)
  }
 }
 function connect(){
  if(stopped)return;
  const ws=socket=new WebSocket('wss://solana-rpc.publicnode.com');
  const waiting=new Set();
  const setup=state?null:chartRPC('getAccountInfo',pool,{encoding:'base64',commitment:'confirmed'})
   .then(r=>{state=atob(r.value.data[0]);program=r.value.owner}).catch(()=>{if(!state)ws.close()});
  Promise.resolve(setup).then(()=>{
   if(program!==pumpAMM||ws!==socket||stopped)return;
   decode=pumpDecoder(state,other,decimals);
   if(!decode)return;
   const start=()=>{
    parallel(ws,'wss://solana-rpc.publicnode.com');
    const relay=window.VBoyYellowstoneRelay;
    if(relay?.startsWith('wss://'))parallel(ws,relay+'?pool='+pool,true)
   };
   if(ws.readyState===WebSocket.OPEN)start();else ws.addEventListener('open',start,{once:true})
  });
  const history=()=>fetchSwaps(pool).then(data=>{
   if(ws!==socket||stopped||ws.readyState!==WebSocket.OPEN)return;
   const previous=quote;
   ingest(data);
   // Background tabs can defer animation frames. Process only the newest recovered trade.
   if(quote!==previous&&live()&&!simulated&&active&&position&&watching())broker.render();
   refresh()
  }).catch(()=>{});
  let ordered;
  let sub;
  function recover(){
   if(stopped||socket!==ws)return;
   socket=null;feedConnected=false;
   feedNote='Reconnecting market feed…';
   for(const fast of extras)fast.close();
   extras.clear();
   ws.close();
   setTimeout(()=>{if(!socket&&!stopped)connect()},retry);
   retry=Math.min(30000,retry*2)
  }
  ws.onopen=()=>{
   ws.send(JSON.stringify({jsonrpc:'2.0',id:1,method:'logsSubscribe',params:[{mentions:[pool]},{commitment:'confirmed'}]}));
  };
  ws.onmessage=async({data})=>{
   if(ws!==socket||stopped)return;
   const msg=JSON.parse(data);
   if(msg.error){ws.close();return}
   if(msg.id===1){
    if(msg.result==null){recover();return}
    sub=msg.result;
    feedConnected=true;feedNote='';retry=1000;
    ordered=Promise.all([setup,history()])
   }
   if(sub===undefined)return;
   if(msg.method!=='logsNotification'||msg.params.subscription!==sub)return;
   const v=msg.params.result.value,key=v.signature;
   if(v.err||!key||waiting.has(key))return;
   if(Date.now()-rateAt>30000)updateRate();
   if(!program){
    await setup;
    if(ws!==socket||stopped||ws.readyState!==WebSocket.OPEN||!program)return
   }
   // A route can mention this pool without invoking its swap program.
   if(program&&v.logs?.length&&!v.logs.some(l=>l.startsWith('Program '+program+' invoke')||l.includes('Log truncated')))return;
   const slot=msg.params.result.context.slot;
   if(decode){
    if(slot<latestSlot||known(key))return;
    const q=decode(v,usd);
    if(q){publish(q,slot,v);return}
    // Ignore unrelated instructions on complete logs. Retain RPC for truncated events.
    if(v.logs?.length&&!v.logs.some(l=>l.includes('Log truncated')||/^Program log: Instruction: (Buy|Sell)/.test(l)))return
   }
   // Start reads in parallel, then publish in notification order even within a second.
   const read=async()=>{
    const opts={encoding:'jsonParsed',commitment:'confirmed',maxSupportedTransactionVersion:1};
    return await chartRPC('getTransaction',key,opts)??await chartRPC('getTransaction',key,opts)
   };
   const job=read().catch(()=>null);
   waiting.add(key);
   ordered=ordered.then(async()=>{
    const tx=await job;
    waiting.delete(key);
    if(ws!==socket||stopped||ws.readyState!==WebSocket.OPEN)return;
    if(!tx){if(!decode)ws.close();return}
    const q=poolSwap(tx,other,state,usd);
    publish(q,slot,tx)
   }).catch(()=>ws.close())
  };
  ws.onclose=ws.onerror=recover
 }
 window.addEventListener('pagehide',()=>{stopped=true;feedConnected=false;for(const fast of extras)fast.close();extras.clear();socket?.close()});
 window.addEventListener('pageshow',()=>{if(stopped){stopped=false;connect()}});
 connect()
}
async function historyData(){
 if(!pool||historyBusy||Date.now()<historyRetry)return;
 historyBusy=true;historyRetry=Date.now()+30000;
 try{
  const suffix=leg==='quote'?'&token=quote':'';
  const r=await request('pools/'+pool+'/ohlcv/minute?aggregate=5&limit=300'+suffix);
  const now=feedNow(),key=dayKey(now);
  const a=r.data.attributes.ohlcv_list.filter(x=>x[0]*1000<=now&&dayKey(x[0]*1000)===key&&+x[1]>0&&+x[4]>0).sort((a,b)=>a[0]-b[0]);
  if(!a.length)throw Error('No trades today');
  opening=+a[0][1];daily=[opening,...a.filter(x=>(x[0]+300)*1000<=now).map(x=>+x[4])];
  dateKey=key;historyStamp=Date.now();historyNote=''
 }catch(e){historyNote=e.message+' · Retrying day snapshot.'}finally{historyBusy=false}
}
function feedStatus(){
 if(pool&&watching()&&!position&&captureCount()<captureSize)return 'Capture · '+captureCount()+'/'+captureSize+' trades'+(feedNote?' · '+feedNote:'');
 if(!pool||feedNote)return feedNote;
 if(!live())return 'Checking market feed…';
 if(!quote||!tape.length)return 'Watching the market · Waiting for the next trade';
 if(!opening||dateKey!==dayKey(feedNow()))return historyNote||'Loading today’s opening price…';
 return 'Watching the market'
}
// Display only the market cap reported for this mint.
let capRefreshAt=0,capLoading=false,capFallbackAt=0,lastCapAt=0;
function displayMarketCap(value){
 if(typeof value!=='number'&&typeof value!=='string')return false;
 const amount=Number(value);
 if(!Number.isFinite(amount)||amount<=0)return false;
 put('poolInfo','Market Cap $'+amount.toLocaleString('en-US',{maximumSignificantDigits:17}));
 lastCapAt=Date.now();
 return true
}
// Prefer an explicit USD cap carried with the selected token's chart data.
let capQuoteId=null;
function reportedCap(row){
 if(simulated||!row)return;
 const token=row.mint??row.token_address;
 if(token?token!==mint:leg!=='base')return;
 return row.market_cap_usd??row.marketCapUsd
}
async function refreshLiveCap(){
 if(!pool||capLoading||Date.now()<capRefreshAt||quote?.id===capQuoteId||(!quote&&lastCapAt))return;
 const before=capQuoteId;
 capLoading=true;
 capRefreshAt=Date.now()+1000;
 try{
  const response=await fetch('https://api.dexscreener.com/latest/dex/pairs/solana/'+pool,{cache:'no-store',signal:AbortSignal.timeout(5000)});
  if(response.ok){
   const {pairs}=await response.json();
   const pair=pairs?.find(p=>p.chainId==='solana'&&p.pairAddress===pool&&p.baseToken?.address===mint);
   if(before!==capQuoteId||displayMarketCap(pair?.marketCap))return
  }
 }catch{}finally{capLoading=false}
 if(before===capQuoteId&&!lastCapAt)put('poolInfo','Market Cap —')
 else if(before===capQuoteId&&lastCapAt)$('poolInfo').textContent=$('poolInfo').textContent.replace(/^Market Cap /,'Last reported cap ')
}
async function refreshMarketCap(){
 if(!simulated)return refreshLiveCap();
 if(!pool||capLoading||Date.now()<capRefreshAt)return;
 capLoading=true;
 try{
  try{
   const response=await fetch('https://api.dexscreener.com/token-pairs/v1/solana/'+mint,{cache:'no-store',signal:AbortSignal.timeout(5000)});
   if(response.ok){
    const pairs=(await response.json()).filter(p=>p.chainId==='solana'&&p.baseToken?.address===mint);
    const match=pairs.find(p=>p.pairAddress===pool);
    if(displayMarketCap(match?.marketCap)||pairs.some(p=>displayMarketCap(p.marketCap)))return
   }
  }catch{}
  if(Date.now()>=capFallbackAt){
   capFallbackAt=Date.now()+30000;
   try{
    const token=(await request('tokens/'+mint)).data.attributes;
    displayMarketCap(token.market_cap_usd)
   }catch{}
  }
 }finally{
  if(!lastCapAt||Date.now()-lastCapAt>45000)put('poolInfo','Market Cap —');
  capRefreshAt=Date.now()+5000;
  capLoading=false
 }
}
async function lookupPool(token){
  const chosen=token===mint?chosenPool:'';
  if(chosen&&!validMint(chosen))return {};
  const path=chosen?'pools/'+chosen:'tokens/'+token+'/pools';
  const r=await request(path+'?include=base_token,quote_token');
  const id='solana_'+token,sideOf=x=>['base','quote'].find(k=>x.relationships[k+'_token'].data.id===id);
  const candidates=Array.isArray(r.data)?r.data:[r.data];
  const x=candidates.find(pair=>{
   if(!pair||!validMint(pair.attributes.address))return false;
   const side=sideOf(pair);
   if(!side)return false;
   if(simulated)return true;
   if(chosen&&pair.attributes.address!==chosen)return false;
   const other=pair.relationships[side==='base'?'quote_token':'base_token'].data.id;
   const dex=pair.relationships.dex.data.id;
   return other==='solana_'+window.VHouseMarketData.assets[0].mint&&
    /^(?:meteora(?:[-_].+)?|dlmm|damm[-_]?v2|pump(?:[-_.]?(?:fun|swap|amm))?)$/i.test(dex);
  });
  return {r,id,sideOf,x}
}
async function resolveMint(){
 try{
  const {r,id,sideOf,x}=await lookupPool(mint);
  if(!x){feedNote=simulated?'No indexed Solana pool for this mint. Check the address.':'No Meteora or Pump SOL pool found for this mint.';return}
  const t=r.included?.find(x=>x.id===id)?.attributes||{},a=x.attributes;
  broker.setMintDecimals(t.decimals);
  coin=t.symbol||mint.slice(0,6);venue=x.relationships.dex.data.id;leg=sideOf(x);pool=a.address;
  document.title=(simulated?'Round simulator · ':'VBoy Advanced · ')+coin;
  put('market',coin+' / USD');put('pairName',a.name);put('footPair',coin+' · Solana');
  put('selection',[t.name||coin,a.name,venue,'Solana'].join(' · '));
  poolLiquidity=Number(a.reserve_in_usd);
  if(!displayMarketCap(t.market_cap_usd)&&!(leg==='base'&&displayMarketCap(a.market_cap_usd)))put('poolInfo','Market Cap —');
  refreshMarketCap();
  $('tradesLink').href='https://www.geckoterminal.com/solana/pools/'+pool;
  if(/^https:\/\//i.test(t.image_url)){const img=$('logo');img.onload=()=>img.hidden=false;img.src=t.image_url}
  feedNote='';streamChart(x,new Map((r.included||[]).map(t=>[t.id.replace(/^solana_/,''),t.attributes.decimals])));historyData();render()
 }catch{feedNote='Unable to look up this mint. Retrying automatically.';setTimeout(resolveMint,30000)}
}
function marketSetup(){
 $('coin').value=mint;
 $('selectCoin').onsubmit=e=>{
  e.preventDefault();const code=$('coin').value.trim();
  if(!validMint(code)){put('inputError','Enter a valid Solana mint address.');return}
  put('inputError','');
  const selected=$('coin').selectedPool;
  const chosen=!simulated&&selected?.mint===code?selected.pool:'';
  if(code===mint&&pool&&(!chosen||chosen===pool))return;
  if(broker.busy||units){put('inputError','Finish the current order or position before changing tokens.');return}
  if((active||position||rows.length)&&!confirm('Load another token and reset this window?')){$('coin').value=mint;return}
  location.search='?mint='+encodeURIComponent(code)+(chosen?'&pool='+encodeURIComponent(chosen):'')
 };
 if(pool)return;
 if(validMint(mint)){feedNote='Looking up this Solana mint…';resolveMint()}
 else if(mint)feedNote='Invalid Solana mint address.'
}
const roundInput=$('roundLimit'),roundKey='window-game.total-rounds';
let roundLimit=20;
function validRounds(value){
 const n=Number(value);
 return /^\d+$/.test(String(value))&&Number.isSafeInteger(n)&&n>0&&Number.isSafeInteger(n*5)
}
if(!simulated)try{
 const saved=sessionStorage.getItem(roundKey);
 if(validRounds(saved))roundLimit=Number(saved)
}catch{}
function saveRounds(n){
 roundLimit=n;
 if(!simulated)try{sessionStorage.setItem(roundKey,String(n))}catch{}
}
function editRounds(){
 if(active||position||over||rows.length)return;
 const valid=validRounds(roundInput.value);
 put('roundError',valid?'':'Enter a positive whole number.');
 if(valid)saveRounds(Number(roundInput.value));
 render()
}
roundInput.oninput=editRounds;
roundInput.onchange=editRounds;
$('extend').onclick=()=>{
 if(over||broker.busy||!validRounds(roundLimit+20)||!broker.extendRun())return;
 saveRounds(roundLimit+20);
 roundInput.value=String(roundLimit);put('roundError','');
 render()
};
const amountInput=$('startingAmount');
const amountKey='vboy-advanced.starting-usd';
function parseAmount(value){
 const n=Number(value);
 return /^([0-9]+([.][0-9]{0,4})?|[.][0-9]{1,4})$/.test(String(value))&&n>0&&Number.isSafeInteger(Math.round(n*10000))?n:null
}
let startingAmount=10;
if(!simulated)try{startingAmount=parseAmount(sessionStorage.getItem(amountKey))??10}catch{}
function editAmount(){
 if(active||position||over||rows.length)return;
 const n=parseAmount(amountInput.value);
 put('amountError',n===null?'Enter a positive USD amount with up to 4 decimals.':'');
 if(n!==null){
  startingAmount=cap=n;
  if(!simulated)try{sessionStorage.setItem(amountKey,String(n))}catch{}
 }
 render()
}
amountInput.oninput=()=>{broker.fromUSD();editAmount()};
amountInput.onchange=amountInput.oninput;
let units=0,paid=0;
let cap,rows,active,over,position,elapsed,total,fees,switches,realized,first,entry,stake,dir,why,note,pick,paused;
// Observations only. No report action changes play or the swap queue.
const earningsGoal=0.10;
const goalText=net=>net>=earningsGoal-1e-12?'Goal reached · '+money(Math.max(0,net-earningsGoal))+' above goal':'$'+(earningsGoal-net).toFixed(4)+' to goal';
let reviewAt=300,waiting=0,peakAt=0;
const voteKeys=['goal','distance','downturn','lkd','velocity'];
function voteFields(v){
 const fields={};
 voteKeys.forEach((key,i)=>{
  fields[key+'_answer']=v?(v.answers[i]?'YES':'NO'):'';
  fields[key+'_pct']=v?v.points[i]:''
 });
 return {...fields,score_pct:v?.score??'',decision:v?.action??''}
}
function voteTable(events,table){
 const evaluations=events.filter(e=>e.decision);
 if(!evaluations.length)return '';
 return '<h2>Watcher votes</h2><p>LKD is the last non-flat price direction. Velocity compares the latest one- and two-candle declines with the five-candle pace. A score above 50% authorizes BUY in CAPTURE or SELL in RIDE.</p><section>'+
  table(['Round','Swap UTC','Goal','Distance','Downturn','LKD','Velocity','Total','Decision'],
   evaluations.map(e=>[e.round,e.swap_utc.slice(11,19),...voteKeys.map(k=>e[k+'_answer']+' '+e[k+'_pct']+'%'),e.score_pct+'%',e.decision]))+'</section>'
}

let rideTrades=0,capturedWindow=null;
let journal=[],roundSwaps=0,startedAt='',blockVolume=0;
// Live reporting is separate from the signal-price ledger used by the Watcher.
const feeLedger=(()=>{
 let worker;
 const trades=new Map(),rounds=new Map();
 function reset(){
  worker?.terminate();worker=null;trades.clear();rounds.clear()
 }
 function partial(item,reason){
  item.reason=reason;
  item.state=item.network==null?'unavailable':'partial'
 }
 function complete(item,data){
  if(item!==trades.get(data.signature))return;
  if(Number.isSafeInteger(data.network)&&data.network>=0)item.network=data.network;
  if(Number.isSafeInteger(data.swap)&&data.swap>=0)item.swap=data.swap;
  if(item.network==null||item.swap==null||!(item.rate>0))return false;
  item.usd=(item.network+item.swap)*item.rate/1e9;
  item.state='ready';item.reason='';
  return true
 }
 function fallback(item,reason){
  if(trades.get(item.signature)!==item)return;
  item.reason=reason;
  try{
   if(!worker){
    worker=new Worker('assets/round-fees.js?v=feeHistory2');
    worker.onmessage=({data})=>{
     const trade=trades.get(data.signature);
     if(trade&&!complete(trade,data))partial(trade,trade.reason||data.reason)
    };
    worker.onerror=()=>{
     for(const t of trades.values())if(t.state==='pending'&&t.reason)partial(t,t.reason);
     worker.terminate();worker=null
    }
   }
   worker.postMessage(item)
  }catch{partial(item,reason)}
 }
 async function send(item){
  item.state='pending';item.reason='';
  try{
   const data=await vboyWallet.tradeFees(item.signature,item.mint,item.side);
   if(trades.get(item.signature)!==item)return;
   if(data.signature===item.signature&&complete(item,data))return;
   fallback(item,'Swap fee missing from history')
  }catch(e){fallback(item,e.message||'Wallet history unavailable')}
 }
 function add(event,rate){
  if(!event.signature||trades.has(event.signature))return;
  const item={signature:event.signature,side:event.event,owner:vboyWallet.owner,pool,mint,rate};
  trades.set(item.signature,item);
  if(!rounds.has(event.round))rounds.set(event.round,{});
  rounds.get(event.round)[item.side]=item;
  item.state="pending";
  setTimeout(()=>{if(trades.get(item.signature)===item)send(item)},0)
 }
 function round(n){
  const {BUY,SELL}=rounds.get(n)||{};
  const pair=[BUY,SELL];
  if(pair.some(t=>t?.state==='pending'))return {label:'Pending'};
  if(pair.some(t=>t?.state!=='ready')){
   const known=pair.filter(t=>t?.network!=null&&t.rate>0);
   if(!known.length)return {label:'Unavailable'};
   const subtotal=known.reduce((sum,t)=>sum+(t.usd??t.network*t.rate/1e9),0);
   return {label:'$'+subtotal.toFixed(5)+' partial'}
  }
  const usd=BUY.usd+SELL.usd;
  return {usd,label:'$'+usd.toFixed(5)}
 }
 function summary(){
  let fees=0,gross=0,pending=0,missing=0;
  rows.forEach((r,i)=>{
   const f=round(i+1);
   if(f.usd!=null){fees+=f.usd;gross+=r.net}
   else if(f.label==='Pending')pending++;
   else missing++
  });
  if(!rows.length)return 'Closed round fees —';
  if(missing||pending)return 'Fees · '+(rows.length-missing-pending)+'/'+rows.length+' rounds verified'+(pending?' · '+pending+' pending':'')+(missing?' · '+missing+' incomplete':'');
  return 'Closed round fees $'+fees.toFixed(5)+' · Estimated net '+money(gross-fees)
 }
 function exportEvents(events){
  let running=0;
  return events.map(e=>{
   const t=trades.get(e.signature),f=e.event==='SELL'?round(e.round):null;
   if(e.signature)running=running==null||t?.usd==null?null:running+t.usd;
   return {...e,fee_pct:'',fee_paid:t?.usd??'',fees_total:running??'',fee_status:t?.state??'',fee_detail:t?.reason??'',
    network_fee_lamports:t?.network??'',swap_fee_lamports:t?.swap??'',sol_usd_at_order:t?.rate??'',
    round_fees_usd:f?.usd??'',estimated_round_after_fees_usd:f?.usd!=null?e.round_net-f.usd:'',
    estimated_closed_after_fees_usd:f&&running!=null?e.cumulative_net-running:''}
  })
 }
 function retry(){for(const t of trades.values())if(t.state==='unavailable'||t.state==='partial')send(t)}
 // Goal reads fees from the existing pool stream and confirmed wallet fees only.
 let poolFee;
 function observePoolFee(source){
  const target=addressBytes(pool);
  function read(raw){
   const tag=Array.from(raw.slice(0,8),c=>c.charCodeAt(0)).join(',');
   const view=new DataView(Uint8Array.from(raw,c=>c.charCodeAt(0)).buffer);
   const u=i=>view.getBigUint64(i,true);
   let fee,base;
   if(raw.slice(120,152)===target&&(tag==='103,244,82,31,44,245,119,119'||tag==='62,47,55,10,165,3,220,42')){
    // PumpSwap BuyEvent/SellEvent: user quote versus pool quote.
    base=u(64);fee=u(112)>base?u(112)-base:base-u(112)
   }else if(raw.slice(8,40)===target&&tag==='81,108,227,190,205,208,10,196'){
    // DLMM Swap: fee includes the protocol share.
    base=u(80);fee=u(97)
   }else if(raw.slice(8,40)===target&&tag==='189,66,51,168,38,80,117,153'){
    // DAMM v2 EvtSwap2: fees can be collected on input or output.
    fee=u(108)+u(116)+u(124)+u(132);
    base=u(60)>u(68)?u(60):u(84)+fee
   }else return false;
   if(base<=0n||fee>=base)return false;
   poolFee={pool,fee,base};return true
  }
  const programs=[pumpAMM,'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo','cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG'];
  const stack=[];
  for(const line of source?.logs??source?.meta?.logMessages??[]){
   if(/^Program \w+ invoke /.test(line)){stack.push(line.split(' ')[1]);continue}
   if(/^Program \w+ (success|failed:)/.test(line)){stack.pop();continue}
   if(line.startsWith('Program data: ')&&programs.includes(stack.at(-1)))try{if(read(atob(line.slice(14))))return}catch{}
  }
  // Anchor self-CPI events may be present only in parsed inner instructions.
  for(const group of source?.meta?.innerInstructions??[])for(const ix of group.instructions){
   if(!ix.data||ix.data.length>1600||!programs.includes(ix.programId))continue;
   try{
    let n=0n,raw='';
    for(const c of ix.data)n=n*58n+BigInt('123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'.indexOf(c));
    while(n>0n){raw=String.fromCharCode(Number(n&255n))+raw;n>>=8n}
    if(raw.startsWith("\xe4\x45\xa5\x2e\x51\xcb\x9a\x1d")&&read(raw.slice(8)))return
   }catch{}
  }
 }
 function coversSale(){
  const buy=rounds.get(rows.length+1)?.BUY;
  if(!buy||buy.pool!==pool||buy.mint!==mint||buy.network==null||!(buy.rate>0&&units>0&&stake>0))return false;
  const cost=Math.round(stake*1e9/buy.rate);
  const held=vboyWallet.holding(mint);
  const qty=held?Number(held.raw)/10**held.d:0;
  const sol=vboyWallet.rate||buy.rate;
  const value=Math.min(Math.round(units*price*1e9/buy.rate),Math.round(qty*price*1e9/sol));
  if(!Number.isSafeInteger(cost)||!Number.isSafeInteger(value)||cost<=0||value<=cost)return false;
  const rate=poolFee?.pool===pool?poolFee:buy.swap!=null?{fee:BigInt(buy.swap),base:BigInt(cost)}:null;
  if(!rate)return false;
  const gross=BigInt(value);
  const swap=(gross*rate.fee+rate.base-1n)/rate.base;
  return gross-BigInt(cost)>BigInt(buy.network)+swap
 }
 function showCoverage(gross){
  let total=0,known=0,pending=false,partial=false;
  for(const t of trades.values()){
   if(t.state==='pending')pending=true;
   if(t.state!=='ready')partial=true;
   if(t.network==null||!(t.rate>0))continue;
   total+=t.usd??t.network*t.rate/1e9;
   known++
  }
  if(trades.size&&!known){
   put('goalFees',pending?'Fees pending':'Fees unavailable');
   put('goalDelta','—');
   return
  }
  const delta=Number((gross-total).toFixed(5));
  put('goalFees','Fees $'+total.toFixed(5)+(partial?' partial':''));
  const label=partial?'known fees':'fees';
  put('goalDelta',delta===0?'Even with '+label:
   (delta>0?'+$':'−$')+Math.abs(delta).toFixed(5)+(delta>0?' above ':' below ')+label)
 }
 return {reset,add,round,summary,exportEvents,retry,showCoverage,observePoolFee,coversSale,missing:()=>Array.from(trades.values()).some(t=>t.state==='unavailable'||t.state==='partial')}
})();
if(!simulated&&$('retryFees'))$('retryFees').onclick=feeLedger.retry;
function record(event,reason,extra={}){
 const b=block||{},mark=units?units*price-stake:0;
 return {round:rows.length+1,event,reason,signature:'',ride_swaps:rideTrades,completed_rounds:rows.length,
 ...voteFields(null),recorded_utc:new Date(Date.now()).toISOString(),
 swap_utc:quote?new Date(quote.time).toISOString():'',swap_id:quote?.key||'',round_clock_s:elapsed,wait_s:waiting,peak_at_s:peakAt,peak_net_usd:"",giveback_usd:"",peak_to_sale_s:"",
 window_clock_s:total,round_swaps:roundSwaps,switches,watcher:$('watch').checked,
 phase:phase(),capture_low_usd:'',capture_high_usd:'',high_usd:high,low_usd:low,sample_swaps:evidence?.n??0,
 buy_volume_usd:evidence?.buy??'',sell_volume_usd:evidence?.sell??'',
 velocity_pct_s:evidence?.speed??'',velocity_change:evidence?.acceleration??'',
 reversal_distance_usd:evidence?.back??'',mean_step_usd:evidence?.step??'',
 direction:dir===1?'BUY':'SOL',day_open:opening,quote_usd:price,entry_usd:entry,
 partial_history:partialHistory(),five_min_at_interval_start:blockVolume,interval_size:b.size,interval_count:b.n,
 up:b.up,down:b.down,flat:b.flat,interval_start:b.start,fee_pct:feeRate()*100,
 fees_total:fees,units,cash:cap-stake,open_pnl:mark,balance:cap+mark,
 move_pct:entry?dir*(price-entry)/entry*100:0,
 remaining_s:Math.max(0,300-elapsed),review_at_s:reviewAt,cumulative_net:cap+mark-startingAmount,
 goal_remaining:Math.max(0,startingAmount+earningsGoal-cap-mark),round_net:realized+mark,fill_usd:'',sale_net:'',fee_paid:simulated?0:null,...extra}
}
function observe(...args){journal.push(record(...args))}
function reportStats(){
 let wins=0,losses=0,gain=0,loss=0,sw=0;
 for(const r of rows){sw+=r.sw;if(r.net>0){gain+=r.net;wins++}else if(r.net<0){loss+=r.net;losses++}}
 return {wins,losses,gain,loss,sw,net:gain+loss}
}
function summaryLine(){
 const s=reportStats();
 return (simulated?'':'Gross · ')+s.wins+(s.wins===1?' win ':' wins ')+money(s.gain)+' · '+s.losses+(s.losses===1?' loss ':' losses ')+money(s.loss)+' · Closed '+money(s.net)
}
function snapshot(){
 const events=journal.slice(),stamp=new Date(Date.now()).toISOString();
 if(position)events.push(record('Snapshot',recovering?'Waiting for feed':paused?'Paused':'In progress'));
 return {events:simulated?events:feeLedger.exportEvents(events),stamp}
}
function csvCell(x){
 let s=String(x??'');
 if(typeof x==='string'&&/^\s*[=+@-]/.test(s))s="'"+s;
 return '"'+s.replaceAll('"','""')+'"'
}
function reportCSV(){
 const {events,stamp}=snapshot();
 if(!events.length)return '';
 const metadata={...(simulated?broker.metadata():{}),mint,pool,venue,starting_balance_usd:startingAmount,total_rounds:roundLimit,symbol:coin,started_utc:startedAt,exported_utc:stamp};
 const lines=[Object.keys(metadata).concat(Object.keys(events[0])).join(',')];
 for(const e of events)lines.push(Object.values(metadata).concat(Object.values(e)).map(csvCell).join(','));
 return lines.join('\r\n')
}
function reportHTML(){
 const {events,stamp}=snapshot(),s=reportStats();
 const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
 const table=(headers,data)=>'<table><thead><tr>'+headers.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+data.map(row=>'<tr>'+row.map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
 const detail=events.filter(e=>e.event!=='Vote'&&(e.event!=='Hold'||e.reason.startsWith('5 min')));
 const closed=rows.map((r,i)=>{
  const end=detail.find(e=>e.round===i+1&&e.event==='SELL');
  return [i+1,r.first===1?'BUY':'SOL',clock(end.wait_s),clock(r.t),end.round_swaps,r.sw,pct(end.move_pct),money(end.peak_net_usd),money(end.giveback_usd),end.peak_to_sale_s.toFixed(2)+'s',money(r.net),'$'+end.balance.toFixed(4),...(simulated?[]:[feeLedger.round(i+1).label,end.round_fees_usd!==''?money(r.net-end.round_fees_usd):'—'])]
 });
 const mark=units?units*price-stake:0;
 return '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Window report · '+esc(coin)+'</title>'+
 '<style>body{font:14px/1.45 system-ui;color:#211733;margin:4%;max-width:1100px;overflow-wrap:anywhere}h1,h2{margin-bottom:4px;color:#542a8d}button{float:right;background:#542a8d;color:white;border:0;border-radius:8px;padding:12px;cursor:pointer}table{border-collapse:collapse;font:12px/1.4 system-ui;font-variant-numeric:tabular-nums;width:100%}td,th{border-bottom:1px solid #e1dbea;text-align:right;padding:6px}th{color:#542a8d}tr{break-inside:avoid}h2{break-after:avoid}small{display:block}section{overflow:auto} @media print{button{display:none}body{margin:0;font-size:10pt}section{overflow:visible}table{font-size:8pt}td,th{padding:4px} @page{size:landscape;margin:12mm}}</style>'+
 '<button onclick="window.print()">Print / Save PDF</button><b>THE WINDOW GAME · VBOY ADVANCED · '+(simulated?'SIMULATION · FAKE SOL':'WALLET')+'</b><h1>'+esc(coin)+' · Window report</h1>'+
 '<small>'+esc(venue)+' · Solana · '+(simulated?'Simulator · estimated fills' :'VBoy wallet · gross signal estimates · net deducts Solana and PumpSwap fees at order-time SOL/USD')+' · provider timestamps · '+stamp+'<br>Mint '+esc(mint)+'<br>Pool '+esc(pool)+'</small>'+
 '<h2>'+rows.length+' / '+roundLimit+' closed · '+clock(total)+' in play</h2>'+summaryLine()+
 '<p>Starting balance $'+startingAmount.toFixed(4)+' · Current $'+(cap+mark).toFixed(4)+(simulated?' · Fees $'+fees.toFixed(4):' · '+feeLedger.summary())+' · '+s.sw+' switches in closed rounds · '+goalText(cap+mark-startingAmount)+'</p>'+
 (position?'<p>Round '+(rows.length+1)+' open · '+(dir===1?'BUY':'SOL')+' · '+switches+' switches · Realized '+money(realized)+' · Open '+money(mark)+'</p>':'')+
 '<section>'+table(['Round','Start','Wait','Ride','Swaps','Switches','Move','Peak net','Giveback','Peak to sale',...(simulated?['Net','Balance']:['Gross','Gross balance','Fees','Est. net'])],closed)+'</section>'+
 voteTable(events,table)+
 '<h2>Trade decisions</h2><p>Swap times are UTC. Multiple swaps can share a clock tick. Ride starts at BUY. Peak net estimates the result at the highest observed price before exit fees. Giveback compares that peak with confirmed sale net. Peak to sale measures active time since the first observation of that high.</p>'+
 '<section>'+table(['Round','Swap time','Action','Reason','Buy / sell USD','Speed %/s','Up / down / flat','Count / size','Swap USD','Fill USD',simulated?'Sale net':'Sale gross'],detail.map(e=>[e.round,e.swap_utc.slice(11,19),e.event,e.reason,e.sample_swaps?e.buy_volume_usd.toFixed(2)+' / '+e.sell_volume_usd.toFixed(2):'—',e.sample_swaps?e.velocity_pct_s.toFixed(3):'—',[e.up,e.down,e.flat].join(' / '),e.interval_count+' / '+e.interval_size,fmt(e.quote_usd),e.fill_usd?fmt(e.fill_usd):'—',e.sale_net===''?'—':money(e.sale_net)]))+'</section>'
}
function exportReport(csv){
 const url=URL.createObjectURL(new Blob([csv?reportCSV():reportHTML()],{type:csv?'text/csv;charset=utf-8':'text/html;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;
 if(csv)a.download=(simulated?'Simulation-':'Window-')+mint.slice(0,8)+'-'+Date.now()+'.csv';
 else{a.target='_blank';a.rel='noopener'}
 a.click();setTimeout(()=>URL.revokeObjectURL(url),60000)
}
$('report').onclick=()=>exportReport(false);
$('csv').onclick=()=>exportReport(true);
function reset(){
 if(!simulated)feeLedger.reset();
 chartFills.length=0;
 firstMovePrice=0;
 capturedWindow=null;
 updateCapture();
 broker.clearAllocation();
 recovering=false;
 dir=0;startLeg();
 waiting=peakAt=0;reviewAt=300;journal=[];roundSwaps=0;startedAt='';blockVolume=0;
 units=paid=0;cap=startingAmount;roundInput.value=String(roundLimit);put('roundError','');amountInput.value=String(startingAmount);put('amountError','');rows=[];active=over=position=paused=false;elapsed=total=fees=switches=realized=entry=stake=dir=pick=0;carry=0;block=null;decision="";
 why='';note='Waiting for a live quote and today’s opening price.';render()
}
let recovering=false;
let tape=[],older=[],carry=0,block=null,decision='',gameId=0;
function rememberOlder(swaps){
 const seen=new Map(older.map(q=>[q.key,q]));
 for(const q of swaps)seen.set(q.key,q);
 const all=[...seen.values()].sort((a,b)=>a.time-b.time);
 const from=secondCandles(all).slice(-6)[0]?.t;
 older=all.filter((q,i)=>i>=all.length-captureSize||q.time>=from*1000)
}
// The chart owns the candles. Keep each close's swap index for the Watcher.
let chart=null;
function chartBars(){return chartData().bars}
function chartData(){
 if(!chart||chart.older!==older||chart.tape!==tape){
  const first=tape[0]?.time??Infinity;
  const swaps=older.filter(q=>q.time<first);
  chart={older,tape,swaps,offset:swaps.length,bars:secondCandles(swaps),count:0}
 }
 while(chart.count<tape.length){
  const swap=tape[chart.count++];
  const bars=chart.bars;
  appendCandle(bars,swap,chart.swaps.push(swap)-1);
 }
 return chart
}
function prune(now){
 let i=0;while(i<tape.length&&tape[i].time<=now-300000)i++;
 if(i)rememberOlder(tape.splice(0,i))
}
// Feed health uses the last successful response, independent of trade frequency.
const live=()=>feedConnected;
const canPlay=()=>(!simulated||watching())?!!pool:ready()&&freshTrade();
// Shared by the simulator and wallet. A quiet market does not invalidate the chart.
const freshTrade=()=>!!quote&&quote.time<=feedNow();
const dayOpenReady=()=>opening>0&&dateKey===dayKey(feedNow());
const ready=()=>!!quote&&(watching()?position||chartBars().length>0:tape.length>0&&dayOpenReady());
function setBlock(){
 prune(feedNow());
 blockVolume=tape.length;
 const raw=tape.length+carry,size=Math.max(1,Math.round(raw/20));
 block={start:price,size,up:0,down:0,flat:0,n:0,remainder:raw<20?0:raw-size*20}
}
// Only pre-submission read failures can return the watcher to observation.
// Never replay an order. The next fresh swap must pass the normal decision logic.
function quoteInterrupted(error){
 const reason=error.message||'Quote unavailable';
 if(!position||over||rows.length>=roundLimit||!watching()||
    !/failed to fetch|failed to send a request|networkerror|network request failed|timed? ?out|timeout|feed or wallet unavailable|feed or PIN expired|SOL price unavailable|quote expired|quote service HTTP (429|5\d\d)|wallet or account state changed|wallet state changed|ExceededSlippage|Recent priority fee estimate unavailable|Network fee unavailable/i.test(reason))return false;
 return active
}
function accept(q){
 const m=Math.sign(q.p-quote.p);
 tape.push(q);prune(q.time);quote=q;
 const data=chartData();
 price=data.bars.at(-1).c;
 moves.push(m);moves=moves.slice(-12);series.push(price);series=series.slice(-85);
 if(active&&position){updateCapture(data);onChartUpdate(data,m)}
}
function onChartUpdate(data,m){
 const close=data.bars.at(-1),q=data.swaps[close.last];
 if(q.id<=gameId||!ready())return;
 gameId=q.id;
 advanceClock(Math.min(Date.now(),q.time+feedDelay));
 roundSwaps++;if(riding)rideTrades++;block.n++;block[m>0?'up':m<0?'down':'flat']++;
 watch(data)
}
function call(){return -1}
function fmt(n){return n.toLocaleString('en-US',{useGrouping:false,maximumSignificantDigits:7,minimumSignificantDigits:5})}
function feeRate(){return 0}
// cap is free USD plus the cost basis (including the purchase fee) of any held coin.
// Live round values use signal prices and exclude network fees.
function buy(fill){
 stake=fill.cost;paid=simulated?stake-fill.fee:stake;units=fill.qty;if(simulated)fees+=fill.fee;
}
function sell(fill){
 const net=fill.proceeds-stake;
 cap+=net;if(simulated)fees+=fill.fee;
 units=stake=paid=0;
 return net
}
function begin(){
 roundSwaps=0;if(!startedAt)startedAt=new Date(Date.now()).toISOString();
 const beforeFee=fees;
 waiting=peakAt=0;reviewAt=300;elapsed=0;switches=realized=0;position=true;entry=price;dir=first=call();startLeg();decision='';
 why=dir===1?'Riding '+coin+' from purchase.':'Holding SOL. Waiting to buy '+coin+'.';
 setBlock();
 observe(dir===1?'BUY':'SOL',pick?'Manual open':watching()&&!rows.length?'Start from chart':'Wait for dip',{fill_usd:dir===1?price:'',fee_paid:simulated?fees-beforeFee:null});
 const openBuy=pick===1;pick=0;note='Round '+(rows.length+1)+' opened '+(dir===1?'BUY at $':'in USD at $')+fmt(entry);if(openBuy)enterRide('Manual')
}
function enterRide(reason,vote=null){
 if(!simulated||!active||!position||units||!ready()||!freshTrade())return;
 broker.pressButton(true,reason,vote)
}
function confirmedBuy(reason,fill){

 const mark=price;price=fill.tradePrice;
 const before=fees,signal=evidence,dipLow=capturedWindow?.low??low,dipHigh=capturedWindow?.high??high;
 dir=1;entry=price;elapsed=peakAt=0;reviewAt=300;
 buy(fill);switches++;startLeg();why='Riding '+coin+' from purchase.';
 evidence=signal;
 observe('BUY',reason,{signature:fill.signature,fill_usd:price,fee_paid:simulated?fees-before:null,capture_low_usd:dipLow,capture_high_usd:dipHigh});
 if(!simulated)feeLedger.add(journal.at(-1),fill.solRate);
 evidence=null;decision=reason;setBlock();note='BUY at $'+fmt(price)+' · RIDE';price=mark
}
function stopGame(){
 broker.endRun();
 recovering=false;
 active=position=false;over=true;note=(rows.length===roundLimit?'Window complete':'Balance exhausted')+' · '+rows.filter(r=>r.net>0).length+' profitable rounds · '+rows.reduce((a,r)=>a+r.sw,0)+' switches · '+clock(total)+' · '+money(cap-startingAmount)+' · '+goalText(cap-startingAmount)
}
// Only the paced tape is visible here. The provider queue contains later swaps.
let high=0,low=0,capturing=false,riding=false,evidence=null;
const watching=()=>$('watch').checked;
const phase=()=>dir>0?'RIDE':(capturing?'CAPTURE':'WAIT');
function startLeg(){
 rideTrades=0;
 low=price;high=price;
 if(dir<0&&watching()&&capturedWindow)({low,high}=capturedWindow);
 capturing=false;riding=dir===1;evidence=null
}
const captureSize=25;
function captureCount(){
 return Math.min(captureSize,chartData().swaps.length)
}
function updateCapture(data=chartData()){
 if(!pool||units>0||chartFills.at(-1)?.buy)return;
 if(data.swaps.length<captureSize){capturedWindow=null;return}
 const prices=data.swaps.slice(-captureSize).map(q=>q.p);
 capturedWindow={low:Math.min(...prices),high:Math.max(...prices)}
}
function estimate(last,at,side=dir,edge=side<0?low:high,mark=price){
 const n=Math.min(block.size,Math.floor(last/2));
 if(n<1)return null;
 function sample(end){
  const a=at(end-n),b=at(end);
  let buy=0,sell=0,travel=0;
  for(let i=end-n+1;i<=end;i++){
   const q=at(i);
   buy+=Math.max(0,q.flow||0);sell+=Math.max(0,-q.flow||0);
   travel+=Math.abs(q.p-at(i-1).p)
  }
  return {buy,sell,travel,speed:100*(b.p/a.p-1)/Math.max(1,(b.time-a.time)/1000)}
 }
 const recent=sample(last),prior=sample(last-n);
 const acceleration=recent.speed-sample(last-1).speed,step=(recent.travel+prior.travel)/(2*n);
 const back=(mark-edge)*-side;
 return {n,step,back,buy:recent.buy,sell:recent.sell,speed:recent.speed,acceleration}
}
function watch(data=chartData()){
 const auto=watching(),review=riding&&elapsed>=reviewAt&&block.n>0,full=block.n>=block.size;
 if(review)reviewAt=300*(Math.floor(elapsed/300)+1);
 if(full)carry=block.remainder;
 if(auto&&dir<0){
  low=capturedWindow?.low??price;
  high=capturedWindow?.high??price
 }else{
  if(price>high){high=price;if(riding)peakAt=elapsed}
  if((dir<0&&!capturing)||price<low)low=price
 }
 // Use the chart's rolling swaps for velocity and flow, excluding older candles.
 evidence=dir<0&&auto?null:estimate(data.count-1,i=>data.swaps[data.offset+i]);
 if(!full&&!review)return;
 decision=(review?'5 min review · ':'Interval · ')+phase();
 observe('Hold',(review?'5 min · ':'')+(auto?phase()+' · waiting':'Watcher off'));setBlock()
}
function confirmedSale(reason,vote,fill){
 const mark=price;price=fill.proceeds/units;high=Math.max(high,price);
 const move=(price-entry)/entry,beforeFee=fees,held=units;
 const peakNet=held*high*(1-feeRate())-stake;
 const sale=sell(fill),net=realized+sale;
 observe('SELL',reason+' · '+pct(move*100),{signature:fill.signature,...voteFields(vote),peak_net_usd:peakNet,giveback_usd:Math.max(0,peakNet-sale),peak_to_sale_s:elapsed-peakAt,round_net:net,sale_net:sale,fill_usd:price,fee_paid:simulated?fees-beforeFee:null});
 if(!simulated)feeLedger.add(journal.at(-1),fill.solRate);
 rows.push({first,dir,sw:switches,t:elapsed,net});position=false;riding=false;price=mark;updateCapture();
 if(rows.length===roundLimit||(!simulated&&cap<=0)){stopGame();return}
 const msg='Round '+rows.length+' · '+reason+' · sold at '+pct(move*100)+' in '+clock(elapsed)+' · '+money(net);
 if(!simulated&&active&&watching())startObservedRound();
 else begin();
 note=msg+' · Next '+(dir>0?'BUY':'wait in SOL')
}
function startObservedRound(){
 if(!active||position||!ready()||over)return;
 price=watching()?chartBars().at(-1).c:quote.p;gameId=quote.id;
 if(watching())pick=0;
 begin();
}
$('play').onclick=()=>{
 if(simulated&&broker.busy)return;
 if(active||recovering){advanceClock(Date.now());active=recovering=false;paused=true;observe('Pause','Manual pause');note='Paused. Wallet holdings unchanged.'}
 else if(!simulated&&(over||rows.length>=roundLimit)){
  return vboyWallet.message('Run complete. Press Reset to start again.')
 }
 else if(!simulated&&!canPlay())return vboyWallet.message('Load a pool to play.');
 else if(canPlay()&&!over&&rows.length<roundLimit){
 if(!position){editRounds();if(!validRounds(roundInput.value))return;editAmount();if(parseAmount(amountInput.value)===null)return}
 if(!broker.startRun())return;
 wall=Date.now();gameId=quote?.id??0;active=true;paused=false;
 if(!position)startObservedRound();
 else{setBlock();observe('Resume','Fresh interval');note='Resumed · Watching for the next trade.';if(ready())watch()}
 }
 render()
};
$('reset').onclick=()=>{if((units&&!simulated)||broker.busy)return;if((!position&&!active)||confirm('Reset this window and clear its results?'))reset()};
// Display only seconds with trades. Carry the previous close into each body
// so a single swap shows the price change without adding trades or volume.
function appendCandle(bars,swap,index){
 const t=Math.floor(swap.time/1000),p=swap.p;
 let b=bars.at(-1);
 if(!b||b.t!==t){
  const open=b?.c??p;
  b={t,o:open,h:open,l:open,c:p,volume:0};
  bars.push(b)
 }
 b.h=Math.max(b.h,p);b.l=Math.min(b.l,p);b.c=p;b.last=index;
 b.volume+=Math.abs(swap.flow||0)
}
function secondCandles(swaps){
 const bars=[];
 swaps.forEach((swap,index)=>appendCandle(bars,swap,index));
 return bars
}
// Chart annotations use the existing active-second time axis, never a trading timer.
const chartFills=[];
function markChartFill(buy,price,time){
 if(!(price>0&&Number.isFinite(price)))return;
 const t=Math.floor((time||quote?.time||Date.now())/1000);
 const range=capturedWindow?{high:capturedWindow.high,low:capturedWindow.low}:null;
 chartFills.push({buy,price,t,range});
 if(!buy)updateCapture()
}
function chartAnnotations(visible){
 const first=visible[0].t;
 const fills=[];
 for(let i=chartFills.length-1;i>=0;i--){
  const f=chartFills[i];
  if(f.t<first)continue;
  const j=visible.findIndex(b=>b.t>=f.t);
  const index=j<0?visible.length-1:j===0||visible[j].t===f.t?j:
   j-1+(f.t-visible[j-1].t)/(visible[j].t-visible[j-1].t);
  fills.push({...f,index})
 }
 const prior=fills.find(f=>f.range);
 const range=capturedWindow||prior?.range;
 return {fills,range}
}
let animateChart=0;
function paintWindow(w,h,plot){
 cancelAnimationFrame(animateChart);
 const canvas=$('chartFX'),k=devicePixelRatio||1;
 if(!canvas)return;
 canvas.width=Math.round(w*k);canvas.height=Math.round(h*k);
 if(!plot)return;
 const g=canvas.getContext('2d');g.scale(k,k);
 const {left,right,top,base,X,Y,bands,fills,compact}=plot;
 const gold='#ffd47d',mint='#53ffbd',rose='#ff778d';
 const motion=!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 const pins=fills.map(f=>({...f,x:X(f.index),y:Y(f.price),color:f.buy?mint:rose}));
 const occupied=[];
 const font=compact?9:10;
 function line(x,y,x2,y2,c){
  g.strokeStyle=c;g.beginPath();g.moveTo(x,y);g.lineTo(x2,y2);g.stroke()
 }
 function text(s,x,y,c,size){
  g.fillStyle=c;g.font='bold '+size+'px system-ui,sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(s,x,y)
 }
 function badge(x,y,width,height,bg,stroke){
  const l=x-width/2,r=x+width/2,t=y-height/2,b=y+height/2;
  g.beginPath();g.moveTo(l+6,t);g.lineTo(r,t);g.lineTo(r,b-6);g.lineTo(r-6,b);g.lineTo(l,b);g.lineTo(l,t+6);g.closePath();
  g.fillStyle=bg;g.fill();g.strokeStyle=stroke;g.stroke()
 }
 const seen=new Set();
 for(const pin of pins){
  if(seen.has(pin.buy))continue;
  seen.add(pin.buy);
  const label='$'+fmt(pin.price);
  g.font='bold '+font+'px system-ui,sans-serif';
  const width=Math.ceil(g.measureText(label).width)+16;
  for(const distance of [48,75,101,127]){
   for(const d of pin.buy?[1,-1]:[-1,1]){
    const x=clamp(pin.x,left+width/2+2,right-width/2-2),y=pin.y+d*distance;
    if(y<top+20||y>base+12||occupied.some(b=>Math.abs(x-b.x)<width+6&&Math.abs(y-b.y)<44))continue;
    if(pins.some(p=>Math.abs(p.x-x)<width/2+5&&Math.abs(p.y-y)<25))continue;
    pin.box={x,y,width,label,d};occupied.push(pin.box);break
   }
   if(pin.box)break
  }
 }
 let previous=-100;
 function frame(now){
  if(motion&&(bands.length||pins.length))animateChart=requestAnimationFrame(frame);
  if(now-previous<40)return;
  previous=now;g.clearRect(0,0,w,h);g.save();
  const beat=motion?(Math.sin(now/380)+1)/2:.5;
  g.lineWidth=1.25;
  for(const b of bands){
   g.shadowColor='#ae6bff';g.shadowBlur=4+beat*4;
   g.setLineDash([7,5]);g.lineDashOffset=(b.name==='HIGH'?1:-1)*(now/70%12);
   line(left,b.y,right,b.y,gold);
   g.setLineDash([]);g.shadowBlur=0;
   if(b.label===undefined)continue;
   line(right,b.y,right+7,b.label,gold);
   const x=(w+right+4)/2;
   badge(x,b.label,w-right-10,27,'#302043',gold);
   text(b.name,x,b.label-5,gold,9);text('$'+fmt(b.p),x,b.label+5.5,'#fff0ba',font)
  }
  for(const p of pins){
   const {x,y,color,box}=p;
   const d=box?.d??(p.buy?1:-1);
   if(box){
    const by=box.y+d*(beat-.5)*3;
    line(x,y,box.x,by-d*16,color);
    g.shadowColor=color;g.shadowBlur=4+beat*3;
    badge(box.x,by,box.width,33,p.buy?'#092d29':'#391326',color);
    g.shadowBlur=0;
    text(p.buy?'▲ BUY':'▼ SELL',box.x,by-6,color,11);
    text(box.label,box.x,by+7,'#fff',font)
   }
   g.fillStyle=color;g.beginPath();g.moveTo(x,y+6*d);g.lineTo(x-4,y+13*d);g.lineTo(x+4,y+13*d);g.fill();
   if(box){g.globalAlpha=.45*(1-beat);g.beginPath();g.arc(x,y,6+beat*7,0,Math.PI*2);g.strokeStyle=color;g.stroke();g.globalAlpha=1}
   g.beginPath();g.arc(x,y,3.7,0,Math.PI*2);g.fillStyle='#0b0914';g.fill();g.lineWidth=2;g.strokeStyle=color;g.stroke();g.lineWidth=1.25
  }
  g.restore()
 }
 frame(performance.now())
}
function drawCandles(g,w,h){
 const bg='#090912',grid='#1b1b29',ink='#bfc0cf',muted='#989aaa',up='#23c77b',down='#ff6040';
 g.fillStyle=bg;g.fillRect(0,0,w,h);
 if(w<160||h<120)return paintWindow(w,h,null);
 const compact=w<480;
 g.font=(compact?'10':'11')+'px system-ui, sans-serif';g.textBaseline='middle';
 function label(value,x,y,color=ink,align='left'){
  g.fillStyle=color;g.textAlign=align;g.fillText(value,x,y)
 }
 function rule(x,y,x2,y2,color=grid,dash=[]){
  g.strokeStyle=color;g.lineWidth=1;g.setLineDash(dash);g.beginPath();
  g.moveTo(Math.floor(x)+.5,Math.floor(y)+.5);g.lineTo(Math.floor(x2)+.5,Math.floor(y2)+.5);g.stroke();g.setLineDash([])
 }
 const bars=chartBars(),last=bars.at(-1);
 label('1s',10,15,'#f2f2fc');
 if(!last){
  paintWindow(w,h,null);label('Waiting for swaps…',w/2,h/2,muted,'center');return
 }
 const color=b=>b.c<b.o?down:b.c>b.o?up:muted;
 const value=p=>p<1e-7||p>=1e7?p.toExponential(4):String(Number(p.toPrecision(6)));
 const axis=Math.ceil(Math.max(compact?86:96,g.measureText('$'+value(last.c)).width+22));
 const left=8,right=w-axis,bottom=h-25,top=compact?58:43,base=bottom-Math.round(h*.19);
 // Like a trading chart, space active seconds equally and label their actual times.
 const plot=right-left,capacity=Math.max(5,Math.floor(plot/(compact?7:9)));
 const visible=bars.slice(-Math.floor(capacity*.91));
 const pitch=plot*.91/Math.max(visible.length,4);
 const X=i=>Math.round(left+plot*.91-(visible.length-i-.5)*pitch);
 const aim=dir<0?high:0;
 const levels=position?[entry,aim].filter(p=>p>0):[];
 const {range,fills}=chartAnnotations(visible);
 if(range)levels.push(range.low,range.high);
 for(const fill of fills)levels.push(fill.price);
 const lowPrice=Math.min(...visible.map(b=>b.l),...levels),highPrice=Math.max(...visible.map(b=>b.h),...levels);
 const pad=Math.max(highPrice*.00005,(highPrice-lowPrice)*.1);
 const lo=Math.max(0,lowPrice-pad),hi=highPrice+pad;
 const Y=p=>Math.round(base-(p-lo)/(hi-lo)*(base-top));
 const lastY=Y(last.c),tint=color(last);
 const bands=range?[{y:Y(range.high),name:'HIGH',p:range.high},{y:Y(range.low),name:'LOW',p:range.low}]:[];
 const current={y:lastY};
 const tags=[...bands,current].sort((a,b)=>a.y-b.y);
 let limit=top+14;
 for(const tag of tags){tag.label=Math.max(limit,tag.y);limit=tag.label+30}
 limit=base;
 for(const tag of tags.reverse()){tag.label=Math.min(limit,tag.label);limit=tag.label-30}
 const volume=last.volume.toLocaleString('en-US',{maximumFractionDigits:2});
 const fields=[['O',last.o],['H',last.h],['L',last.l],['C',last.c]];
 const lineWidth=fields.reduce((n,[name,p])=>n+g.measureText(name+' '+value(p)).width+10,0);
 let cursor=36;
 const split=lineWidth>w-36;
 fields.forEach(([name,p],i)=>{
  if(split&&i===2)cursor=36;
  const y=split&&i>=2?30:15;
  label(name,cursor,y);cursor+=g.measureText(name+' ').width;
  label(value(p),cursor,y,tint);cursor+=g.measureText(value(p)).width+10
 });
 label('Volume',10,split?46:31);label('$'+volume,10+g.measureText('Volume  ').width,split?46:31,tint);
 const times=new Intl.DateTimeFormat('en-US',{timeZone:zone,hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
 const stride=Math.max(1,Math.ceil((g.measureText('00:00:00').width+18)/pitch));
 for(let i=visible.length-1;i>=0;i-=stride){
  const x=X(i);rule(x,top,x,bottom);
  if(x>=29)label(times.format(visible[i].t*1000),Math.min(x,right-25),bottom+13,muted,'center')
 }
 const rawStep=(hi-lo)/(compact?4:5),power=10**Math.floor(Math.log10(rawStep));
 const step=[1,2,2.5,5,10].find(n=>n*power>=rawStep)*power;
 for(let tick=Math.ceil(lo/step);tick*step<=hi;tick++){
  const p=tick*step,y=Y(p);rule(left,y,right,y);
  if(tags.every(tag=>Math.abs(y-tag.label)>21))label('$'+value(p),w-6,y,ink,'right')
 }
 rule(right,top,right,bottom);rule(left,bottom,w,bottom);
 if(range){
  const ceiling=Y(range.high),floor=Y(range.low);
  const glow=g.createLinearGradient(0,ceiling,0,Math.max(ceiling+1,floor));
  glow.addColorStop(0,'#b26dff55');glow.addColorStop(.5,'#8a50ef2b');glow.addColorStop(1,'#b26dff55');
  g.fillStyle=glow;g.fillRect(left,ceiling,right-left,Math.max(1,floor-ceiling))
 }
 if(position){if(entry>0)rule(left,Y(entry),right,Y(entry),'#e9be68',[5,4]);if(aim>0)rule(left,Y(aim),right,Y(aim),'#67d8c1',[5,4])}
 const maxVolume=Math.max(...visible.map(b=>b.volume)),width=Math.min(compact?21:31,Math.max(3,2*Math.floor(pitch*.36)+1));
 for(const [i,b] of visible.entries()){
  const x=X(i),a=Y(b.o),z=Y(b.c),fill=color(b),edge=x-Math.floor(width/2);
  if(b.volume>0){
   const size=Math.max(2,Math.round((bottom-base-9)*b.volume/maxVolume));
   g.fillStyle=fill+'66';g.fillRect(edge,bottom-size,width,size)
  }
  g.fillStyle=fill;g.fillRect(x,Y(b.h),1,Y(b.l)-Y(b.h)+1);
  g.fillRect(edge,Math.min(a,z),width,Math.max(2,Math.abs(a-z)))
 }
 rule(left,lastY,right,lastY,tint,[1,3]);
 rule(right,lastY,right+6,current.label,tint);
 g.fillStyle=tint;g.fillRect(right+5,current.label-9,axis-5,18);
 label('$'+value(last.c),w-6,current.label,'#070912','right');
 paintWindow(w,h,{left,right,top,base,X,Y,bands,fills,compact})
}
function graph(id,a,mini){
 const c=$(id),g=c.getContext('2d'),w=c.clientWidth,h=c.clientHeight,k=devicePixelRatio||1;
 c.width=w*k;c.height=h*k;g.scale(k,k);g.font='11px system-ui';
 if(!mini)return drawCandles(g,w,h);
 if(a.length<2){g.fillStyle='#af9cc8';g.fillText('Waiting for pool history…',8,h/2);return}
 let aim=dir<0?high:0,v=[...a];if(!mini&&position){v.push(entry);if(aim>0)v.push(aim)}
 let lo=Math.min(...v),hi=Math.max(...v),pad=Math.max(hi*.00001,(hi-lo)*.1);lo-=pad;hi+=pad;
 let right=w-(mini?6:Math.min(w*.38,93)),X=i=>5+(right-5)*i/(a.length-1),Y=p=>6+(h-14)*(hi-p)/(hi-lo);
 function line(p,s,dashed){g.strokeStyle=s;g.lineWidth=1;g.setLineDash(dashed?[4,4]:[]);g.beginPath();g.moveTo(4,Y(p));g.lineTo(right,Y(p));g.stroke();g.setLineDash([])}
 if(!mini){
 for(let i=0;i<5;i++){let p=lo+(hi-lo)*i/4;line(p,'#332943');g.fillStyle='#a999bd';g.fillText(fmt(p),right+6,Y(p)+4)}
 if(position){line(entry,'#f4cb83',true);if(aim>0)line(aim,'#63efba',true)}
 }else line(opening,'#74608e',true);
 let color=mini?(a.at(-1)>=opening?'#63efba':'#ff8099'):'#bb96ff';
 g.lineWidth=1.9;g.strokeStyle=color;g.beginPath();a.forEach((p,i)=>i?g.lineTo(X(i),Y(p)):g.moveTo(X(i),Y(p)));g.stroke();
 let grad=g.createLinearGradient(0,0,0,h);grad.addColorStop(0,color+'44');grad.addColorStop(1,color+'00');g.fillStyle=grad;g.lineTo(right,h);g.lineTo(5,h);g.fill();
 g.fillStyle=color;g.beginPath();g.arc(right,Y(a.at(-1)),3.5,0,Math.PI*2);g.fill()
}
let firstMovePrice=0;
function goalMove(){
 if(simulated||units>0)return units>0&&entry>0&&price>0?(price-entry)/entry*100:null;
 if(!(price>0))return null;
 if(!firstMovePrice)firstMovePrice=price;
 const reference=chartFills.at(-1)?.price||entry||firstMovePrice;
 return (price-reference)/reference*100
}
function runWatcherGoal(holding,buySecond,run,busy,checking,lastGoalTrade,dispatch,entryMark){
  if(simulated?(busy||checking):!live())return;
  let reason='';
  if(holding){
   const bars=chartBars().slice(-5).filter(b=>b.t>buySecond);
   const red=bars.filter(b=>b.c<b.o).length;
   const green=bars.filter(b=>b.c>b.o).length;
   put('goalCounts',red+' red · '+green+' green');
   const current=bars.at(-1),move=entryMark>0?(price-entryMark)/entryMark*100:goalMove();
   if(!simulated&&!(current&&current.c>current.o&&entryMark>0&&price>entryMark&&feeLedger.coversSale()))reason='';
   else if(move!==null&&move>1.50+1e-12)reason='Goal · LAST MOVE '+pct(move);
   else if(simulated&&red>=4&&current.c<current.o)reason='Goal · four or more red';
   else if(green>=4&&current.c>current.o)reason='Goal · four or more green';
   put('goalSignal',reason?'SELL':'SELL MODE');
   $('goalVoter').className=reason?'lit':''
  }else if($('goalSignal').textContent==='BUY')reason='Goal · red majority';
  if(!reason||!active||!position||!run||!watching()||
     !quote||(!holding&&lastGoalTrade===quote.id)||rows.length>=run.limit)return;
  dispatch(!holding,reason)
 }
function displayGoal(holding){
 const bars=chartBars().slice(-5);
 const red=bars.filter(b=>b.c<b.o).length,green=bars.filter(b=>b.c>b.o).length;
 const current=bars.at(-1);
 const buy=!holding&&bars.length===5&&red>=3&&current.c<current.o;
 $('goalCounts').textContent=bars.length?red+' red · '+green+' green':'';
 $('goalSignal').textContent=buy?'BUY':'';
 $('goalVoter').className=buy?'lit':''
}
function displayTurn(){
 const holding=broker.sellTurn??(units>0||chartFills.at(-1)?.buy);
 // Live BUY uses the same selected-token amount as the Position field.
 displayGoal(simulated ? holding : Number(vboyWallet.balances?.[mint]) !== 0);
 const panel=$('activeTurn'),side=holding?'SELL':'BUY';
 if(panel.dataset.side===side)return;
 panel.dataset.side=side;
 panel.children[0].textContent=side==='SELL'?'🔴 SELL TURN':'🟢 BUY TURN';
 panel.children[1].textContent=side==='SELL'?(simulated?'— Currently holding.':'— Waiting to sell.'):'— Waiting to purchase.'
}
function render(){
 if(simulated)displayTurn();
 amountInput.disabled=!!(active||position||over||rows.length);
 roundInput.disabled=amountInput.disabled;
 $('extend').disabled=over||!validRounds(roundLimit+20);
 const invalidRounds=!roundInput.disabled&&!validRounds(roundInput.value);
 put('timeGoal',invalidRounds?'—':(roundLimit*5).toLocaleString('en-US')+'-minute goal');
 const invalidAmount=!amountInput.disabled&&parseAmount(amountInput.value)===null;
 $('report').disabled=$('csv').disabled=!journal.length;
 put('closedStats',journal.length?summaryLine():'Reports are available after Play. Export before resetting or refreshing.');
 const ok=ready(),n=rows.length,d=position?dir:pick||(ok?call():0),ref=dir<0?high:entry,p=position?dir*(price-ref)/ref:0,f=units?units*price-stake:0,e=cap+f-startingAmount;
 put('status',live()?(simulated?'● Live prices · Fake SOL':'● Solana · Connected'):!mint?'Solana':pool?'Solana · Connecting':'Solana · Mint lookup','tag '+(live()?'g':'y'));
 put('balance',invalidAmount?'—':'$'+(cap+f).toFixed(4));if(simulated||!$('goalFees'))put('goalDelta',goalText(e));else feeLedger.showCoverage(e);put('earned',money(e),'big '+col(e));put('rounds',n+' / '+(invalidRounds?'—':roundLimit));put('wins',rows.filter(r=>r.net>0).length+' profitable');put('total',clock(total));
 put('price',price?'$'+fmt(price):quote?'$'+fmt(quote.p):'—');const move=goalMove();
 put('change',move===null?'—':pct(move),'big '+col(move));
 put('stamp',quote?'Latest swap · '+new Date(quote.time).toLocaleTimeString('en-US',{timeZone:zone})+' ET':'Waiting for a timestamped trade');
 put('open',opening?'Detroit open $'+fmt(opening):'Waiting for Detroit day open');
 put('dayMove',price&&opening?pct((price/opening-1)*100):'—',col(price-opening));put('target',position&&dir<0?'High $'+fmt(high):'');
 put('round',over?'FINISHED':'ROUND '+String(n+1).padStart(2,'0'));
 const chartPhase=watching()&&!pick&&(!position||dir<0)?(chartBars().length?'CAPTURE':'WAIT'):'';
 put('side',over?'COMPLETE':recovering?'FEED GAP':paused?'PAUSED':chartPhase||(active&&!position?'WAIT':watching()&&position&&ok?phase():d?(d===1?'↑ BUY':'↓ SELL'):'—'),'big '+col(d));
 put('reason',over?'Window closed':recovering?note:paused?(simulated?note:'Paused'):chartPhase?(chartPhase==='WAIT'?feedStatus():''):
  active&&!position?feedStatus():position&&watching()?'RIDE · Peak $'+fmt(high):
  position?why:pick?'Manual opening choice':ok?'Choose BUY manually':feedStatus());
 const beforeRide=!over&&!units&&!riding;
 const countBeforeBuy=captureCount();
 put('clockLabel',beforeRide&&watching()?'Capture · trades':beforeRide?'Window clock · starts at BUY':'Window clock');
 put('clock',beforeRide?(watching()?countBeforeBuy+' / '+captureSize:'00:00'):(elapsed>300?'+':'')+clock(Math.abs(300-elapsed)),'big '+(elapsed>300?'r':'y'));
 put('progress',position?pct(p*100):'—',col(p));
 $('bar').style.cssText='width:'+Math.min(100,Math.abs(p)*100)+'%;background:'+(p<0?'#ff8099':'#63efba');
 put('stake',units?fmt(units)+' '+coin:'0 '+coin);

 put('goalLabel',dir<0&&position?'Dip from high':'Price change from entry');
 put('banked',money(cap-startingAmount),col(cap-startingAmount));put('float',money(f),col(f));put('realized',money(realized),col(realized));
 let net=over&&rows.length===roundLimit?rows.at(-1).net:realized+f;put('net',money(net),col(net));
 $('play').disabled=simulated&&(invalidRounds||invalidAmount||over||(!active&&!recovering&&!canPlay()));
 put('play',active||recovering?'Ⅱ Pause':paused?'▶ Resume':'▶ Play');
 put('mode',!ok?feedStatus():'Individual '+coin+'/USD trades · '+(simulated?'Fake SOL':'Wallet')+' · '+broker.mode()+'.');
 $('moves').innerHTML=Array.from({length:12},(_,i)=>{let m=moves[i];return '<span class="tile '+(m?col(m):'')+'">'+(m?m>0?'↑':'↓':m===0?'–':'·')+'</span>'}).join('');
 const b=block||{up:0,down:0,flat:0,n:0,size:0};
 put('rolling',tail||quote?tape.length.toLocaleString():'—');
 put('historyWarning',partialHistory()?'Feed gap · Only received swaps count toward the interval.':'');
 put('ratio',quote?(tape.length/20).toFixed(2):'—');
 put('interval',block?b.n+' / '+b.size:'—');
 put('counts',b.up+' ↑   '+b.down+' ↓   '+b.flat+' flat');
 put('against',block&&!over?'Interval change '+pct(dir*(price-b.start)/entry*100):'Waiting for an interval');
 put('decision',position&&watching()&&evidence?
  'Last '+evidence.n+' swaps · Buy $'+evidence.buy.toFixed(2)+' · Sell $'+evidence.sell.toFixed(2)+' · '+pct(evidence.speed)+'/s':
  decision||'Each trade counts, including unchanged prices.');
 $('intervalbar').style.width=(b.size?100*b.n/b.size:0)+'%';
 put('switches',switches+' switches this round');
 // Keep the progress grid bounded even for very long sessions.
 const firstSlot=Math.max(0,Math.min(n-10,roundLimit-20));
 $('slots').innerHTML=Array.from({length:Math.min(20,roundLimit)},(_,offset)=>{const i=firstSlot+offset;let r=rows[i];return '<div class="tile '+(r?col(r.net):i===n?'v':'')+'">'+(r&&!simulated?(i+1)+' '+(r.net>0?'✓':'×')+'<small>'+feeLedger.round(i+1).label+'</small>':r?r.net>0?'✓':'×':i+1)+'</div>'}).join('');
 put('complete',n+' / '+roundLimit+' complete');put('fast',rows.filter(r=>r.t<=300).length+' rides within five minutes');
 $('earnbar').style.width=Math.min(100,Math.max(0,e/earningsGoal*100))+'%';put('fees',simulated?'Fees $'+fees.toFixed(4):feeLedger.summary());
 if(!simulated&&$('retryFees'))$('retryFees').hidden=!feeLedger.missing();
 put('note',over||recovering?note:!ok||active&&!position?feedStatus():!active&&!position&&!pick?'Ready. Press Play to start the watcher or choose your opening move.':note);
 $('hist').innerHTML=rows.slice().reverse().map((r,i)=>{const fee=simulated?null:feeLedger.round(n-i);return '<tr><td>'+(n-i)+'</td><td>'+(r.first<0?'SOL':side(r.first))+'</td><td>'+'SELL'+'</td><td>'+r.sw+'</td><td>'+clock(r.t)+'</td><td class="'+col(r.net)+'">'+money(r.net)+'</td>'+(fee?'<td>'+fee.label+'</td><td>'+(fee.usd!=null?money(r.net-fee.usd):'—')+'</td>':'')+'</tr>'}).join('')||'<tr><td colspan="'+(simulated?6:8)+'">No completed rounds yet</td></tr>';
 broker.render();graph('chart',series,false);graph('day',price?[...daily,price]:daily,true)
}
let wall=Date.now();
function advanceClock(at){
 if(!active||at<=wall)return;
 const seconds=(at-wall)/1000;
 if(units>0)elapsed+=seconds;else waiting+=seconds;
 total+=seconds;wall=at
}
function update(){
 let now=Date.now();drain();if(simulated||!quote)refreshMarketCap();
 startObservedRound();
 advanceClock(now);
 if(!historyBusy&&(now-historyStamp>300000||dateKey!==dayKey(feedNow()))&&now-lastHistoryTry>12000){lastHistoryTry=now;historyData()}
 render()
}
let lastHistoryTry=Date.now();
function bootWindow(){
 broker.init();
 marketSetup();reset()
 setInterval(update,1000);window.addEventListener('resize',render)
}
bootWindow();
