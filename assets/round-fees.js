// Dedicated reporting worker. No wallet access, polling, or trading callbacks.
'use strict';
const amm='pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA';
const wrappedSOL='So11111111111111111111111111111111111111112';
function keyBytes(key){
 let n=0n,bytes='';
 for(const c of key)n=58n*n+BigInt('123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'.indexOf(c));
 for(let i=0;i<32;i++){bytes=String.fromCharCode(Number(n&255n))+bytes;n>>=8n}
 return bytes
}
function readFees(tx,{signature,owner,pool,side,rate,mint}){
 const meta=tx?.meta,keys=tx?.transaction?.message?.accountKeys;
 if(!meta||meta.err||tx.transaction.signatures[0]!==signature||keys[0]!==owner||
    !Number.isSafeInteger(meta.fee)||!(rate>0))throw Error('Unverified transaction');
 const balances=[...meta.preTokenBalances,...meta.postTokenBalances];
 if(!balances.some(b=>b.owner===pool&&b.mint===wrappedSOL))throw Error('Unsupported pool');
 const target=keyBytes(pool),user=keyBytes(owner),stack=[];
 let swap=0n,count=0;
 for(const line of meta.logMessages){
  if(line.startsWith('Log truncated')||/^Program \w+ failed:/.test(line))throw Error('Incomplete logs');
  if(/^Program \w+ invoke /.test(line)){stack.push(line.split(' ')[1]);continue}
  if(/^Program \w+ success/.test(line)){stack.pop();continue}
  if(stack.at(-1)!==amm||!line.startsWith('Program data: '))continue;
  const raw=atob(line.slice(14));
  if(raw.length<248)continue;
  const view=new DataView(Uint8Array.from(raw,c=>c.charCodeAt(0)).buffer);
  const id=view.getBigUint64(0),buy=id===0x67f4521f2cf57777n;
  if(!buy&&id!==0x3e2f370aa503dc2an)continue;
  if(raw.slice(120,152)!==target||raw.slice(152,184)!==user||buy!==(side==='BUY'))throw Error('Unexpected route');
  // PumpSwap BuyEvent / SellEvent. The user quote account can be temporary.
  const quoteKey=raw.slice(216,248);
  const quote=balances.find(b=>keyBytes(keys[b.accountIndex])===quoteKey);
  if(quote?quote.mint!==wrappedSOL:!balances.some(b=>b.mint===mint&&keyBytes(keys[b.accountIndex])===raw.slice(184,216)))
   throw Error('Unknown quote');
  // Raw pool quote vs user quote includes LP, protocol and creator charges once.
  const poolAmount=view.getBigUint64(64,true),userAmount=view.getBigUint64(112,true);
  const difference=buy?userAmount-poolAmount:poolAmount-userAmount;
  if(difference<0n)throw Error('Invalid fee');
  swap+=difference;count++
 }
 if(stack.length||!count||swap>BigInt(Number.MAX_SAFE_INTEGER-meta.fee))throw Error('Incomplete fees');
 return {network:meta.fee,swap:Number(swap),usd:(meta.fee+Number(swap))*rate/1e9}
}
self.onmessage=async({data})=>{
 const {signature}=data;
 try{
  const response=await fetch('https://solana-rpc.publicnode.com',{
   method:'POST',headers:{'Content-Type':'application/json'},priority:'low',signal:AbortSignal.timeout(12000),
   body:JSON.stringify({jsonrpc:'2.0',id:1,method:'getTransaction',params:[signature,
    {commitment:'confirmed',encoding:'json',maxSupportedTransactionVersion:1}]})
  });
  if(!response.ok)throw Error('RPC unavailable');
  const {result,error}=await response.json();
  if(error||!result?.meta)throw Error('Transaction data missing');
  result.transaction.message.accountKeys.push(...(result.meta.loadedAddresses?.writable||[]),...(result.meta.loadedAddresses?.readonly||[]));
  self.postMessage({signature,...readFees(result,data)})
 }catch(e){self.postMessage({signature,unavailable:true,reason:e.message})}
};
