import {useEffect,useState} from 'react'
import {Plus,RefreshCw,Archive} from 'lucide-react'
import {supabase} from '../../../supabase'
import DcaBitcoinPanel from './DcaBitcoinPanel'
import AssuranceVieImport from './AssuranceVieImport'
import AssuranceViePanel from './AssuranceViePanel'
import PEAPanel from './PEAPanel'
type A={id:string;nom:string;type_actif:string;compte_id:string;code_isin?:string|null;secteur?:string|null;zone_geographique?:string|null}
type V={id:string;actif_id:string;date_valorisation:string;valeur_totale:number;prix_unitaire?:number|null;quantite:number|null;version?:number}
export default function InvestmentsPage({foyerId,userId,accounts}:{foyerId:string;userId:string;accounts:{id:string;nom:string;typeCode?:string;owners?:{nom:string;quote_part:number}[]}[]}){
 const [tab,setTab]=useState('placements'),[assets,setAssets]=useState<A[]>([]),[sourceFilter,setSourceFilter]=useState('all'),[vals,setVals]=useState<V[]>([]),[err,setErr]=useState(''),[show,setShow]=useState(false),[selected,setSelected]=useState(''),[busy,setBusy]=useState(false),[cryptoBusy,setCryptoBusy]=useState(false),[expandedCrypto,setExpandedCrypto]=useState<string|null>(null),[collapsedAccounts,setCollapsedAccounts]=useState<string[]>([]),[selectedCryptoMonth,setSelectedCryptoMonth]=useState('')
 const [f,setF]=useState({nom:'',compte_id:'',date:new Date().toISOString().slice(0,10),valeur:'',quantite:''})
 async function load(){if(!supabase)return;const [a,v]=await Promise.all([supabase.from('actifs').select('id,nom,type_actif,compte_id,code_isin,secteur,zone_geographique').eq('foyer_id',foyerId).is('archived_at',null).order('nom'),supabase.from('valorisations').select('id,actif_id,date_valorisation,valeur_totale,prix_unitaire,quantite,version').eq('foyer_id',foyerId).eq('est_courante',true).order('date_valorisation',{ascending:false})]);if(a.error)setErr(a.error.message);else setAssets(a.data??[]);if(v.error)setErr(v.error.message);else setVals(v.data??[])}
 useEffect(()=>{void load()},[foyerId])
 const accountMap=new Map(accounts.map(a=>[a.id,a])); if(tab==='av-pierre'||tab==='av-marion'){const holder=tab==='av-pierre'?'Pierre':'Marion';const av=accounts.find(a=>a.nom.toLowerCase().includes(holder.toLowerCase())&&a.typeCode==='assurance_vie');return av?<AssuranceViePanel foyerId={foyerId} userId={userId} account={av} accounts={accounts} onTabChange={setTab}/>:<div className="module-page"><div className="error-box">Compte assurance-vie {holder} introuvable.</div></div>} if(tab==='pea-pierre'||tab==='pea-marion'){const holder=tab==='pea-pierre'?'Pierre':'Marion';const pea=accounts.find(a=>a.nom.toLowerCase().includes(holder.toLowerCase())&&a.typeCode==='pea');return pea?<PEAPanel foyerId={foyerId} userId={userId} account={pea} onTabChange={setTab}/>:<div className="module-page"><div className="error-box">Compte PEA {holder} introuvable.</div></div>} const list=assets.filter(a=>{const code=accountMap.get(a.compte_id)?.typeCode;if(code==='bien_immobilier'||code==='pret_immobilier'||code==='assurance_vie')return false;if(tab==='dca'||tab==='analyse')return false;return tab==='crypto'?a.type_actif==='crypto':a.type_actif!=='crypto'}).filter(a=>sourceFilter==='all'||a.compte_id===sourceFilter)
 const cryptoKey=(name:string)=>{const n=name.toLowerCase().replace(/[^a-z0-9]/g,'');if(/^(btc|bitcoin|xbt|bitcoinbtc)$/.test(n)||n.includes('bitcoin'))return 'Bitcoin';if(/^(eth|ethereum|weth|ethereumeth)$/.test(n)||n.includes('ethereum'))return 'Ethereum';if(['ada','cardano'].includes(n))return 'Cardano';if(/^(sol|solana|solanasol)$/.test(n)||n.includes('solana'))return 'Solana';if(['xrp','ripple'].includes(n))return 'XRP';if(['bnb','binancecoin'].includes(n))return 'BNB';if(n==='doge'||n==='dogecoin')return 'Dogecoin';if(n==='pepe')return 'Pepe';if(n==='eur'||n==='euro')return 'Euro';return name.trim()}
 const cryptoAssetsForMetrics=assets.filter(a=>a.type_actif==='crypto')
 const cryptoAvailableMonths=Array.from(new Set(vals.filter(v=>cryptoAssetsForMetrics.some(a=>a.id===v.actif_id)).map(v=>v.date_valorisation.slice(0,7)))).sort()
 const cryptoLatestMonth=cryptoAvailableMonths[cryptoAvailableMonths.length-1]||new Date().toISOString().slice(0,7)
 const cryptoDisplayMonth=selectedCryptoMonth&&cryptoAvailableMonths.includes(selectedCryptoMonth)?selectedCryptoMonth:cryptoLatestMonth
 const cryptoMonthLabel=new Intl.DateTimeFormat('fr-FR',{month:'long',year:'numeric'}).format(new Date(Number(cryptoDisplayMonth.slice(0,4)),Number(cryptoDisplayMonth.slice(5,7))-1,1))
 const cryptoCurrent=cryptoAssetsForMetrics.map(asset=>({asset,valuation:vals.find(v=>v.actif_id===asset.id&&v.date_valorisation.slice(0,7)===cryptoDisplayMonth)})).filter(x=>x.valuation)
 const cryptoTotalValue=cryptoCurrent.reduce((sum,x)=>sum+Number(x.valuation?.valeur_totale||0),0)
 const cryptoLatestDate=cryptoCurrent.map(x=>x.valuation!.date_valorisation).sort().slice(-1)[0]
 const [cryptoYear,cryptoMonthNumber]=cryptoDisplayMonth.split('-').map(Number)
 const cryptoPreviousDate=new Date(cryptoYear,cryptoMonthNumber-1,0)
 const cryptoPreviousMonthEnd=cryptoPreviousDate.getFullYear()+'-'+String(cryptoPreviousDate.getMonth()+1).padStart(2,'0')+'-'+String(cryptoPreviousDate.getDate()).padStart(2,'0')
 const cryptoMonthlyStats=cryptoAssetsForMetrics.reduce((stats,a)=>{
  const current=cryptoCurrent.find(x=>x.asset.id===a.id)?.valuation
  const previous=vals.filter(v=>v.actif_id===a.id&&v.date_valorisation<=cryptoPreviousMonthEnd).sort((x,y)=>y.date_valorisation.localeCompare(x.date_valorisation))[0]
  if(!current||!previous)return stats
  stats.gain+=Number(current.valeur_totale||0)-Number(previous.valeur_totale||0)
  stats.count++
  return stats
 },{gain:0,count:0})
 const cryptoMonthlyGain=cryptoMonthlyStats.gain
 function changeCryptoMonth(delta:number){const index=cryptoAvailableMonths.indexOf(cryptoDisplayMonth),next=cryptoAvailableMonths[index+delta];if(next)setSelectedCryptoMonth(next)}
 const cryptoGroups=tab==='crypto'?Object.entries(assets.filter(a=>a.type_actif==='crypto').reduce((m,a)=>{const key=cryptoKey(a.nom);(m[key]??=[]).push(a);return m},{} as Record<string,A[]>)).map(([name,items])=>({name,items,value:items.reduce((sum,a)=>sum+Number(cryptoCurrent.find(x=>x.asset.id===a.id)?.valuation?.valeur_totale||0),0),quantity:items.reduce((sum,a)=>sum+Number(cryptoCurrent.find(x=>x.asset.id===a.id)?.valuation?.quantite||0),0)})):[]
 async function refreshCryptoPrices(){
  if(!supabase)return
  setCryptoBusy(true);setErr('')
  try{
   const cryptoAssets=assets.filter(a=>a.type_actif==='crypto')
   if(!cryptoAssets.length)throw new Error('Aucun crypto-actif à mettre à jour.')
   const coinIds:Record<string,string>={
    Bitcoin:'bitcoin',Ethereum:'ethereum',Cardano:'cardano',Solana:'solana',XRP:'ripple',BNB:'binancecoin',
    Dogecoin:'dogecoin',Pepe:'pepe',Litecoin:'litecoin',Polkadot:'polkadot',Chainlink:'chainlink',
    Avalanche:'avalanche-2',Polygon:'polygon-ecosystem-token',Tron:'tron',Stellar:'stellar',
    Cosmos:'cosmos',Uniswap:'uniswap',Toncoin:'the-open-network',NEAR:'near',Aptos:'aptos',
    Arbitrum:'arbitrum',Optimism:'optimism',Sui:'sui',ShibaInu:'shiba-inu',
    BitcoinCash:'bitcoin-cash',Monero:'monero',Filecoin:'filecoin',Render:'render-token',
    Aave:'aave',Maker:'maker',InternetComputer:'internet-computer',Algorand:'algorand',
    Hedera:'hedera-hashgraph',VeChain:'vechain',Kaspa:'kaspa',Injective:'injective-protocol',
    EthereumClassic:'ethereum-classic',Tether:'tether',USDcoin:'usd-coin',Dai:'dai',
    EuroCoin:'euro-coin',FirstDigitalUSD:'first-digital-usd'
   }
   const aliases:Record<string,string>={
    BTC:'Bitcoin',XBT:'Bitcoin',ETH:'Ethereum',ADA:'Cardano',SOL:'Solana',XRP:'XRP',BNB:'BNB',
    DOGE:'Dogecoin',LTC:'Litecoin',DOT:'Polkadot',LINK:'Chainlink',AVAX:'Avalanche',
    MATIC:'Polygon',POL:'Polygon',TRX:'Tron',XLM:'Stellar',ATOM:'Cosmos',UNI:'Uniswap',
    TON:'Toncoin',NEAR:'NEAR',APT:'Aptos',ARB:'Arbitrum',OP:'Optimism',SUI:'Sui',
    SHIB:'ShibaInu',BCH:'BitcoinCash',XMR:'Monero',FIL:'Filecoin',RENDER:'Render',
    AAVE:'Aave',MKR:'Maker',ICP:'InternetComputer',ALGO:'Algorand',HBAR:'Hedera',
    VET:'VeChain',KAS:'Kaspa',INJ:'Injective',ETC:'EthereumClassic',USDT:'Tether',
    USDC:'USDcoin',DAI:'Dai',EURC:'EuroCoin',FDUSD:'FirstDigitalUSD'
   }
   const resolved=new Map<string,string>()
   const unresolved:string[]=[]
   for(const asset of cryptoAssets){
    const normalized=asset.nom.toLowerCase().replace(/[^a-z0-9]/g,'')
    const key=cryptoKey(asset.nom)
    const canonical=aliases[normalized.toUpperCase()]||key
    const id=coinIds[canonical]
    if(id)resolved.set(asset.id,id)
    else unresolved.push(asset.nom)
   }
   const searchFailures:string[]=[]
   for(const name of [...new Set(unresolved)]){
    try{
     const response=await fetch('https://api.coingecko.com/api/v3/search?query='+encodeURIComponent(name))
     if(!response.ok){searchFailures.push(name+' (HTTP '+response.status+')');continue}
     const result=await response.json() as {coins?:{id:string;name:string;symbol:string}[]}
     const normalized=name.toLowerCase().replace(/[^a-z0-9]/g,'')
     const match=(result.coins??[]).find(x=>x.symbol.toLowerCase().replace(/[^a-z0-9]/g,'')===normalized)
       ||(result.coins??[]).find(x=>x.name.toLowerCase().replace(/[^a-z0-9]/g,'')===normalized)
     if(match)for(const asset of cryptoAssets.filter(x=>x.nom===name))resolved.set(asset.id,match.id)
     else searchFailures.push(name+' (non reconnu)')
    }catch{searchFailures.push(name+' (recherche impossible)')}
   }
   const ids=[...new Set(resolved.values())]
   if(!ids.length)throw new Error('Aucun crypto-actif reconnu par CoinGecko. Vérifie le nom des actifs.')
   const response=await fetch('https://api.coingecko.com/api/v3/simple/price?ids='+encodeURIComponent(ids.join(','))+'&vs_currencies=eur')
   if(!response.ok)throw new Error('Le fournisseur de cours crypto est indisponible (HTTP '+response.status+').'+(response.status===429?' CoinGecko limite temporairement les appels ; attends une minute avant de réessayer.':''))
   const prices=await response.json() as Record<string,{eur?:number}>
   const now=new Date(),today=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0')
   let updated=0
   const unavailable:string[]=[]
   for(const asset of cryptoAssets){
    const apiId=resolved.get(asset.id),price=apiId?Number(prices[apiId]?.eur):0
    if(!price){unavailable.push(asset.nom);continue}
    const previous=vals.find(v=>v.actif_id===asset.id)
    const quantity=Number(previous?.quantite)||0
    if(!quantity){unavailable.push(asset.nom+' (quantité manquante)');continue}
    const {error}=await supabase.from('valorisations').insert({
     foyer_id:foyerId,actif_id:asset.id,date_valorisation:today,quantite:quantity,prix_unitaire:price,
     valeur_totale:quantity*price,origine:'cours_marche',version:(previous?.version??0)+1,
     valorisation_precedente_id:previous?.id??null,created_by:userId
    })
    if(error)throw error
    updated++
   }
   await load()
   if(!updated)throw new Error('Aucun cours n’a été enregistré. Actifs sans cours ou quantité : '+(unavailable.join(', ')||'aucun actif éligible')+'.')
   const skipped=[...searchFailures,...unavailable]
   if(skipped.length)setErr(updated+' crypto-actif(s) mis à jour. Actifs ignorés : '+skipped.join(', ')+'.')
   else setErr('')
  }catch(e){setErr(e instanceof Error?e.message:'Erreur de mise à jour des cours')}
  finally{setCryptoBusy(false)}
 }
 async function save(e:React.FormEvent){e.preventDefault();if(!supabase)return;setBusy(true);try{let id=selected;if(!id){const {data,error}=await supabase.from('actifs').insert({foyer_id:foyerId,compte_id:f.compte_id,nom:f.nom,type_actif:(tab==='crypto'||tab==='dca')?'crypto':'autre',unite_quantite:'unite',created_by:userId}).select('id').single();if(error)throw error;id=data.id}const {data:p,error:pe}=await supabase.from('valorisations').select('id,version').eq('actif_id',id).eq('date_valorisation',f.date).eq('est_courante',true).maybeSingle();if(pe)throw pe;const {error}=await supabase.from('valorisations').insert({foyer_id:foyerId,actif_id:id,date_valorisation:f.date,valeur_totale:Number(f.valeur),quantite:f.quantite===''?null:Number(f.quantite),origine:'manuelle',version:(p?.version??0)+1,valorisation_precedente_id:p?.id??null,created_by:userId});if(error)throw error;setShow(false);setSelected('');await load()}catch(e){setErr(e instanceof Error?e.message:'Erreur de sauvegarde')}finally{setBusy(false)}}
 async function archive(id:string){if(!supabase||!confirm('Archiver cet actif et conserver son historique ?'))return;const {error}=await supabase.from('actifs').update({archived_at:new Date().toISOString(),est_actif:false}).eq('id',id);if(error)setErr(error.message);else void load()}
  if(tab==='import-av') return <div className="module-page"><div className="page-heading"><div><span className="eyebrow">ÉPARGNE & INVESTISSEMENTS</span><h1>Import assurance-vie</h1><p className="muted">Importer un relevé de supports en conservant les valorisations historiques.</p></div></div><div className="tab-strip">{['placements','dca','crypto','av-pierre','av-marion','pea-pierre','pea-marion','analyse','import-av'].map(t=><button key={t} className={tab===t?'selected':''} onClick={()=>setTab(t)}>{t==='dca'?'DCA':t==='crypto'?'Crypto':t==='analyse'?'Analyse':t==='import-av'?'Import AV':t==='import-av'?'Import AV':t==='av-pierre'?'AV Pierre':t==='av-marion'?'AV Marion':t==='pea-pierre'?'PEA Pierre':t==='pea-marion'?'PEA Marion':'Placements'}</button>)}</div><AssuranceVieImport foyerId={foyerId} userId={userId} accounts={accounts}/></div>
 if(tab==='analyse'){
    const analysed=assets.filter(a=>{const code=accountMap.get(a.compte_id)?.typeCode;if(code==='bien_immobilier'||code==='pret_immobilier')return false;return sourceFilter==='all'||a.compte_id===sourceFilter}).map(a=>({...a,value:Number(vals.find(v=>v.actif_id===a.id)?.valeur_totale)||0,isinCountry:(a.code_isin??'').slice(0,2)}))
    const group=(key:(a:typeof analysed[number])=>string)=>{const m=new Map<string,number>();for(const a of analysed){const k=key(a)||'Non renseigné';m.set(k,(m.get(k)||0)+a.value)}return [...m.entries()].sort((a,b)=>b[1]-a[1])}
    const country=(p:string)=>({US:'États-Unis',FR:'France',DE:'Allemagne',NL:'Pays-Bas',IE:'Irlande',LU:'Luxembourg',GB:'Royaume-Uni',CH:'Suisse',JP:'Japon',CA:'Canada',ES:'Espagne',IT:'Italie',BE:'Belgique',SE:'Suède',DK:'Danemark',NO:'Norvège',FI:'Finlande',AU:'Australie'}[p]|| (p?'Autre ('+p+')':'Non renseigné'))
    const sectorRows=group(a=>a.secteur||'Non renseigné'),geoRows=group(a=>a.zone_geographique||country(a.isinCountry))
    const total=analysed.reduce((s,a)=>s+a.value,0)
    const updateMeta=async(id:string,field:'secteur'|'zone_geographique',value:string)=>{const {error}=await supabase!.from('actifs').update({[field]:value||null}).eq('id',id);if(error)setErr(error.message);else setAssets(old=>old.map(a=>a.id===id?{...a,[field]:value||null}:a))}
    const bar=(title:string,rows:[string,number][]) => <div className="exposure-panel"><h3>{title}</h3>{rows.map(([name,value])=><div className="exposure-row" key={name}><span>{name}</span><div className="exposure-track"><i style={{width:(total?value/total*100:0)+'%'}}/></div><b>{total?(value/total*100).toFixed(1):'0.0'}%</b></div>)}</div>
    return <div className="module-page"><div className="page-heading"><div><span className="eyebrow">ÉPARGNE & INVESTISSEMENTS</span><h1>Analyse des placements</h1><p className="muted">Exposition par secteur, zone géographique et enveloppe de détention.</p></div></div><div className="tab-strip">{['placements','dca','crypto','av-pierre','av-marion','pea-pierre','pea-marion','analyse','import-av'].map(t=><button key={t} className={tab===t?'selected':''} onClick={()=>setTab(t)}>{t==='dca'?'DCA':t==='crypto'?'Crypto':t==='analyse'?'Analyse':t==='import-av'?'Import AV':t==='import-av'?'Import AV':t==='av-pierre'?'AV Pierre':t==='av-marion'?'AV Marion':t==='pea-pierre'?'PEA Pierre':t==='pea-marion'?'PEA Marion':'Placements'}</button>)}</div><section className="surface"><div className="operations-toolbar"><label>Source / enveloppe<select value={sourceFilter} onChange={e=>setSourceFilter(e.target.value)}><option value="all">Toutes les sources</option>{accounts.filter(a=>analysed.some(x=>x.compte_id===a.id)).map(a=><option key={a.id} value={a.id}>{a.nom}</option>)}</select></label><strong>Valeur analysée : {new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(total)}</strong></div><div className="module-form-grid">{bar('Exposition sectorielle',sectorRows)}{bar('Exposition géographique',geoRows)}</div><h3>Classification des supports</h3><p className="muted">Classification alimentée à partir des fiches de fonds disponibles ; les expositions non publiées restent indiquées comme non renseignées.</p><div className="operation-list">{analysed.map(a=><article className="operation-row" key={a.id}><div className="operation-main"><b>{a.nom}</b><small>{accountMap.get(a.compte_id)?.nom??'Source inconnue'} · {a.code_isin??'Sans ISIN'}</small><div className="module-form-grid"><label>Secteur<select value={a.secteur??''} onChange={e=>void updateMeta(a.id,'secteur',e.target.value)}>{a.secteur&&<option value={a.secteur}>{a.secteur}</option>}<option value="">Non renseigné</option>{['Technologie','Finance','Santé','Industrie','Énergie','Consommation','Immobilier','Télécommunications','Matériaux','Services publics','Obligations','Diversifié','Autre'].map(x=><option key={x}>{x}</option>)}</select></label><label>Zone géographique<select value={a.zone_geographique??''} onChange={e=>void updateMeta(a.id,'zone_geographique',e.target.value)}>{a.zone_geographique&&<option value={a.zone_geographique}>{a.zone_geographique}</option>}<option value="">Automatique via ISIN</option>{['France','Europe','Amérique du Nord','Asie-Pacifique','Marchés émergents','Monde','Autre'].map(x=><option key={x}>{x}</option>)}</select></label></div></div><strong>{new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(a.value)}</strong></article>)}</div></section></div>
  }
 if(tab==='crypto') return <div className="module-page"><div className="page-heading"><div><span className="eyebrow">ÉPARGNE & INVESTISSEMENTS</span><h1>Crypto-actifs</h1><p className="muted">Actifs regroupés par crypto, avec détail par plateforme et compte de conservation.</p></div><button className="primary-action" onClick={()=>void refreshCryptoPrices()} disabled={cryptoBusy}>{cryptoBusy?'Mise à jour…':'Mettre à jour les cours'}</button></div>{err&&<div className="error-box">{err}</div>}<div className="tab-strip">{['placements','dca','crypto','av-pierre','av-marion','pea-pierre','pea-marion','analyse'].map(t=><button key={t} className={tab===t?'selected':''} onClick={()=>setTab(t)}>{t==='dca'?'DCA':t==='crypto'?'Crypto':t==='analyse'?'Analyse':t==='import-av'?'Import AV':t==='av-pierre'?'AV Pierre':t==='av-marion'?'AV Marion':t==='pea-pierre'?'PEA Pierre':t==='pea-marion'?'PEA Marion':'Placements'}</button>)}</div><div className="operations-month-navigation"><button type="button" className="icon-btn" aria-label="Mois précédent" disabled={cryptoAvailableMonths.indexOf(cryptoDisplayMonth)<=0} onClick={()=>changeCryptoMonth(-1)}>‹</button><strong>{cryptoMonthLabel}</strong><button type="button" className="icon-btn" aria-label="Mois suivant" disabled={cryptoAvailableMonths.indexOf(cryptoDisplayMonth)>=cryptoAvailableMonths.length-1} onClick={()=>changeCryptoMonth(1)}>›</button></div><section className="metrics-grid"><article className="metric-card"><span className="metric-label">Montant total du patrimoine</span><strong className="metric-value">{new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(cryptoTotalValue)}</strong><small>{cryptoLatestDate?'Valorisation du '+new Date(cryptoLatestDate+'T12:00:00').toLocaleDateString('fr-FR'):'Aucune valorisation pour ce mois'}</small></article><article className="metric-card"><span className="metric-label">+/− value mensuelle</span><strong className={'metric-value '+(cryptoMonthlyGain>=0?'positive':'negative')}>{cryptoMonthlyStats.count?(cryptoMonthlyGain>=0?'+':'')+new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(cryptoMonthlyGain):'—'}</strong><small>{cryptoMonthlyStats.count?'Écart sur '+cryptoMonthlyStats.count+' crypto-actif(s) valorisé(s) le mois précédent':'Pas de valorisation du mois précédent disponible'}</small></article></section><section className="surface"><div className="operation-list">{cryptoGroups.map(g=><div key={g.name} className="crypto-group"><button className="crypto-group-head" onClick={()=>setExpandedCrypto(expandedCrypto===g.name?null:g.name)}><span><b>{g.name}</b><small>{g.items.length} source(s) · {g.items.map(a=>a.nom).join(', ')}</small></span><strong>{new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(g.value)}</strong><small>{g.quantity.toLocaleString('fr-FR',{maximumFractionDigits:8})} unités</small><span>{expandedCrypto===g.name?'−':'+'}</span></button>{expandedCrypto===g.name&&g.items.map(a=><div className="crypto-source-row" key={a.id}><span>{accountMap.get(a.compte_id)?.nom??'Source inconnue'} · {a.nom}</span><strong>{new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(Number(vals.find(v=>v.actif_id===a.id)?.valeur_totale||0))}</strong><button className="text-action" onClick={()=>{setSelected(a.id);const v=vals.find(x=>x.actif_id===a.id);setF({...f,nom:a.nom,compte_id:a.compte_id,valeur:String(v?.valeur_totale??''),quantite:v?.quantite==null?'':String(v.quantite)});setShow(true)}}>Valoriser</button></div>)}</div>)}{!cryptoGroups.length&&<div className="empty-state">Aucun crypto-actif enregistré.</div>}</div></section>{show&&<div className="modal-backdrop" onClick={()=>setShow(false)}><form className="modal-card" onClick={e=>e.stopPropagation()} onSubmit={save}><h2>Valoriser le crypto-actif</h2><label>Date</label><input type="date" required value={f.date} onChange={e=>setF({...f,date:e.target.value})}/><label>Valeur totale (€)</label><input type="number" step="0.01" min="0" required value={f.valeur} onChange={e=>setF({...f,valeur:e.target.value})}/><label>Quantité détenue</label><input type="number" step="0.00000001" min="0" value={f.quantite} onChange={e=>setF({...f,quantite:e.target.value})}/><div className="modal-actions"><button type="button" className="secondary-action" onClick={()=>setShow(false)}>Annuler</button><button className="primary-action" disabled={busy}>Enregistrer</button></div></form></div>}</div>
 if(tab==='dca') return <DcaBitcoinPanel foyerId={foyerId} userId={userId} accounts={accounts} onTabChange={setTab}/>
 return <div className="module-page"><div className="page-heading"><div><span className="eyebrow">ÉPARGNE & INVESTISSEMENTS</span><h1>Placements</h1><p className="muted">Valorisations datées et suivi de vos supports.</p></div><button className="primary-action" onClick={()=>{setSelected('');setF({...f,compte_id:accounts.find(a=>!['bien_immobilier','pret_immobilier'].includes(a.typeCode??''))?.id??'',date:new Date().toISOString().slice(0,10)});setShow(true)}}><Plus size={16}/> Ajouter</button></div><div className="tab-strip">{['placements','dca','crypto','av-pierre','av-marion','pea-pierre','pea-marion','analyse'].map(t=><button key={t} className={tab===t?'selected':''} onClick={()=>setTab(t)}>{t==='dca'?'DCA':t==='crypto'?'Crypto':t==='analyse'?'Analyse':t==='import-av'?'Import AV':t==='av-pierre'?'AV Pierre':t==='av-marion'?'AV Marion':t==='pea-pierre'?'PEA Pierre':t==='pea-marion'?'PEA Marion':'Placements'}</button>)}</div>{err&&<div className="error-box">{err}</div>}<section className="surface"><div className="surface-heading"><div><h2>Supports de placement</h2><p>{list.length} actif(s)</p></div><div className="operations-toolbar"><label>Source / enveloppe<select value={sourceFilter} onChange={e=>setSourceFilter(e.target.value)}><option value="all">Toutes les sources</option>{accounts.filter(a=>assets.some(x=>x.compte_id===a.id&&x.type_actif!=='crypto')).map(a=><option key={a.id} value={a.id}>{a.nom}</option>)}</select></label><button className="secondary-action" onClick={()=>void load()}><RefreshCw size={14}/> Actualiser</button></div></div>{Object.entries(list.reduce((groups,a)=>{(groups[a.compte_id]??=[]).push(a);return groups},{} as Record<string,A[]>)).map(([source,sourceAssets])=><div className="investment-source-group" key={source}><button type="button" className="investment-account-toggle" aria-expanded={!collapsedAccounts.includes(source)} onClick={()=>setCollapsedAccounts(old=>old.includes(source)?old.filter(x=>x!==source):[...old,source])}><b>{accountMap.get(source)?.nom??'Source inconnue'}</b><small>{sourceAssets.length} support(s) · {new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(sourceAssets.reduce((sum,a)=>sum+Number(vals.find(v=>v.actif_id===a.id)?.valeur_totale||0),0))}</small><span>{collapsedAccounts.includes(source)?'+':'−'}</span></button>{!collapsedAccounts.includes(source)&&sourceAssets.map(a=>{const v=vals.find(x=>x.actif_id===a.id);return <div className="data-card" key={a.id}><div><b>{a.nom}</b><small>{v?.date_valorisation??'Non valorisé'}{v?.quantite!=null?' · Qté '+v.quantite:''}{a.code_isin?' · '+a.code_isin:''}</small></div><strong>{v?new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(Number(v.valeur_totale)):'—'}</strong><button className="text-action" onClick={()=>{setSelected(a.id);setF({...f,nom:a.nom,compte_id:a.compte_id,valeur:String(v?.valeur_totale??''),quantite:v?.quantite==null?'':String(v.quantite)});setShow(true)}}>Valoriser</button><button className="icon-btn" onClick={()=>void archive(a.id)} title="Archiver"><Archive size={14}/></button></div>})}</div>)}{!list.length&&<div className="empty-state">Aucun actif dans cette rubrique. Ajoutez votre premier support.</div>}</section>{show&&<div className="modal-backdrop" onClick={()=>setShow(false)}><form className="modal-card" onClick={e=>e.stopPropagation()} onSubmit={save}><h2>{selected?'Nouvelle valorisation':'Nouvel actif'}</h2>{!selected&&<><label>Nom</label><input required value={f.nom} onChange={e=>setF({...f,nom:e.target.value})}/><label>Compte</label><select required value={f.compte_id} onChange={e=>setF({...f,compte_id:e.target.value})}><option value="">Choisir</option>{accounts.filter(a=>!['bien_immobilier','pret_immobilier'].includes(a.typeCode??'')).map(a=><option key={a.id} value={a.id}>{a.nom}</option>)}</select></>}<label>Date</label><input type="date" required value={f.date} onChange={e=>setF({...f,date:e.target.value})}/><label>Valeur totale (€)</label><input type="number" step="0.01" required value={f.valeur} onChange={e=>setF({...f,valeur:e.target.value})}/><label>Quantité</label><input type="number" step="0.00000001" value={f.quantite} onChange={e=>setF({...f,quantite:e.target.value})}/><div className="modal-actions"><button type="button" className="secondary-action" onClick={()=>setShow(false)}>Annuler</button><button className="primary-action" disabled={busy}>Enregistrer</button></div></form></div>}</div>
}
