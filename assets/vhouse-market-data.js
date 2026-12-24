// Advanced uses SOL for funding. The loaded mint selects the other side.
(()=>{
"use strict";
const assets=[{symbol:"SOL",native:true,mint:"So11111111111111111111111111111111111111112"}];
const num=v=>v===null||v===undefined||v===""||!Number.isFinite(Number(v))?null:Number(v);
function selectPair(pairs,asset){
 return pairs.filter(p=>p?.chainId==="solana"&&p.baseToken?.address===asset.mint&&num(p.priceUsd)>0&&p.pairAddress)
 .sort((a,b)=>(num(b.liquidity?.usd)??0)-(num(a.liquidity?.usd)??0))[0]||null;
}

async function fetchPair(a){
 const response=await fetch("https://api.dexscreener.com/token-pairs/v1/solana/"+a.mint,{signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw Error("HTTP "+response.status);
 const pairs=await response.json();
 if(!Array.isArray(pairs))throw Error("Invalid market response");
 return selectPair(pairs,a);
}
async function solPrice(){return num((await fetchPair(assets[0]))?.priceUsd)}
window.VHouseMarketData={assets,solPrice};
})();
