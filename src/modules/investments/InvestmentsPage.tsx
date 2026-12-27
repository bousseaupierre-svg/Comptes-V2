import {useEffect,useState} from 'react'
import type {ReactNode} from 'react'
import {Plus,RefreshCw,Archive,FileUp} from 'lucide-react'
import * as pdfjsLib from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {supabase} from '../../../supabase'
import DcaBitcoinPanel from './DcaBitcoinPanel'
import AssuranceVieImport from './AssuranceVieImport'
import PEACsvImport from './PEACsvImport'
import AssuranceViePanel from './AssuranceViePanel'
import PEAPanel from './PEAPanel'
type A={id:string;nom:string;type_actif:string;compte_id:string;code_isin?:string|null;secteur?:string|null;zone_geographique?:string|null;archived_at?:string|null}
type V={id:string;actif_id:string;date_valorisation:string;valeur_totale:number;prix_unitaire?:number|null;quantite:number|null;version?:number;created_at?:string}
type F={date_operation:string;montant:number;libelle:string;compte_id:string;categorie_id:string}

pdfjsLib.GlobalWorkerOptions.workerSrc=pdfWorker
function parseFrenchNumber(value:string){return Number(value.replace(/\./g,'').replace(',','.'))}
function TradeRepublicPanel({foyerId,userId,account,accounts,assets,historyVals,onImported,navigation}:{foyerId:string;userId:string;account:{id:string;nom:string;owners?:{nom:string;quote_part:number}[]};accounts:{id:string;nom:string;typeCode?:string;owners?:{nom:string;quote_part:number}[]}[];assets:A[];historyVals:V[];onImported:()=>Promise<void>;navigation:ReactNode}) {
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState(''),[selectedMonth,setSelectedMonth]=useState(''),[cashTransfers,setCashTransfers]=useState<{date_operation:string;montant:number;libelle:string}[]>([])
 const accountAssets=assets.filter(a=>a.compte_id===account.id)
 const assetIds=new Set(accountAssets.map(a=>a.id))
 const availableMonths=Array.from(new Set(historyVals.filter(v=>assetIds.has(v.actif_id)).map(v=>v.date_valorisation.slice(0,7)))).sort()
 const latestMonth=availableMonths[availableMonths.length-1]||new Date().toISOString().slice(0,7)
 const displayMonth=selectedMonth&&availableMonths.includes(selectedMonth)?selectedMonth:latestMonth
 const monthLabel=new Intl.DateTimeFormat('fr-FR',{month:'long',year:'numeric'}).format(new Date(Number(displayMonth.slice(0,4)),Number(displayMonth.slice(5,7))-1,1))
 const monthEnd=displayMonth+'-31'
 const previousMonthEnd=(()=>{const [y,m]=displayMonth.split('-').map(Number);const d=new Date(y,m-1,0);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')})()
 const snapshotAt=(end:string)=>{const chosen=new Map<string,V>();for(const v of historyVals){if(!assetIds.has(v.actif_id)||v.date_valorisation>end)continue;const old=chosen.get(v.actif_id);if(!old||v.date_valorisation>old.date_valorisation||(v.date_valorisation===old.date_valorisation&&(Number(v.version||0)>Number(old.version||0)||(v.version===old.version&&(v.created_at||'')>(old.created_at||'')))))chosen.set(v.actif_id,v)}return chosen}
 const currentSnapshot=snapshotAt(monthEnd),previousSnapshot=snapshotAt(previousMonthEnd)
 const portfolio=accountAssets.map(asset=>({asset,valuation:currentSnapshot.get(asset.id)})).filter(x=>x.valuation)
 const securities=portfolio.filter(x=>x.asset.nom!=='Espèces')
 const cash=portfolio.filter(x=>x.asset.nom==='Espèces')
 const securitiesTotal=securities.reduce((sum,x)=>sum+Number(x.valuation?.valeur_totale||0),0)
 const cashTotal=cash.reduce((sum,x)=>sum+Number(x.valuation?.valeur_totale||0),0)
 const totalValue=securitiesTotal+cashTotal
 const previousTotal=accountAssets.reduce((sum,a)=>sum+Number(previousSnapshot.get(a.id)?.valeur_totale||0),0)
 const monthStart=displayMonth+'-01'
 const monthlyExternalFlow=-cashTransfers.filter(t=>t.date_operation>=monthStart&&t.date_operation<=monthEnd).reduce((sum,t)=>sum+Number(t.montant||0),0)
 const monthlyChange=previousSnapshot.size?totalValue-previousTotal-monthlyExternalFlow:null
 const fmt=(n:number)=>new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(n)
 function changeMonth(delta:number){const index=availableMonths.indexOf(displayMonth),next=availableMonths[index+delta];if(next)setSelectedMonth(next)}
 useEffect(()=>{if(!supabase)return;let active=true;void(async()=>{const ownerNames=(account.owners??[]).filter(o=>o.quote_part>0).map(o=>o.nom);const payerIds=accounts.filter(a=>a.typeCode==='compte_courant'&&a.owners?.some(o=>o.quote_part>0&&ownerNames.includes(o.nom))).map(a=>a.id);if(!payerIds.length){setCashTransfers([]);return}const cats=await supabase.from('categories').select('id').eq('foyer_id',foyerId).eq('nom','TradeRepu');if(cats.error)throw cats.error;if(!cats.data?.length){setCashTransfers([]);return}const tx=await supabase.from('transactions').select('date_operation,montant,libelle').eq('foyer_id',foyerId).in('compte_id',payerIds).in('categorie_id',cats.data.map(c=>c.id)).is('archived_at',null);if(tx.error)throw tx.error;if(active)setCashTransfers((tx.data??[]).map(t=>({date_operation:t.date_operation,montant:Number(t.montant||0),libelle:t.libelle||''})))})().catch(e=>{if(active)setError(e instanceof Error?e.message:String(e))});return()=>{active=false}},[foyerId,account.id,accounts])
 async function importPdf(file:File){
  if(!supabase)return
  setBusy(true);setError('');setMessage('')
  try{
   const pdf=await pdfjsLib.getDocument({data:new Uint8Array(await file.arrayBuffer())}).promise
   const lines:string[]=[]
   for(let pageNo=1;pageNo<=pdf.numPages;pageNo++){
    const page=await pdf.getPage(pageNo),content=await page.getTextContent()
    for(const item of content.items){if('str' in item&&item.str.trim())lines.push(item.str.trim())}
   }
   const normalized=lines.join(' ').replace(/\s+/g,' ')
   const dateMatch=normalized.match(/(?:au|DATE)\s+(\d{2})[./](\d{2})[./](\d{4})/i)
   if(!dateMatch)throw new Error('Date du relevé introuvable dans le PDF.')
   const date=dateMatch[3]+'-'+dateMatch[2]+'-'+dateMatch[1]
   const parsed:any[]=[]
   for(let i=0;i<lines.length;i++){
    const q=lines[i].match(/^([\d.,]+)\s+Pièces$/i)
    if(!q)continue
    const name=lines[i+1]||''
    let isin='',isinIndex=-1
    for(let j=i+1;j<Math.min(lines.length,i+12);j++){const m=lines[j].match(/ISIN:\s*([A-Z0-9]+)/i);if(m){isin=m[1];isinIndex=j;break}}
    if(!isin)continue
    const numeric:string[]=[]
    for(let j=isinIndex+1;j<Math.min(lines.length,isinIndex+8);j++){
     if(/^\d{2}[./]\d{2}[./]\d{4}$/.test(lines[j]))continue
     if(/^[\d.,]+$/.test(lines[j]))numeric.push(lines[j])
     if(lines[j+1]&&/^[\d.,]+\s+Pièces$/i.test(lines[j+1]))break
    }
    if(numeric.length<2)continue
    parsed.push({nom:name,quantite:parseFrenchNumber(q[1]),prix:parseFrenchNumber(numeric[0]),valeur:parseFrenchNumber(numeric[numeric.length-1]),isin})
   }
   const cashMatch=normalized.match(/Compte courant\s+([\d.,]+)\s*EUR/i)
   const securitiesTotalMatch=normalized.match(/PORTEFEUILLE\s+VALEUR EN EUR\s+Compte-Titres\s+([\d.,]+)/i)
   const statementTotalMatch=normalized.match(/TOTAL\s+([\d.,]+)\s*EUR/i)
   const positionsMatch=normalized.match(/NOMBRE DE POSITIONS\s*:\s*(\d+)/i)
   if(!parsed.length||(positionsMatch&&parsed.length!==Number(positionsMatch[1])))throw new Error('Le nombre de positions détectées ('+parsed.length+') ne correspond pas au relevé. Aucun changement enregistré.')
   const titres=parsed.reduce((sum,x)=>sum+x.valeur,0)
   if(!securitiesTotalMatch||Math.abs(titres-parseFrenchNumber(securitiesTotalMatch[1]))>0.03)throw new Error('La somme des titres ne correspond pas au total Compte-Titres du relevé. Import annulé.')
   if(!cashMatch)throw new Error('Le montant des espèces est introuvable. Import annulé.')
   const cash=parseFrenchNumber(cashMatch[1])
   if(statementTotalMatch&&Math.abs(titres+cash-parseFrenchNumber(statementTotalMatch[1]))>0.03)throw new Error('Le total titres + espèces ne correspond pas au total du relevé. Import annulé.')
   const countries:Record<string,string>={US:'États-Unis',NL:'Pays-Bas',IE:'Irlande',LU:'Luxembourg'}
   const knownSectors:Record<string,string>={US2358511028:'Santé',US8825081040:'Technologie / semi-conducteurs',US5398301094:'Industrie / défense',NL0010273215:'Technologie / semi-conducteurs',LU2182388749:'Obligations souveraines',US1667641005:'Énergie',US74144T1088:'Finance / gestion d’actifs',US0298991011:'Services aux collectivités',US22160K1051:'Biens de consommation courante',US4781601046:'Santé',US7561091049:'Immobilier coté',US69608A1088:'Technologie / logiciels',US65339F1012:'Services aux collectivités',IE00B53SZB19:'Actions diversifiées',US57636Q1040:'Finance / paiements',IE00B5BMR087:'Actions diversifiées',IE00BZCQB185:'Actions diversifiées',US7134481081:'Biens de consommation courante',US0231351067:'Consommation discrétionnaire / e-commerce',US7443201022:'Finance / assurance'}
   for(const row of parsed){
    const type=['LU2182388749','IE00B53SZB19','IE00B5BMR087','IE00BZCQB185'].includes(row.isin)?'etf':'action'
    const {data:existing,error:lookupError}=await supabase.from('actifs').select('id').eq('foyer_id',foyerId).eq('compte_id',account.id).eq('code_isin',row.isin).maybeSingle()
    if(lookupError)throw lookupError
    let assetId=existing?.id
    const meta={nom:row.nom,code_isin:row.isin,type_actif:type,secteur:knownSectors[row.isin]||null,zone_geographique:countries[row.isin.slice(0,2)]||'Non renseigné',devise_cotation:'EUR',archived_at:null,est_actif:true}
    if(assetId){const {error}=await supabase.from('actifs').update(meta).eq('id',assetId);if(error)throw error}
    else {const {data,error}=await supabase.from('actifs').insert({...meta,foyer_id:foyerId,compte_id:account.id,unite_quantite:'unite',created_by:userId}).select('id').single();if(error)throw error;assetId=data.id}
    const {data:previous,error:previousError}=await supabase.from('valorisations').select('id,version').eq('actif_id',assetId).eq('date_valorisation',date).eq('est_courante',true).order('version',{ascending:false}).limit(1)
    if(previousError)throw previousError
    const old=previous?.[0]
    const {error:archiveError}=await supabase.from('valorisations').update({est_courante:false}).eq('actif_id',assetId).eq('date_valorisation',date).eq('est_courante',true)
    if(archiveError)throw archiveError
    const {error:insertError}=await supabase.from('valorisations').insert({foyer_id:foyerId,actif_id:assetId,date_valorisation:date,quantite:row.quantite,prix_unitaire:row.prix,valeur_totale:row.valeur,origine:'import',version:(old?.version??0)+1,est_courante:true,valorisation_precedente_id:old?.id??null,commentaire:'Import du relevé Trade Republic',created_by:userId,taux_change_eur:1})
    if(insertError)throw insertError
   }
   const {data:cashRows,error:cashLookupError}=await supabase.from('actifs').select('id').eq('foyer_id',foyerId).eq('compte_id',account.id).eq('nom','Espèces').limit(1)
   if(cashLookupError)throw cashLookupError
   let cashId=cashRows?.[0]?.id
   if(cashId){const {error}=await supabase.from('actifs').update({archived_at:null,est_actif:true,type_actif:'autre',secteur:'Liquidités',zone_geographique:'France'}).eq('id',cashId);if(error)throw error}
   else {const {data,error}=await supabase.from('actifs').insert({foyer_id:foyerId,compte_id:account.id,nom:'Espèces',type_actif:'autre',unite_quantite:'EUR',secteur:'Liquidités',zone_geographique:'France',created_by:userId}).select('id').single();if(error)throw error;cashId=data.id}
   const {data:cashPrevious,error:cashPrevError}=await supabase.from('valorisations').select('id,version').eq('actif_id',cashId).eq('date_valorisation',date).eq('est_courante',true).order('version',{ascending:false}).limit(1)
   if(cashPrevError)throw cashPrevError
   const cashOld=cashPrevious?.[0]
   const {error:cashArchiveError}=await supabase.from('valorisations').update({est_courante:false}).eq('actif_id',cashId).eq('date_valorisation',date).eq('est_courante',true)
   if(cashArchiveError)throw cashArchiveError
   const {error:cashInsertError}=await supabase.from('valorisations').insert({foyer_id:foyerId,actif_id:cashId,date_valorisation:date,quantite:cash,prix_unitaire:1,valeur_totale:cash,origine:'import',version:(cashOld?.version??0)+1,est_courante:true,valorisation_precedente_id:cashOld?.id??null,commentaire:'Espèces Trade Republic',created_by:userId,taux_change_eur:1})
   if(cashInsertError)throw cashInsertError
   await onImported()
   setMessage('Relevé du '+date.split('-').reverse().join('/')+' importé : '+parsed.length+' titres ('+titres.toFixed(2)+' €) + '+cash.toFixed(2)+' € d’espèces = '+(titres+cash).toFixed(2)+' €.')
  }catch(e){const detail=e&&typeof e==='object'&&'message' in e?String((e as {message:unknown}).message):e instanceof Error?e.message:String(e);setError('Import Trade Republic impossible : '+(detail||'cause inconnue'))}
  finally{setBusy(false)}
 }
 return <div className="module-page"><div className="page-heading"><div><span className="eyebrow">ÉPARGNE & INVESTISSEMENTS</span><h1>Trade Republic</h1></div><label className="primary-action file-import-button"><FileUp size={16}/> Importer un relevé PDF<input type="file" accept="application/pdf,.pdf" disabled={busy} onChange={e=>{const file=e.target.files?.[0];if(file)void importPdf(file);e.currentTarget.value=''}}/></label></div>{navigation}<div className="operations-month-navigation"><button type="button" className="icon-btn" aria-label="Mois précédent" disabled={availableMonths.indexOf(displayMonth)<=0} onClick={()=>changeMonth(-1)}>‹</button><strong>{monthLabel}</strong><button type="button" className="icon-btn" aria-label="Mois suivant" disabled={availableMonths.indexOf(displayMonth)<0||availableMonths.indexOf(displayMonth)>=availableMonths.length-1} onClick={()=>changeMonth(1)}>›</button></div>{busy&&<div className="notice-box">Lecture et import du relevé en cours…</div>}{error&&<div className="error-box">{error}</div>}{message&&<div className="notice-box">{message}</div>}<p className="muted"></p><section className="metrics-grid"><article className="metric-card"><span className="metric-label">Portefeuille titres</span><strong className="metric-value">{fmt(securitiesTotal)}</strong><small>{securities.length} positions</small></article><article className="metric-card"><span className="metric-label">Espèces</span><strong className="metric-value">{fmt(cashTotal)}</strong><small>Liquidités du compte</small></article><article className="metric-card"><span className="metric-label">Montant du patrimoine</span><strong className="metric-value">{fmt(totalValue)}</strong><small>Valorisation au mois sélectionné</small></article><article className="metric-card"><span className="metric-label">+/− value mensuelle</span><strong className={'metric-value '+(monthlyChange===null?'':monthlyChange>=0?'positive':'negative')}>{monthlyChange===null?'—':(monthlyChange>=0?'+':'')+fmt(monthlyChange)}</strong><small>{monthlyChange===null?'Pas de valorisation du mois précédent': 'Performance après neutralisation des versements et retraits'}</small></article></section><section className="surface"><div className="surface-heading"><div><h2>Détail du portefeuille</h2><p>{portfolio.length} ligne(s) · titres et espèces séparés</p></div></div><div className="operation-list">{portfolio.sort((a,b)=>a.asset.nom==='Espèces'?1:b.asset.nom==='Espèces'?-1:a.asset.nom.localeCompare(b.asset.nom,'fr')).map(x=><article className="operation-row" key={x.asset.id}><div className="operation-main"><b>{x.asset.nom}</b><small>{x.asset.code_isin??'Liquidités'} · {x.valuation?.date_valorisation??'Date inconnue'}{x.valuation?.quantite!=null?' · '+Number(x.valuation.quantite).toLocaleString('fr-FR',{maximumFractionDigits:8})+' unités':''}</small></div><strong>{fmt(Number(x.valuation?.valeur_totale||0))}</strong></article>)}</div></section></div>
}

export default function InvestmentsPage({foyerId,userId,accounts,onAccountsUpdated}:{foyerId:string;userId:string;accounts:{id:string;nom:string;typeCode?:string;owners?:{nom:string;quote_part:number}[]}[];onAccountsUpdated?:()=>void}){
 const [tab,setTab]=useState('analyse'),[importKind,setImportKind]=useState<'av'|'pea'>('av'),[importAccountId,setImportAccountId]=useState(''),[assets,setAssets]=useState<A[]>([]),[cryptoHistoryAssets,setCryptoHistoryAssets]=useState<A[]>([]),[cryptoHistory,setCryptoHistory]=useState<V[]>([]),[historyAssets,setHistoryAssets]=useState<A[]>([]),[historyVals,setHistoryVals]=useState<V[]>([]),[analysisSource,setAnalysisSource]=useState('global'),[sourceFilter,setSourceFilter]=useState('all'),[vals,setVals]=useState<V[]>([]),[flowTransactions,setFlowTransactions]=useState<F[]>([]),[flowCategoryNames,setFlowCategoryNames]=useState<Record<string,string>>({}),[err,setErr]=useState(''),[show,setShow]=useState(false),[selected,setSelected]=useState(''),[busy,setBusy]=useState(false),[cryptoBusy,setCryptoBusy]=useState(false),[expandedCrypto,setExpandedCrypto]=useState<string|null>(null),[collapsedAccounts,setCollapsedAccounts]=useState<string[]>(()=>accounts.map(a=>a.id)),[selectedCryptoMonth,setSelectedCryptoMonth]=useState(''),[selectedPortfolioMonth,setSelectedPortfolioMonth]=useState('')
 const [f,setF]=useState({nom:'',compte_id:'',date:new Date().toISOString().slice(0,10),valeur:'',quantite:''})
 const tradeAccount=accounts.find(a=>a.typeCode==='plateforme_investissement'&&a.nom.toLowerCase().includes('trade republic'))
 async function load(){if(!supabase)return;const [a,v,ha,allA,hv,fc]=await Promise.all([supabase.from('actifs').select('id,nom,type_actif,compte_id,code_isin,secteur,zone_geographique,archived_at').eq('foyer_id',foyerId).is('archived_at',null).order('nom'),supabase.from('valorisations').select('id,actif_id,date_valorisation,valeur_totale,prix_unitaire,quantite,version').eq('foyer_id',foyerId).eq('est_courante',true).order('date_valorisation',{ascending:false}),supabase.from('actifs').select('id,nom,type_actif,compte_id,code_isin,secteur,zone_geographique,archived_at').eq('foyer_id',foyerId).eq('type_actif','crypto').order('nom'),supabase.from('actifs').select('id,nom,type_actif,compte_id,code_isin,secteur,zone_geographique,archived_at').eq('foyer_id',foyerId).order('nom'),supabase.from('valorisations').select('id,actif_id,date_valorisation,valeur_totale,prix_unitaire,quantite,version,created_at').eq('foyer_id',foyerId).eq('est_courante',true).order('date_valorisation',{ascending:true}).limit(6000),supabase.from('categories').select('id,nom').eq('foyer_id',foyerId).in('nom',['Achat crypto','DCA-Crypto','Trade Republic','TradeRepu','Assurance vie','PEA','Alimentation PEA'])]);if(a.error)setErr(a.error.message);else setAssets(a.data??[]);if(v.error)setErr(v.error.message);else setVals(v.data??[]);if(allA.error)setErr(allA.error.message);else setHistoryAssets((allA.data??[]) as A[]);if(hv.error)setErr(hv.error.message);else setHistoryVals((hv.data??[]) as V[]);if(fc.error)setErr(fc.error.message);else{const cats=fc.data??[];setFlowCategoryNames(Object.fromEntries(cats.map(c=>[c.id,c.nom])));if(cats.length){const tx=await supabase.from('transactions').select('date_operation,montant,libelle,compte_id,categorie_id').eq('foyer_id',foyerId).in('categorie_id',cats.map(c=>c.id)).is('archived_at',null).order('date_operation',{ascending:true}).limit(3000);if(tx.error)setErr(tx.error.message);else setFlowTransactions((tx.data??[]).map(t=>({...t,montant:Number(t.montant||0),libelle:t.libelle||''})) as F[])}else setFlowTransactions([])}if(ha.error){setErr(ha.error.message);return}const cryptoAssets=(ha.data??[]) as A[];setCryptoHistoryAssets(cryptoAssets);if(cryptoAssets.length){const h=await supabase.from('valorisations').select('id,actif_id,date_valorisation,valeur_totale,prix_unitaire,quantite,version,created_at').eq('foyer_id',foyerId).in('actif_id',cryptoAssets.map(x=>x.id)).order('date_valorisation',{ascending:true}).limit(2000);if(h.error)setErr(h.error.message);else setCryptoHistory((h.data??[]) as V[])}else setCryptoHistory([])}
 useEffect(()=>{void load()},[foyerId])
 const accountMap=new Map(accounts.map(a=>[a.id,a]))
 const ownerPayerIds=(accountId:string)=>{const ownerNames=(accountMap.get(accountId)?.owners??[]).filter(o=>o.quote_part>0).map(o=>o.nom);return accounts.filter(a=>a.typeCode==='compte_courant'&&(!ownerNames.length||a.owners?.some(o=>o.quote_part>0&&ownerNames.includes(o.nom)))).map(a=>a.id)}
 const externalFlowForAccount=(accountId:string,start:string,end:string)=>{
  const account=accountMap.get(accountId);if(!account)return 0
  const rows=flowTransactions.filter(t=>t.date_operation>=start&&t.date_operation<=end)
  if(account.typeCode==='assurance_vie'||account.typeCode==='pea'){
   const names=account.typeCode==='assurance_vie'?['Assurance vie']:['PEA','Alimentation PEA']
   const payerIds=ownerPayerIds(accountId)
   return -rows.filter(t=>payerIds.includes(t.compte_id)&&names.includes(flowCategoryNames[t.categorie_id])).reduce((sum,t)=>sum+t.montant,0)
  }
  if(account.typeCode==='compte_crypto'){
   const payerIds=ownerPayerIds(accountId),platform=account.nom.toLowerCase()
   return -rows.filter(t=>{
    if(!payerIds.includes(t.compte_id))return false
    const category=flowCategoryNames[t.categorie_id]
    if(category==='DCA-Crypto')return platform.includes('kraken')
    if(category!=='Achat crypto')return false
    const label=t.libelle.toLowerCase()
    if(platform.includes('kraken'))return label.includes('kraken')
    if(platform.includes('binance'))return label.includes('binance')
    return false
   }).reduce((sum,t)=>sum+t.montant,0)
  }
  if(account.typeCode==='plateforme_investissement'&&account.nom.toLowerCase().includes('trade republic')){
   const payerIds=ownerPayerIds(accountId)
   return -rows.filter(t=>payerIds.includes(t.compte_id)&&flowCategoryNames[t.categorie_id]==='TradeRepu').reduce((sum,t)=>sum+t.montant,0)
  }
  return 0
 }
 const externalFlowForAssets=(assetRows:A[],start:string,end:string)=>[...new Set(assetRows.map(a=>a.compte_id))].reduce((sum,id)=>sum+externalFlowForAccount(id,start,end),0)
  const avAccounts=accounts.filter(a=>a.typeCode==='assurance_vie')
  const peaAccounts=accounts.filter(a=>a.typeCode==='pea')
  const otherPlacementAccounts=accounts.filter(a=>['compte_crypto','cto','per','plateforme_investissement','investissement_prive'].includes(a.typeCode??'')&&!a.nom.toLowerCase().includes('trade republic'))
  const investmentTabItems=[['analyse','Analyse'],['placements','Placements'],['dca','DCA'],['crypto','Crypto'],...avAccounts.map(a=>[`av:${a.id}`,a.nom] as const),...peaAccounts.map(a=>[`pea:${a.id}`,a.nom] as const),...otherPlacementAccounts.map(a=>[`account:${a.id}`,a.nom] as const),['trade-republic','Trade Republic'],['import-av','Import AV / PEA']] as const
  const tabNavigation=<div className="tab-strip investment-tabs">{investmentTabItems.map(([id,label])=><button key={id} type="button" className={tab===id?'selected':''} onClick={()=>setTab(id)}>{label}</button>)}</div>
  if(tab.startsWith('av:')){const av=accounts.find(a=>a.id===tab.slice(3)&&a.typeCode==='assurance_vie');return av?<AssuranceViePanel foyerId={foyerId} userId={userId} account={av} accounts={accounts} onTabChange={setTab} navigation={tabNavigation}/>:<div className="module-page"><div className="error-box">Compte assurance-vie introuvable.</div></div>} if(tab.startsWith('pea:')){const pea=accounts.find(a=>a.id===tab.slice(4)&&a.typeCode==='pea');return pea?<PEAPanel foyerId={foyerId} userId={userId} account={pea} navigation={tabNavigation}/>:<div className="module-page"><div className="error-box">Compte PEA introuvable.</div></div>}
  const list=assets.filter(a=>{const code=accountMap.get(a.compte_id)?.typeCode;if(code==='bien_immobilier'||code==='pret_immobilier')return false;if(tab==='dca'||tab==='analyse'||tab==='trade-republic')return false;if(tab.startsWith('account:'))return a.compte_id===tab.slice(8);if(tab==='crypto')return a.type_actif==='crypto';if(tab==='placements')return true;return a.type_actif!=='crypto'}).filter(a=>sourceFilter==='all'||a.compte_id===sourceFilter)
 const portfolioMonths=Array.from(new Set(historyVals.filter(v=>list.some(a=>a.id===v.actif_id)).map(v=>v.date_valorisation.slice(0,7)))).sort()
 const portfolioLatestMonth=portfolioMonths[portfolioMonths.length-1]||new Date().toISOString().slice(0,7)
 const portfolioDisplayMonth=selectedPortfolioMonth&&portfolioMonths.includes(selectedPortfolioMonth)?selectedPortfolioMonth:portfolioLatestMonth
 const portfolioMonthLabel=new Intl.DateTimeFormat('fr-FR',{month:'long',year:'numeric'}).format(new Date(Number(portfolioDisplayMonth.slice(0,4)),Number(portfolioDisplayMonth.slice(5,7))-1,1))
 const portfolioMonthEnd=portfolioDisplayMonth+'-31'
 const portfolioPreviousMonthEnd=(()=>{const [y,m]=portfolioDisplayMonth.split('-').map(Number);const d=new Date(y,m-1,0);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')})()
 const portfolioSnapshotAt=(end:string)=>{const chosen=new Map<string,V>();for(const v of historyVals){if(v.date_valorisation>end||!list.some(a=>a.id===v.actif_id))continue;const old=chosen.get(v.actif_id);if(!old||v.date_valorisation>old.date_valorisation||(v.date_valorisation===old.date_valorisation&&(Number(v.version||0)>Number(old.version||0)||(v.version===old.version&&(v.created_at||'')>(old.created_at||'')))))chosen.set(v.actif_id,v)}return chosen}
 const portfolioCurrentSnapshot=portfolioSnapshotAt(portfolioMonthEnd),portfolioPreviousSnapshot=portfolioSnapshotAt(portfolioPreviousMonthEnd)
 const portfolioCurrentTotal=[...portfolioCurrentSnapshot.values()].reduce((sum,v)=>sum+Number(v.valeur_totale||0),0)
 const portfolioPreviousTotal=[...portfolioPreviousSnapshot.values()].reduce((sum,v)=>sum+Number(v.valeur_totale||0),0)
 const portfolioExternalFlow=externalFlowForAssets(list,portfolioDisplayMonth+'-01',portfolioMonthEnd)
 const portfolioMonthlyChange=portfolioPreviousSnapshot.size?portfolioCurrentTotal-portfolioPreviousTotal-portfolioExternalFlow:null
 function changePortfolioMonth(delta:number){const index=portfolioMonths.indexOf(portfolioDisplayMonth),next=portfolioMonths[index+delta];if(next)setSelectedPortfolioMonth(next)}
 const cryptoKey=(name:string)=>{const n=name.toLowerCase().replace(/[^a-z0-9]/g,'');if(n.startsWith('btc')||n.includes('bitcoin')||n==='xbt')return 'Bitcoin';if(n.startsWith('eth')||n.includes('ethereum')||n==='weth')return 'Ethereum';if(n.startsWith('binance'))return 'BNB';if(['ada','cardano'].includes(n))return 'Cardano';if(n.startsWith('sol')||n.includes('solana'))return 'Solana';if(['xrp','ripple'].includes(n))return 'XRP';if(['bnb','binancecoin'].includes(n))return 'BNB';if(n==='doge'||n==='dogecoin')return 'Dogecoin';if(n==='pepe')return 'Pepe';if(n==='eur'||n==='euro')return 'Euro';return name.trim()}
 const cryptoAssetsForMetrics=cryptoHistoryAssets.filter(a=>a.type_actif==='crypto')
 const cryptoAvailableMonths=Array.from(new Set(cryptoHistory.map(v=>v.date_valorisation.slice(0,7)))).sort()
 const cryptoLatestMonth=cryptoAvailableMonths[cryptoAvailableMonths.length-1]||new Date().toISOString().slice(0,7)
 const cryptoDisplayMonth=selectedCryptoMonth&&cryptoAvailableMonths.includes(selectedCryptoMonth)?selectedCryptoMonth:cryptoLatestMonth
 const cryptoMonthLabel=new Intl.DateTimeFormat('fr-FR',{month:'long',year:'numeric'}).format(new Date(Number(cryptoDisplayMonth.slice(0,4)),Number(cryptoDisplayMonth.slice(5,7))-1,1))
 const localCryptoDate=(year:number,month:number)=>{const d=new Date(year,month,0);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
 const cryptoSnapshotAt=(date:string)=>{const chosen=new Map<string,{asset:A;valuation:V}>();for(const v of cryptoHistory){if(v.date_valorisation>date)continue;const asset=cryptoAssetsForMetrics.find(a=>a.id===v.actif_id);if(!asset||/^total$/i.test(asset.nom.trim()))continue;const key=asset.compte_id+':'+cryptoKey(asset.nom),old=chosen.get(key);if(!old||v.date_valorisation>old.valuation.date_valorisation||(v.date_valorisation===old.valuation.date_valorisation&&(Number(v.version||0)>Number(old.valuation.version||0)||(v.version===old.valuation.version&&(v.created_at||'')>(old.valuation.created_at||'')))))chosen.set(key,{asset,valuation:v})}return [...chosen.values()]}
 const [cryptoYear,cryptoMonthNumber]=cryptoDisplayMonth.split('-').map(Number)
 const cryptoMonthEnd=localCryptoDate(cryptoYear,cryptoMonthNumber)
 const cryptoPreviousMonthEnd=localCryptoDate(cryptoYear,cryptoMonthNumber-1)
 const cryptoCurrent=cryptoSnapshotAt(cryptoMonthEnd)
 const cryptoTotalValue=cryptoCurrent.reduce((sum,x)=>sum+Number(x.valuation.valeur_totale||0),0)
 const cryptoLatestDate=cryptoCurrent.map(x=>x.valuation.date_valorisation).sort().slice(-1)[0]
 const cryptoPreviousSnapshot=cryptoSnapshotAt(cryptoPreviousMonthEnd)
 const cryptoPreviousMap=new Map(cryptoPreviousSnapshot.map(x=>[x.asset.compte_id+':'+cryptoKey(x.asset.nom),Number(x.valuation.valeur_totale||0)]))
 const cryptoMonthlyStats=cryptoCurrent.reduce((stats,x)=>{const key=x.asset.compte_id+':'+cryptoKey(x.asset.nom),previous=cryptoPreviousMap.get(key);if(previous===undefined)return stats;stats.gain+=Number(x.valuation.valeur_totale||0)-previous;stats.count++;return stats},{gain:0,count:0})
 const cryptoExternalFlow=externalFlowForAssets(cryptoAssetsForMetrics,cryptoDisplayMonth+'-01',cryptoMonthEnd)
 const cryptoMonthlyGain=cryptoMonthlyStats.gain-cryptoExternalFlow
 function changeCryptoMonth(delta:number){const index=cryptoAvailableMonths.indexOf(cryptoDisplayMonth),next=cryptoAvailableMonths[index+delta];if(next)setSelectedCryptoMonth(next)}
 const cryptoGroups=tab==='crypto'?Object.entries(cryptoCurrent.reduce((m,x)=>{const key=cryptoKey(x.asset.nom);(m[key]??=[]).push(x);return m},{} as Record<string,{asset:A;valuation:V}[]>)).map(([name,items])=>({name,items:items.map(x=>x.asset),value:items.reduce((sum,x)=>sum+Number(x.valuation.valeur_totale||0),0),quantity:items.reduce((sum,x)=>sum+Number(x.valuation.quantite||0),0)})):[]
 const cryptoHistoryDates=Array.from(new Set(cryptoHistory.map(v=>v.date_valorisation))).sort()
 const cryptoHistoryPoints=cryptoHistoryDates.map(date=>{const snapshot=cryptoSnapshotAt(date);const kraken=snapshot.filter(x=>(accountMap.get(x.asset.compte_id)?.nom||'').toLowerCase().includes('kraken')).reduce((sum,x)=>sum+Number(x.valuation.valeur_totale||0),0);const ledger=snapshot.filter(x=>(accountMap.get(x.asset.compte_id)?.nom||'').toLowerCase().includes('ledger')).reduce((sum,x)=>sum+Number(x.valuation.valeur_totale||0),0);const binance=snapshot.filter(x=>(accountMap.get(x.asset.compte_id)?.nom||'').toLowerCase().includes('binance')).reduce((sum,x)=>sum+Number(x.valuation.valeur_totale||0),0);const cash=snapshot.filter(x=>cryptoKey(x.asset.nom)==='Euro').reduce((sum,x)=>sum+Number(x.valuation.valeur_totale||0),0);return {date,total:kraken+ledger+binance,kraken,ledger,binance,cash}}).filter(x=>x.total>0)
 const cryptoChartMax=Math.max(1,...cryptoHistoryPoints.map(x=>x.total))
 const cryptoDateTimestamp=(date:string)=>new Date(date+'T00:00:00Z').getTime()
 const cryptoFirstTimestamp=cryptoHistoryPoints.length?cryptoDateTimestamp(cryptoHistoryPoints[0].date):0
 const cryptoLastTimestamp=cryptoHistoryPoints.length?cryptoDateTimestamp(cryptoHistoryPoints[cryptoHistoryPoints.length-1].date):0
 const formatCryptoDate=(date:string)=>new Date(date+'T12:00:00').toLocaleDateString('fr-FR')
 const cryptoMiddleDate=cryptoHistoryPoints.length?cryptoHistoryPoints.reduce((closest,p)=>Math.abs(cryptoDateTimestamp(p.date)-(cryptoFirstTimestamp+cryptoLastTimestamp)/2)<Math.abs(cryptoDateTimestamp(closest.date)-(cryptoFirstTimestamp+cryptoLastTimestamp)/2)?p:closest,cryptoHistoryPoints[0]).date:''
 const cryptoChartPoints=(key:'total'|'kraken'|'ledger'|'binance')=>cryptoHistoryPoints.map(p=>{const ratio=cryptoLastTimestamp>cryptoFirstTimestamp?(cryptoDateTimestamp(p.date)-cryptoFirstTimestamp)/(cryptoLastTimestamp-cryptoFirstTimestamp):0.5;const x=8+ratio*624,y=12+(cryptoChartMax-p[key])/cryptoChartMax*172;return x+','+y}).join(' ')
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
    Hedera:'hedera-hashgraph',VeChain:'vechain',Kaspa:'kaspa',Injective:'injective-protocol',MultiversX:'elrond-erd-2',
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
    VET:'VeChain',KAS:'Kaspa',INJ:'Injective',EGLD:'MultiversX',ETC:'EthereumClassic',USDT:'Tether',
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
    const previous=vals.find(v=>v.actif_id===asset.id&&v.date_valorisation===today)
    const quantity=Number(previous?.quantite)||Number(vals.find(v=>v.actif_id===asset.id)?.quantite)||0
    if(!quantity){unavailable.push(asset.nom+' (quantité manquante)');continue}
    const {error}=await supabase.from('valorisations').insert({
     foyer_id:foyerId,actif_id:asset.id,date_valorisation:today,quantite:quantity,prix_unitaire:price,
     valeur_totale:quantity*price,origine:'cours',version:previous?(previous.version??0)+1:1,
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
  }catch(e){const detail=e&&typeof e==='object'&&'message' in e?String((e as {message:unknown}).message):e instanceof Error?e.message:String(e);setErr('Erreur de mise à jour des cours : '+(detail||'cause inconnue'))}
  finally{setCryptoBusy(false)}
 }
 async function save(e:React.FormEvent){e.preventDefault();if(!supabase)return;setBusy(true);try{let id=selected;if(!id){const {data,error}=await supabase.from('actifs').insert({foyer_id:foyerId,compte_id:f.compte_id,nom:f.nom,type_actif:(tab==='crypto'||tab==='dca')?'crypto':'autre',unite_quantite:'unite',created_by:userId}).select('id').single();if(error)throw error;id=data.id}const {data:p,error:pe}=await supabase.from('valorisations').select('id,version').eq('actif_id',id).eq('date_valorisation',f.date).eq('est_courante',true).maybeSingle();if(pe)throw pe;const {error}=await supabase.from('valorisations').insert({foyer_id:foyerId,actif_id:id,date_valorisation:f.date,valeur_totale:Number(f.valeur),quantite:f.quantite===''?null:Number(f.quantite),origine:'manuelle',version:(p?.version??0)+1,valorisation_precedente_id:p?.id??null,created_by:userId});if(error)throw error;setShow(false);setSelected('');await load()}catch(e){setErr(e instanceof Error?e.message:'Erreur de sauvegarde')}finally{setBusy(false)}}
 async function archive(id:string){if(!supabase||!confirm('Archiver cet actif et conserver son historique ?'))return;const {error}=await supabase.from('actifs').update({archived_at:new Date().toISOString(),est_actif:false}).eq('id',id);if(error)setErr(error.message);else void load()}
  if(tab==='import-av') {const peaAccounts=accounts.filter(a=>a.typeCode==='pea'||a.nom.toLowerCase().includes('pea'));const selectedPea=peaAccounts.find(a=>a.id===importAccountId)||peaAccounts[0];return <div className="module-page"><div className="page-heading"><div><span className="eyebrow">ÉPARGNE & INVESTISSEMENTS</span><h1>Import AV & PEA</h1></div></div>{tabNavigation}<div className="tab-strip"><button className={importKind==='av'?'selected':''} onClick={()=>setImportKind('av')}>Assurance-vie</button><button className={importKind==='pea'?'selected':''} onClick={()=>setImportKind('pea')}>PEA</button></div>{importKind==='av'?<AssuranceVieImport foyerId={foyerId} userId={userId} accounts={accounts}/>:<section className="surface"><div className="module-form-grid"><label>Compte PEA<select value={selectedPea?.id??''} onChange={e=>setImportAccountId(e.target.value)}><option value="">Sélectionner le PEA</option>{peaAccounts.map(a=><option key={a.id} value={a.id}>{a.nom}</option>)}</select></label></div>{selectedPea?<PEACsvImport key={selectedPea.id} foyerId={foyerId} userId={userId} account={selectedPea} onImported={()=>void load()}/>:<div className="empty-state">Aucun compte PEA disponible.</div>}</section>}</div>}
 if(tab==='analyse'){
    const sourceMatches=(a:A,source:string)=>{const account=accountMap.get(a.compte_id);if(source==='global')return true;if(source==='crypto')return a.type_actif==='crypto'||account?.typeCode==='compte_crypto';if(source.startsWith('av:'))return account?.typeCode==='assurance_vie'&&account.id===source.slice(3);if(source.startsWith('pea:'))return account?.typeCode==='pea'&&account.id===source.slice(4);if(source==='trade-republic')return (account?.nom??'').toLocaleLowerCase('fr').includes('trade republic');return false}
    const isFinancial=(a:A)=>{const code=accountMap.get(a.compte_id)?.typeCode;return code!=='bien_immobilier'&&code!=='pret_immobilier'}
    const selectedHistoryAssets=historyAssets.filter(a=>isFinancial(a)&&sourceMatches(a,analysisSource))
    const analysed=assets.filter(a=>isFinancial(a)&&sourceMatches(a,analysisSource)&&a.nom!=='Valeur globale (avant détail des supports)').map(a=>({...a,value:Number(vals.find(v=>v.actif_id===a.id)?.valeur_totale)||0,isinCountry:(a.code_isin??'').slice(0,2)})).filter(a=>a.value>0)
    const historyMonths=(()=>{const sourceAssetIds=new Set(selectedHistoryAssets.map(a=>a.id));const dates=historyVals.filter(v=>sourceAssetIds.has(v.actif_id)).map(v=>v.date_valorisation.slice(0,7)).sort();if(!dates.length)return [];const [fy,fm]=dates[0].split('-').map(Number),out:string[]=[];const end=new Date();const cursor=new Date(fy,fm-1,1);while(cursor<=end&&out.length<120){out.push(cursor.getFullYear()+'-'+String(cursor.getMonth()+1).padStart(2,'0'));cursor.setMonth(cursor.getMonth()+1)}return out})()
    const analysisHistory=historyMonths.map(month=>{const end=month+'-31';const value=selectedHistoryAssets.reduce((sum,a)=>{if(a.archived_at&&a.archived_at.slice(0,10)<end)return sum;const assetHistory=historyVals.filter(x=>x.actif_id===a.id&&x.date_valorisation<=end).sort((x,y)=>y.date_valorisation.localeCompare(x.date_valorisation)||(y.version??0)-(x.version??0)||(y.created_at??'').localeCompare(x.created_at??''));const v=assetHistory[0];if(a.nom==='Valeur globale (avant détail des supports)'&&v&&v.date_valorisation<end)return sum;return sum+(Number(v?.valeur_totale)||0)},0);return {month,value}})
    const historyMax=Math.max(1,...analysisHistory.map(x=>x.value))
    const group=(key:(a:typeof analysed[number])=>string)=>{const m=new Map<string,number>();for(const a of analysed){const k=key(a)||'Non renseigné';m.set(k,(m.get(k)||0)+a.value)}return [...m.entries()].sort((a,b)=>b[1]-a[1])}
    const country=(p:string)=>({US:'États-Unis',FR:'France',DE:'Allemagne',NL:'Pays-Bas',IE:'Irlande',LU:'Luxembourg',GB:'Royaume-Uni',CH:'Suisse',JP:'Japon',CA:'Canada',ES:'Espagne',IT:'Italie',BE:'Belgique',SE:'Suède',DK:'Danemark',NO:'Norvège',FI:'Finlande',AU:'Australie'}[p]|| (p?'Autre ('+p+')':'Non renseigné'))
    const sourceRows=group(a=>accountMap.get(a.compte_id)?.nom||'Autre source')
    const compress=(rows:[string,number][])=>rows.length<=6?rows:[...rows.slice(0,5),['Autres',rows.slice(5).reduce((sum,x)=>sum+x[1],0)] as [string,number]]
    const sectorRows=compress(group(a=>a.secteur||'Non renseigné')),geoRows=compress(group(a=>a.zone_geographique||country(a.isinCountry)))
    const total=analysed.reduce((s,a)=>s+a.value,0)
    const updateMeta=async(id:string,field:'secteur'|'zone_geographique',value:string)=>{const {error}=await supabase!.from('actifs').update({[field]:value||null}).eq('id',id);if(error)setErr(error.message);else setAssets(old=>old.map(a=>a.id===id?{...a,[field]:value||null}:a))}
    const bar=(title:string,rows:[string,number][]) => <div className="exposure-panel"><h3>{title}</h3>{rows.map(([name,value])=><div className="exposure-row" key={name}><span>{name}</span><div className="exposure-track"><i style={{width:(total?value/total*100:0)+'%'}}/></div><b>{total?(value/total*100).toFixed(1):'0.0'}%</b></div>)}</div>
    return <div className="module-page"><div className="page-heading"><div><span className="eyebrow">ÉPARGNE & INVESTISSEMENTS</span><h1>Analyse des placements</h1></div></div>{tabNavigation}<section className="surface"><div className="operations-toolbar"><label>Source / enveloppe<select value={analysisSource} onChange={e=>setAnalysisSource(e.target.value)}><option value="global">Global</option>{avAccounts.map((a,i)=><option key={a.id} value={`av:${a.id}`}>Assurance-vie {i+1}</option>)}{peaAccounts.map((a,i)=><option key={a.id} value={`pea:${a.id}`}>PEA {i+1}</option>)}<option value="crypto">Crypto</option><option value="trade-republic">Trade Republic</option></select></label><strong>Valeur analysée : {new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(total)}</strong></div><section className="surface" style={{marginTop:16}}><div className="surface-heading"><div><h2>Évolution de la valorisation</h2></div></div>{analysisHistory.length>1?<><div className="wealth-axis-chart"><div className="wealth-y-axis">{[0,1,2,3,4].map(t=><span key={t}>{new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR',maximumFractionDigits:0}).format(historyMax*(1-t/4))}</span>)}</div><div className="wealth-plot"><svg viewBox="0 0 640 210" role="img" aria-label="Évolution des placements" preserveAspectRatio="none">{[0,1,2,3,4].map(t=><line key={t} x1="0" x2="640" y1={12+t*43} y2={12+t*43} stroke="currentColor" opacity=".18" strokeDasharray="3 4"/>)}<polyline fill="none" stroke="#315f91" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" points={analysisHistory.map((p,i)=>{const x=i*640/(analysisHistory.length-1),y=12+(historyMax-p.value)/historyMax*172;return x+','+y}).join(' ')}/></svg><div className="wealth-x-axis"><span>{analysisHistory[0].month}</span><span>{analysisHistory[analysisHistory.length-1].month}</span></div></div></div></>:<div className="empty-state">Historique insuffisant pour tracer une évolution.</div>}</section><div className="module-form-grid">{bar('Répartition par source',sourceRows)}</div><div className="module-form-grid">{bar('Exposition sectorielle actuelle',sectorRows)}{bar('Exposition géographique actuelle',geoRows)}</div><details className="exposure-details" style={{marginTop:18}}><summary><b>Principales positions (10 premières)</b></summary><div className="operation-list">{[...analysed].sort((a,b)=>b.value-a.value).slice(0,10).map(a=><article className="operation-row" key={a.id}><div className="operation-main"><b>{a.nom}</b><small>{accountMap.get(a.compte_id)?.nom??'Source inconnue'} · {a.code_isin??'Sans ISIN'}</small><div className="module-form-grid"><label>Secteur<select value={a.secteur??''} onChange={e=>void updateMeta(a.id,'secteur',e.target.value)}>{a.secteur&&<option value={a.secteur}>{a.secteur}</option>}<option value="">Non renseigné</option>{['Technologie','Finance','Santé','Industrie','Énergie','Consommation','Immobilier','Télécommunications','Matériaux','Services publics','Obligations','Diversifié','Autre'].map(x=><option key={x}>{x}</option>)}</select></label><label>Zone géographique<select value={a.zone_geographique??''} onChange={e=>void updateMeta(a.id,'zone_geographique',e.target.value)}>{a.zone_geographique&&<option value={a.zone_geographique}>{a.zone_geographique}</option>}<option value="">Automatique via ISIN</option>{['France','Europe','Amérique du Nord','Asie-Pacifique','Marchés émergents','Monde','Autre'].map(x=><option key={x}>{x}</option>)}</select></label></div></div><div style={{textAlign:'right',minWidth:76}}><strong>{total?(a.value/total*100).toFixed(1):'0.0'}%</strong><small style={{display:'block',color:'var(--muted)',fontSize:11}}>{new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(a.value)}</small></div></article>)}</div></details></section></div>
  }
 if(tab==='crypto') return <div className="module-page"><div className="page-heading"><div><span className="eyebrow">ÉPARGNE & INVESTISSEMENTS</span><h1>Crypto-actifs</h1></div><button className="primary-action" onClick={()=>void refreshCryptoPrices()} disabled={cryptoBusy}>{cryptoBusy?'Mise à jour…':'Mettre à jour les cours'}</button></div>{err&&<div className="error-box">{err}</div>}{tabNavigation}<div className="operations-month-navigation"><button type="button" className="icon-btn" aria-label="Mois précédent" disabled={cryptoAvailableMonths.indexOf(cryptoDisplayMonth)<=0} onClick={()=>changeCryptoMonth(-1)}>‹</button><strong>{cryptoMonthLabel}</strong><button type="button" className="icon-btn" aria-label="Mois suivant" disabled={cryptoAvailableMonths.indexOf(cryptoDisplayMonth)>=cryptoAvailableMonths.length-1} onClick={()=>changeCryptoMonth(1)}>›</button></div><section className="metrics-grid"><article className="metric-card"><span className="metric-label">Montant total du patrimoine</span><strong className="metric-value">{new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(cryptoTotalValue)}</strong><small>{cryptoLatestDate?'Valorisation du '+new Date(cryptoLatestDate+'T12:00:00').toLocaleDateString('fr-FR'):'Aucune valorisation pour ce mois'}</small></article><article className="metric-card"><span className="metric-label">+/− value mensuelle</span><strong className={'metric-value '+(cryptoMonthlyGain>=0?'positive':'negative')}>{cryptoMonthlyStats.count?(cryptoMonthlyGain>=0?'+':'')+new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(cryptoMonthlyGain):'—'}</strong><small>{cryptoMonthlyStats.count?'Performance nette des apports sur '+cryptoMonthlyStats.count+' crypto-actif(s) comparé(s)':'Pas de valorisation du mois précédent disponible'}</small></article></section><section className="surface"><div className="surface-heading"><div><h2>Historique du portefeuille crypto</h2><p></p></div></div>{cryptoHistoryPoints.length>1?<><div className="dca-line-chart wealth-axis-chart"><div className="wealth-y-axis">{[0,1,2,3,4].map(t=><span key={t}>{new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR',maximumFractionDigits:0}).format(cryptoChartMax*(1-t/4))}</span>)}</div><div className="wealth-plot"><svg viewBox="0 0 640 210" role="img" aria-label="Évolution historique du portefeuille crypto" preserveAspectRatio="none">{[0,1,2,3,4].map(t=><line key={t} x1="0" x2="640" y1={12+t*43} y2={12+t*43} stroke="currentColor" opacity=".18" strokeDasharray="3 4"/>)}<polyline fill="none" stroke="#4779bd" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" points={cryptoChartPoints('total')}/><polyline fill="none" stroke="#16a34a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" points={cryptoChartPoints('kraken')}/><polyline fill="none" stroke="#a78bfa" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" points={cryptoChartPoints('ledger')}/><polyline fill="none" stroke="#d97706" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" points={cryptoChartPoints('binance')}/></svg><div className="wealth-x-axis"><span>{formatCryptoDate(cryptoHistoryPoints[0].date)}</span>{cryptoMiddleDate&&cryptoMiddleDate!==cryptoHistoryPoints[0].date&&cryptoMiddleDate!==cryptoHistoryPoints[cryptoHistoryPoints.length-1].date&&<span>{formatCryptoDate(cryptoMiddleDate)}</span>}<span>{formatCryptoDate(cryptoHistoryPoints[cryptoHistoryPoints.length-1].date)}</span></div></div></div><div className="row" style={{gap:16,flexWrap:'wrap',marginTop:10}}><small><span style={{color:'#4779bd'}}>●</span> Total</small><small><span style={{color:'#16a34a'}}>●</span> Kraken</small><small><span style={{color:'#a78bfa'}}>●</span> Ledger</small><small><span style={{color:'#d97706'}}>●</span> Binance</small></div></>:<div className="empty-state">Pas assez de valorisations pour tracer une courbe.</div>}</section><section className="surface"><div className="operation-list">{cryptoGroups.map(g=><div key={g.name} className="crypto-group"><button className="crypto-group-head" onClick={()=>setExpandedCrypto(expandedCrypto===g.name?null:g.name)}><span><b>{g.name}</b><small>{g.items.length} source(s) · {g.items.map(a=>a.nom).join(', ')}</small></span><strong>{new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(g.value)}</strong><small>{g.quantity.toLocaleString('fr-FR',{maximumFractionDigits:8})} unités</small><span>{expandedCrypto===g.name?'−':'+'}</span></button>{expandedCrypto===g.name&&g.items.map(a=><div className="crypto-source-row" key={a.id}><span>{accountMap.get(a.compte_id)?.nom??'Source inconnue'} · {a.nom}</span><strong>{new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(Number(cryptoCurrent.find(x=>x.asset.id===a.id)?.valuation?.valeur_totale||0))}</strong><button className="text-action" onClick={()=>{setSelected(a.id);const v=cryptoCurrent.find(x=>x.asset.id===a.id)?.valuation;setF({...f,nom:a.nom,compte_id:a.compte_id,valeur:String(v?.valeur_totale??''),quantite:v?.quantite==null?'':String(v.quantite)});setShow(true)}}>Valoriser</button></div>)}</div>)}{!cryptoGroups.length&&<div className="empty-state">Aucun crypto-actif enregistré.</div>}</div></section>{show&&<div className="modal-backdrop" onClick={()=>setShow(false)}><form className="modal-card" onClick={e=>e.stopPropagation()} onSubmit={save}><h2>Valoriser le crypto-actif</h2><label>Date</label><input type="date" required value={f.date} onChange={e=>setF({...f,date:e.target.value})}/><label>Valeur totale (€)</label><input type="number" step="0.01" min="0" required value={f.valeur} onChange={e=>setF({...f,valeur:e.target.value})}/><label>Quantité détenue</label><input type="number" step="0.00000001" min="0" value={f.quantite} onChange={e=>setF({...f,quantite:e.target.value})}/><div className="modal-actions"><button type="button" className="secondary-action" onClick={()=>setShow(false)}>Annuler</button><button className="primary-action" disabled={busy}>Enregistrer</button></div></form></div>}</div>
 if(tab==='trade-republic') return tradeAccount?<><TradeRepublicPanel foyerId={foyerId} userId={userId} account={tradeAccount} accounts={accounts} assets={assets} historyVals={historyVals} navigation={tabNavigation} onImported={async()=>{await load();onAccountsUpdated?.()}}/></>:<div className="module-page"><div className="empty-state">Compte Trade Republic introuvable.</div></div>
 if(tab==='dca') return <DcaBitcoinPanel foyerId={foyerId} userId={userId} accounts={accounts} navigation={tabNavigation}/>
 return <div className="module-page"><div className="page-heading"><div><span className="eyebrow">ÉPARGNE & INVESTISSEMENTS</span><h1>{tab.startsWith('account:')?(accountMap.get(tab.slice(8))?.nom??'Placement'):'Placements'}</h1></div><button className="primary-action" onClick={()=>{setSelected('');setF({...f,compte_id:accounts.find(a=>!['bien_immobilier','pret_immobilier'].includes(a.typeCode??''))?.id??'',date:new Date().toISOString().slice(0,10)});setShow(true)}}><Plus size={16}/> Ajouter</button></div>{tabNavigation}{err&&<div className="error-box">{err}</div>}<div className="operations-month-navigation"><button type="button" className="icon-btn" aria-label="Mois précédent" disabled={portfolioMonths.indexOf(portfolioDisplayMonth)<=0} onClick={()=>changePortfolioMonth(-1)}>‹</button><strong>{portfolioMonthLabel}</strong><button type="button" className="icon-btn" aria-label="Mois suivant" disabled={portfolioMonths.indexOf(portfolioDisplayMonth)<0||portfolioMonths.indexOf(portfolioDisplayMonth)>=portfolioMonths.length-1} onClick={()=>changePortfolioMonth(1)}>›</button></div><section className="metrics-grid"><article className="metric-card"><span className="metric-label">Montant du patrimoine</span><strong className="metric-value">{new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(portfolioCurrentTotal)}</strong></article><article className="metric-card"><span className="metric-label">+/− value mensuelle</span><strong className={'metric-value '+(portfolioMonthlyChange===null?'':portfolioMonthlyChange>=0?'positive':'negative')}>{portfolioMonthlyChange===null?'—':(portfolioMonthlyChange>=0?'+':'')+new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(portfolioMonthlyChange)}</strong><small>{portfolioMonthlyChange===null?'Pas de valorisation du mois précédent':'Performance après neutralisation des versements et retraits'}</small></article></section><section className="surface"><div className="surface-heading"><div><h2>Supports de placement</h2><p>{list.length} actif(s)</p></div><div className="operations-toolbar"><label>Source / enveloppe<select value={sourceFilter} onChange={e=>setSourceFilter(e.target.value)}><option value="all">Toutes les sources</option>{accounts.filter(a=>assets.some(x=>x.compte_id===a.id&&x.type_actif!=='crypto')).map(a=><option key={a.id} value={a.id}>{a.nom}</option>)}</select></label><button className="secondary-action" onClick={()=>void load()}><RefreshCw size={14}/> Actualiser</button></div></div>{Object.entries(list.reduce((groups,a)=>{(groups[a.compte_id]??=[]).push(a);return groups},{} as Record<string,A[]>)).map(([source,sourceAssets])=><div className="investment-source-group" key={source}><button type="button" className="investment-account-toggle" aria-expanded={!collapsedAccounts.includes(source)} onClick={()=>setCollapsedAccounts(old=>old.includes(source)?old.filter(x=>x!==source):[...old,source])}><b>{accountMap.get(source)?.nom??'Source inconnue'}</b><small>{sourceAssets.length} support(s) · {new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(sourceAssets.reduce((sum,a)=>sum+Number(vals.find(v=>v.actif_id===a.id)?.valeur_totale||0),0))}</small><span>{collapsedAccounts.includes(source)?'+':'−'}</span></button>{!collapsedAccounts.includes(source)&&sourceAssets.map(a=>{const v=portfolioCurrentSnapshot.get(a.id);return <div className="data-card" key={a.id}><div><b>{a.nom}</b><small>{v?.date_valorisation??'Non valorisé'}{v?.quantite!=null?' · Qté '+v.quantite:''}{a.code_isin?' · '+a.code_isin:''}</small></div><strong>{v?new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(Number(v.valeur_totale)):'—'}</strong><button className="text-action" onClick={()=>{setSelected(a.id);setF({...f,nom:a.nom,compte_id:a.compte_id,valeur:String(v?.valeur_totale??''),quantite:v?.quantite==null?'':String(v.quantite)});setShow(true)}}>Valoriser</button><button className="icon-btn" onClick={()=>void archive(a.id)} title="Archiver"><Archive size={14}/></button></div>})}</div>)}{!list.length&&<div className="empty-state">Aucun actif dans cette rubrique. Ajoutez votre premier support.</div>}</section>{show&&<div className="modal-backdrop" onClick={()=>setShow(false)}><form className="modal-card" onClick={e=>e.stopPropagation()} onSubmit={save}><h2>{selected?'Nouvelle valorisation':'Nouvel actif'}</h2>{!selected&&<><label>Nom</label><input required value={f.nom} onChange={e=>setF({...f,nom:e.target.value})}/><label>Compte</label><select required value={f.compte_id} onChange={e=>setF({...f,compte_id:e.target.value})}><option value="">Choisir</option>{accounts.filter(a=>!['bien_immobilier','pret_immobilier'].includes(a.typeCode??'')).map(a=><option key={a.id} value={a.id}>{a.nom}</option>)}</select></>}<label>Date</label><input type="date" required value={f.date} onChange={e=>setF({...f,date:e.target.value})}/><label>Valeur totale (€)</label><input type="number" step="0.01" required value={f.valeur} onChange={e=>setF({...f,valeur:e.target.value})}/><label>Quantité</label><input type="number" step="0.00000001" value={f.quantite} onChange={e=>setF({...f,quantite:e.target.value})}/><div className="modal-actions"><button type="button" className="secondary-action" onClick={()=>setShow(false)}>Annuler</button><button className="primary-action" disabled={busy}>Enregistrer</button></div></form></div>}</div>
}
