import {useEffect,useMemo,useState} from 'react'
import {Plus,RefreshCw,Archive,TrendingUp,GripVertical,ChevronUp,ChevronDown,ChevronLeft,ChevronRight,FileUp} from 'lucide-react'
import PEACsvImport from './PEACsvImport'
import {supabase} from '../../../supabase'

type Account={id:string;nom:string;typeCode?:string}
type Asset={id:string;nom:string;code_isin:string|null;type_actif:string; ordre:number|null}
type Valuation={id:string;actif_id:string;date_valorisation:string;valeur_totale:number;version:number;quantite:number|null;commentaire:string|null}
const eur=(n:number)=>new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(n)
const today=()=>new Date().toISOString().slice(0,10)

export default function PEAPanel({foyerId,userId,account,onTabChange}:{foyerId:string;userId:string;account:Account;onTabChange:(tab:string)=>void}){
 const [assets,setAssets]=useState<Asset[]>([]),[values,setValues]=useState<Valuation[]>([]),[transactions,setTransactions]=useState<{montant:number;date_operation:string}[]>([])
 const [error,setError]=useState(''),[busy,setBusy]=useState(false),[showUpdate,setShowUpdate]=useState(false),[showAdd,setShowAdd]=useState(false),[showImport,setShowImport]=useState(false)
 const [date,setDate]=useState(today()),[total,setTotal]=useState(''),[draft,setDraft]=useState<Record<string,string>>({})
 const [selectedMonth,setSelectedMonth]=useState('')
 const [name,setName]=useState(''),[isin,setIsin]=useState('')
 const [draggedId,setDraggedId]=useState<string|null>(null)
 const load=async()=>{
  if(!supabase)return
  setError('')
  const [{data:a,error:ae},{data:v,error:ve},{data:cat,error:ce}]=await Promise.all([
   supabase.from('actifs').select('id,nom,code_isin,type_actif,ordre').eq('foyer_id',foyerId).eq('compte_id',account.id).is('archived_at',null).order('ordre',{ascending:true,nullsFirst:false}).order('nom'),
   supabase.from('valorisations').select('id,actif_id,date_valorisation,valeur_totale,version,quantite,commentaire').eq('foyer_id',foyerId).eq('est_courante',true).order('date_valorisation',{ascending:false})
  ]) 
  if(ae||ve||ce){setError(ae?.message||ve?.message||ce?.message||'Erreur de chargement');return}
  const aa=(a??[]) as Asset[],vv=(v??[]) as Valuation[]
  setAssets(aa);setValues(vv.filter(x=>aa.some(y=>y.id===x.actif_id)))
  const holder=account.nom.toLowerCase().includes('marion')?'Marion':'Pierre'
  const payer=accounts.find(x=>x.nom.trim().toLowerCase()===holder.toLowerCase())
  if(payer&&cat?.id){const {data:tx,error:te}=await supabase.from('transactions').select('montant,date_operation').eq('foyer_id',foyerId).eq('compte_id',payer.id).eq('categorie_id',cat.id).is('archived_at',null);if(te)setError(te.message);else setTransactions((tx??[]).map(x=>({montant:Number(x.montant||0),date_operation:x.date_operation})))}else setTransactions([])
 }
 useEffect(()=>{void load()},[foyerId,account.id])
 const availableMonths=useMemo(()=>Array.from(new Set(values.map(v=>v.date_valorisation.slice(0,7)))).sort(),[values])
 const latestMonth=availableMonths[availableMonths.length-1]||new Date().toISOString().slice(0,7)
 const displayMonth=selectedMonth||latestMonth
 const monthLabel=new Intl.DateTimeFormat('fr-FR',{month:'long',year:'numeric'}).format(new Date(Number(displayMonth.slice(0,4)),Number(displayMonth.slice(5,7))-1,1))
 const current=useMemo(()=>assets.map(a=>({asset:a,valuation:values.find(v=>v.actif_id===a.id&&v.date_valorisation.slice(0,7)===displayMonth)})),[assets,values,displayMonth]).filter(x=>x.valuation)
 const totalValue=current.reduce((s,x)=>s+Number(x.valuation?.valeur_totale||0),0)
 const monthValuationDate=current.map(x=>x.valuation?.date_valorisation||'').sort().slice(-1)[0]||'—'
 const monthStart=displayMonth+'-01'
 const [displayYear,displayMonthNumber]=displayMonth.split('-').map(Number)
 const localDate=(d:Date)=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')
 const monthEnd=localDate(new Date(displayYear,displayMonthNumber,0))
 const previousMonthEnd=localDate(new Date(displayYear,displayMonthNumber-1,0))
 const costBasis=(rows:Valuation[])=>rows.reduce((sum,v)=>{const pru=v.commentaire?.match(/(?:PRU|prix de revient)\\s*([0-9]+(?:[.,][0-9]+)?)/i);return sum+(pru?Number(pru[1].replace(',','.'))*Number(v.quantite||0):0)},0)
 const currentRows=current.map(x=>x.valuation!).filter(Boolean)
 const investedFromImports=costBasis(currentRows)
 const investedFromTransactions=transactions.filter(t=>t.date_operation<=monthEnd).reduce((s,t)=>s+Math.max(0,-t.montant),0)
 const invested=investedFromImports||investedFromTransactions
 const previousRows=assets.map(asset=>values.filter(v=>v.actif_id===asset.id&&v.date_valorisation<=previousMonthEnd).sort((a,b)=>b.date_valorisation.localeCompare(a.date_valorisation))[0]).filter(Boolean) as Valuation[]
 const previousValue=previousRows.reduce((s,v)=>s+Number(v.valeur_totale||0),0)
 const previousInvested=costBasis(previousRows)
 const monthlyContribution=transactions.filter(t=>t.date_operation>=monthStart&&t.date_operation<=monthEnd).reduce((s,t)=>s+Math.max(0,-t.montant),0)
 const monthlyInvestedChange=investedFromImports&&previousInvested?investedFromImports-previousInvested:monthlyContribution
 const totalGain=totalValue-invested
 const monthlyGain=totalValue-previousValue-monthlyInvestedChange
 function changeMonth(delta:number){const index=availableMonths.indexOf(displayMonth),next=availableMonths[index+delta];if(next)setSelectedMonth(next)}
 const openUpdate=()=>{setDate(today());setTotal(String(totalValue||''));setDraft(Object.fromEntries(current.map(x=>[x.asset.id,String(totalValue>0?(Number(x.valuation?.valeur_totale||0)/totalValue*100).toFixed(2):0)])));setShowUpdate(true)}
 async function saveUpdate(e:React.FormEvent){
  e.preventDefault();if(!supabase)return
  const percentages=Object.values(draft).reduce((s,x)=>s+Number(x||0),0)
  if(Math.abs(percentages-100)>0.01){setError('La somme des pourcentages doit être égale à 100 %.');return}
  setBusy(true);setError('')
  try{
   for(const a of assets){
    const previous=values.filter(v=>v.actif_id===a.id).sort((x,y)=>y.date_valorisation.localeCompare(x.date_valorisation))[0]
    const value=Number(total||0)*Number(draft[a.id]||0)/100
    const {error:ie}=await supabase.from('valorisations').insert({foyer_id:foyerId,actif_id:a.id,date_valorisation:date,valeur_totale:value,quantite:previous?.quantite??null,prix_unitaire:null,origine:'manuelle',version:(previous?.version??0)+1,valorisation_precedente_id:previous?.id??null,commentaire:'Mise à jour portefeuille PEA',created_by:userId})
    if(ie)throw ie
   }
   setShowUpdate(false);await load()
  }catch(e){setError(e instanceof Error?e.message:'Erreur de sauvegarde')}finally{setBusy(false)}
 }
 async function addAsset(e:React.FormEvent){
  e.preventDefault();if(!supabase)return;setBusy(true);setError('')
  const {error:e1}=await supabase.from('actifs').insert({foyer_id:foyerId,compte_id:account.id,nom:name.trim(),type_actif:'action',code_isin:isin.trim()||null,unite_quantite:'unite',created_by:userId})
  if(e1)setError(e1.message);else{setShowAdd(false);setName('');setIsin('');await load()}setBusy(false)
 }
 async function persistOrder(next:Asset[]){
  setAssets(next)
  if(!supabase)return
  for(let i=0;i<next.length;i++){
   const {error:e}=await supabase.from('actifs').update({ordre:i+1}).eq('id',next[i].id).eq('compte_id',account.id)
   if(e){setError("Impossible d'enregistrer le nouvel ordre : "+e.message);await load();return}
  }
 }
 function moveAsset(id:string,targetId:string){
  if(id===targetId)return
  const next=[...assets],from=next.findIndex(a=>a.id===id),to=next.findIndex(a=>a.id===targetId)
  if(from<0||to<0)return
  const [moved]=next.splice(from,1);next.splice(to,0,moved);void persistOrder(next)
 }
 function shiftAsset(id:string,direction:-1|1){
  const index=assets.findIndex(a=>a.id===id),target=assets[index+direction]
  if(target)moveAsset(id,target.id)
 }
 async function archiveAsset(id:string){
  if(!supabase||!confirm('Archiver cette ligne ? Son historique sera conservé.'))return
  const {error:e}=await supabase.from('actifs').update({archived_at:new Date().toISOString(),est_actif:false}).eq('id',id)
  if(e)setError(e.message);else await load()
 }
 return <div className="module-page">
  <div className="page-heading"><div><span className="eyebrow">ÉPARGNE & INVESTISSEMENTS</span><h1>{account.nom}</h1><p className="muted">Suivi des lignes détenues et de la valorisation du PEA.</p></div><div className="row"><button className="secondary-action" onClick={()=>void load()}><RefreshCw size={15}/> Actualiser</button><button className="secondary-action" onClick={()=>setShowImport(x=>!x)}><FileUp size={15}/> Importer CSV</button><button className="primary-action" onClick={openUpdate} disabled={!assets.length}>Mettre à jour</button></div></div>
  <div className="tab-strip">{['placements','dca','crypto','analyse','av-pierre','av-marion','pea-pierre','pea-marion'].map(t=><button key={t} className={t===(account.nom.toLowerCase().includes('marion')?'pea-marion':'pea-pierre')?'selected':''} onClick={()=>onTabChange(t)}>{t==='dca'?'DCA':t==='crypto'?'Crypto':t==='analyse'?'Analyse':t==='av-pierre'?'AV Pierre':t==='av-marion'?'AV Marion':t==='pea-pierre'?'PEA Pierre':t==='pea-marion'?'PEA Marion':'Placements'}</button>)}</div>
  {error&&<div className="error-box">{error}</div>}
  <section className="metrics-grid">
   <article className="metric-card"><div className="metric-icon blue"><TrendingUp size={18}/></div><span className="metric-label">Montant du patrimoine</span><strong className="metric-value">{eur(totalValue)}</strong></article>
   <article className="metric-card"><span className="metric-label">Capital investi cumulé</span><strong className="metric-value">{eur(invested)}</strong></article>
   <article className="metric-card"><span className="metric-label">+/− value totale</span><strong className="metric-value" style={{color:totalGain>=0?'#16a34a':'#dc2626'}}>{eur(totalGain)}</strong></article>
   <article className="metric-card"><span className="metric-label">+/− value mensuelle</span><strong className="metric-value" style={{color:monthlyGain>=0?'#16a34a':'#dc2626'}}>{eur(monthlyGain)}</strong></article>
  </section>
  <section className="surface"><div className="surface-heading"><div><h2>Portefeuille</h2><p>{current.length} ligne(s) valorisée(s) · au {monthValuationDate==='—'?'—':new Date(monthValuationDate+'T12:00:00').toLocaleDateString('fr-FR')}</p></div><div className="row"><div className="operations-month-navigation"><button type="button" className="icon-btn" aria-label="Mois précédent" disabled={availableMonths.indexOf(displayMonth)<=0} onClick={()=>changeMonth(-1)}><ChevronLeft size={18}/></button><strong>{monthLabel}</strong><button type="button" className="icon-btn" aria-label="Mois suivant" disabled={availableMonths.indexOf(displayMonth)>=availableMonths.length-1} onClick={()=>changeMonth(1)}><ChevronRight size={18}/></button></div><button className="secondary-action" onClick={()=>setShowAdd(true)}><Plus size={15}/> Ajouter une ligne</button></div></div>
   <div className="operation-list">{current.map(({asset,valuation},index)=><article className={"operation-row reorderable-row"+(draggedId===asset.id?' is-dragging':'')} key={asset.id} draggable onDragStart={e=>{setDraggedId(asset.id);e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',asset.id)}} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const id=e.dataTransfer.getData('text/plain')||draggedId;if(id)moveAsset(id,asset.id);setDraggedId(null)}} onDragEnd={()=>setDraggedId(null)}><span className="drag-handle" title="Glisser pour réordonner"><GripVertical size={18}/></span><div className="operation-main"><b>{asset.nom}</b><small>{asset.code_isin||'Sans ISIN'} · {valuation?.date_valorisation||'Non valorisé'}</small></div><strong>{eur(Number(valuation?.valeur_totale||0))}</strong><div className="order-actions"><button className="icon-btn" title="Monter" disabled={index===0} onClick={()=>shiftAsset(asset.id,-1)}><ChevronUp size={15}/></button><button className="icon-btn" title="Descendre" disabled={index===assets.length-1} onClick={()=>shiftAsset(asset.id,1)}><ChevronDown size={15}/></button></div><button className="icon-btn" title="Archiver" onClick={()=>void archiveAsset(asset.id)}><Archive size={15}/></button></article>)}{!assets.length&&<div className="empty-state">Aucune ligne enregistrée dans ce PEA pour le moment.</div>}{assets.length>0&&!current.length&&<div className="empty-state">Aucune valorisation enregistrée pour ce mois. Choisis un autre mois.</div>}</div>
  </section>
  {showImport&&<PEACsvImport foyerId={foyerId} userId={userId} account={account} onImported={()=>{setShowImport(false);void load()}}/>}
  {showUpdate&&<div className="modal-backdrop" onClick={()=>setShowUpdate(false)}><form className="modal-card" onClick={e=>e.stopPropagation()} onSubmit={saveUpdate}><h2>Mise à jour du PEA</h2><label>Date de valorisation<input type="date" required value={date} onChange={e=>setDate(e.target.value)}/></label><label>Montant global du PEA (€)<input type="number" min="0" step="0.01" required value={total} onChange={e=>setTotal(e.target.value)}/></label><h3>Ventilation par ligne</h3>{assets.map(a=><label key={a.id}>{a.nom}<div className="row"><input type="number" min="0" max="100" step="0.01" value={draft[a.id]??''} onChange={e=>setDraft(old=>({...old,[a.id]:e.target.value}))}/><span className="muted">% · {eur(Number(total||0)*Number(draft[a.id]||0)/100)}</span></div></label>)}<p className="muted">Total ventilé : <b>{Object.values(draft).reduce((s,x)=>s+Number(x||0),0).toFixed(2)} %</b>. La somme doit être égale à 100 %.</p><div className="modal-actions"><button type="button" className="secondary-action" onClick={()=>setShowUpdate(false)}>Annuler</button><button className="primary-action" disabled={busy||!assets.length}>{busy?'Enregistrement…':'Enregistrer'}</button></div></form></div>}
  {showAdd&&<div className="modal-backdrop" onClick={()=>setShowAdd(false)}><form className="modal-card" onClick={e=>e.stopPropagation()} onSubmit={addAsset}><h2>Ajouter une ligne au PEA</h2><label>Nom du titre ou ETF<input required value={name} onChange={e=>setName(e.target.value)}/></label><label>Code ISIN (facultatif)<input value={isin} onChange={e=>setIsin(e.target.value)}/></label><div className="modal-actions"><button type="button" className="secondary-action" onClick={()=>setShowAdd(false)}>Annuler</button><button className="primary-action" disabled={busy}>Ajouter</button></div></form></div>}
 </div>
}
