// Snapshot and read-only quote handoff to a separate, same-origin tab. No wallet credentials or order objects.
(()=>{
 const link=$('practice');
 function prepare(){
  const key=crypto.randomUUID();
  const channel=new BroadcastChannel('vba-snapshot-'+key);
  const wallet=broker.copyState();
  const copy=structuredClone({
   mint,wallet,at:Date.now(),active,paused,recovering,inFlight:broker.busy,watch:watching(),
   usd:amountInput.value,sol:$('solAmount').value,rounds:roundInput.value,
   fields:Object.fromEntries(['selection','pairName','poolInfo','footPair','market','range'].map(id=>[id,$(id).textContent])),
   logo:$('logo').getAttribute('src'),history:wallet?Array.from($('walletLog').children,a=>a.textContent):[],
   state:{coin,pool,leg,venue,feedNote,historyNote,poolLiquidity,quote,opening,dateKey,series,daily,moves,price,delta,historyStamp,queue,tail,collectionStart,seq,lastSuccess,segments,roundLimit,startingAmount,units,paid,cap,rows,over,position,elapsed,total,fees,switches,realized,first,entry,stake,dir,why,note,pick,reviewAt,waiting,peakAt,rideTrades,lastVote,journal,roundSwaps,startedAt,blockVolume,tape,synced,carry,block,decision,gameId,high,low,capturing,riding,evidence}
  });
  link.href='window-game/?mint='+encodeURIComponent(mint)+'#'+key;
  const timer=setTimeout(()=>channel.close(),30000);
  let joined=false,quoting=false;
  channel.onmessage=async e=>{
   const msg=e.data;
   if(msg==='ready'&&!joined){
    clearTimeout(timer);joined=true;
    copy.waitHistory=!!wallet&&!copy.history.length;
    channel.postMessage(copy);
    if(copy.waitHistory){
     const records=await broker.copyHistory().catch(()=>['History unavailable']);
     channel.postMessage({records})
    }
    return
   }
   if(joined&&msg?.type==='swaps'&&typeof msg.id==='string'){
    const reply={type:'swaps',id:msg.id};
    channel.postMessage({...reply,pending:true});
    try{reply.rows=pool&&pool===msg.pool?await readSwaps():null}
    catch(e){reply.error=e.message}
    channel.postMessage(reply);
    return
   }
   if(!joined||!wallet||msg?.type!=='quote'||typeof msg.id!=='string'||quoting)return;
   quoting=true;
   try{
    const quote=await broker.simulationQuote(msg.side,msg.mint,msg.amount);
    channel.postMessage({id:msg.id,quote})
   }catch(e){channel.postMessage({id:msg.id,error:e.message})}
   finally{quoting=false}
  }
 }
 link.addEventListener('click',prepare);
 link.addEventListener('auxclick',e=>{if(e.button===1)prepare()});
})();
