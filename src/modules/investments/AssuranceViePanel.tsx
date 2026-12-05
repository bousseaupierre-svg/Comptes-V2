import { useEffect, useMemo, useState } from 'react'
import { Plus, RefreshCw, Archive, TrendingUp,GripVertical,ChevronUp,ChevronDown } from 'lucide-react'
import { supabase } from '../../../supabase'

type Account = { id: string; nom: string; typeCode?: string }
type Asset = { id: string; nom: string; code_isin: string | null ; ordre:number|null}
type Valuation = { id: string; actif_id: string; date_valorisation: string; valeur_totale: number; version: number; quantite: number | null }
const eur = (n:number) => new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(n)
const today = () => new Date().toISOString().slice(0,10)

export default function AssuranceViePanel({foyerId,userId,account,accounts,onTabChange}:{foyerId:string;userId:string;account:Account;accounts:Account[];onTabChange:(tab:string)=>void}) {
 const [assets,setAssets]=useState<Asset[]>([]),[values,setValues]=useState<Valuation[]>([]),[invested,setInvested]=useState(0)
 const [error,setError]=useState(''),[busy,setBusy]=useState(false),[showUpdate,setShowUpdate]=useState(false),[showAdd,setShowAdd]=useState(false)
 const [mode,setMode]=useState<'global'|'individual'>('global'),[date,setDate]=useState(today()),[total,setTotal]=useState(''),[draft,setDraft]=useState<Record<string,string>>({}),[name,setName]=useState(''),[isin,setIsin]=useState('')
 const [draggedId,setDraggedId]=useState<string|null>(null)
 const load=async()=>{
  if(!supabase)return
  setError('')
  const [{data:a,error:ae},{data:v,error:ve},{data:cat,error:ce}]=await Promise.all([
   supabase.from('actifs').select('id,nom,code_isin,ordre').eq('foyer_id',foyerId).eq('compte_id',account.id).eq('type_actif','fonds').is('archived_at',null).order('ordre',{ascending:true,nullsFirst:false}).order('nom'),
   supabase.from('valorisations').select('id,actif_id,date_valorisation,valeur_totale,version,quantite').eq('foyer_id',foyerId).eq('est_courante',true).order('date_valorisation',{ascending:false}),
   supabase.from('categories').select('id').eq('foyer_id',foyerId).ilike('nom','Assurance vie').is('archived_at',null).limit(1).maybeSingle()
  ])
  if(ae||ve||ce){setError(ae?.message||ve?.message||ce?.message||'Erreur de chargement');return}
  const aa=(a??[]) as Asset[], vv=(v??[]) as Valuation[]
  setAssets(aa);setValues(vv.filter(x=>aa.some(y=>y.id===x.actif_id)))
  const holder=account.nom.toLowerCase().includes('marion')?'Marion':'Pierre'
  const payer=accounts.find(x=>x.nom.trim().toLowerCase()===holder.toLowerCase())
  if(payer&&cat?.id){
   const {data:tx,error:te}=await supabase.from('transactions').select('montant').eq('foyer_id',foyerId).eq('compte_id',payer.id).eq('categorie_id',cat.id).is('archived_at',null)
   if(te)setError(te.message)
   else setInvested((tx??[]).reduce((s,x)=>s+Math.max(0,-Number(x.montant||0)),0))
  } else setInvested(0)
 }
 useEffect(()=>{void load()},[foyerId,account.id])
 const current=useMemo(()=>assets.map(a=>({asset:a,value:values.find(v=>v.actif_id===a.id)?.valeur_totale??0,valuation:values.find(v=>v.actif_id===a.id)})),[assets,values])
 const totalValue=current.reduce((s,x)=>s+Number(x.value||0),0)
 const openUpdate=()=>{setDate(today());setTotal(String(totalValue||''));setDraft(Object.fromEntries(current.map(x=>[x.asset.id,String(totalValue>0?(x.value/totalValue*100).toFixed(2):0)])));setMode('global');setShowUpdate(true)}
 async function saveUpdate(e:React.FormEvent){
  e.preventDefault();if(!supabase)return
  const amounts=assets.map(a=>({a,value:mode==='global'?Number(total||0)*Number(draft[a.id]||0)/100:Number(draft[a.id]||0)}))
  if(amounts.some(x=>!Number.isFinite(x.value)||x.value<0)){setError('Chaque valeur doit être positive ou nulle.');return}
  if(mode==='global'&&Math.abs(Object.values(draft).reduce((s,x)=>s+Number(x||0),0)-100)>0.01){setError('La somme des pourcentages doit être égale à 100 %.');return}
  setBusy(true);setError('')
  try{
   for(const {a,value} of amounts){
    const {data:previous,error:pe}=await supabase.from('valorisations').select('id,version,quantite,actif_id,date_valorisation').eq('foyer_id',foyerId).eq('actif_id',a.id).eq('date_valorisation',date).eq('est_courante',true).maybeSingle()
    if(pe)throw pe
    if(previous&&(previous.actif_id!==a.id||previous.date_valorisation!==date))throw new Error('La valorisation précédente ne correspond pas au fonds et à la date sélectionnés.')
    const {error:ie}=await supabase.from('valorisations').insert({foyer_id:foyerId,actif_id:a.id,date_valorisation:date,valeur_totale:value,quantite:previous?.quantite??null,prix_unitaire:null,origine:'manuelle',version:previous?previous.version+1:1,valorisation_precedente_id:previous?.id??null,commentaire:'Mise à jour portefeuille assurance-vie',created_by:userId})
    if(ie)throw ie
   }
   setShowUpdate(false);await load()
  }catch(e){setError(e instanceof Error?e.message:'Erreur de sauvegarde')}finally{setBusy(false)}
 }
 async function addFund(e:React.FormEvent){
  e.preventDefault();if(!supabase)return;setBusy(true);setError('')
  const {error:e1}=await supabase.from('actifs').insert({foyer_id:foyerId,compte_id:account.id,nom:name.trim(),type_actif:'fonds',code_isin:isin.trim()||null,unite_quantite:'part',est_cotable:false,created_by:userId})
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
 async function archiveFund(id:string){
  if(!supabase||!confirm('Archiver ce fonds ? Son historique sera conservé.'))return
  const {error:e}=await supabase.from('actifs').update({archived_at:new Date().toISOString(),est_actif:false}).eq('id',id)
  if(e)setError(e.message);else await load()
 }
 return <div className="module-page">
  <div className="page-heading"><div><span className="eyebrow">ÉPARGNE & INVESTISSEMENTS</span><h1>Assurance-vie {account.nom.replace(/^Assurance vie\s*/i,'')}</h1><p className="muted">Suivi du capital investi et de la valorisation détaillée des supports.</p></div><div className="row"><button className="secondary-action" onClick={()=>void load()}><RefreshCw size={15}/> Actualiser</button><button className="primary-action" onClick={openUpdate}>Mettre à jour</button></div></div>
  <div className="tab-strip">{['placements','dca','crypto','analyse','av-pierre','av-marion'].map(t=><button key={t} className={t===(account.nom.toLowerCase().includes('marion')?'av-marion':'av-pierre')?'selected':''} onClick={()=>onTabChange(t)}>{t==='dca'?'DCA':t==='crypto'?'Crypto':t==='analyse'?'Analyse':t==='av-pierre'?'AV Pierre':t==='av-marion'?'AV Marion':'Placements'}</button>)}</div>
  {error&&<div className="error-box">{error}</div>}
  <section className="metrics-grid"><article className="metric-card"><div className="metric-icon blue"><TrendingUp size={18}/></div><span className="metric-label">Capital investi (opérations)</span><strong className="metric-value">{eur(invested)}</strong></article><article className="metric-card"><span className="metric-label">Valeur actuelle du contrat</span><strong className="metric-value">{eur(totalValue)}</strong></article><article className="metric-card"><span className="metric-label">Plus / moins-value indicative</span><strong className={'metric-value '+(totalValue-invested>=0?'positive':'negative')}>{eur(totalValue-invested)}</strong></article></section>
  <section className="surface"><div className="surface-heading"><div><h2>Portefeuille</h2><p>{assets.length} fonds · valorisation au {([...values.map(v=>v.date_valorisation)].sort().slice(-1)[0]||'—')}</p></div><button className="secondary-action" onClick={()=>setShowAdd(true)}><Plus size={15}/> Ajouter un fonds</button></div>
   <div className="operation-list">{current.map(({asset,value,valuation},index)=><article className={"operation-row reorderable-row"+(draggedId===asset.id?' is-dragging':'')} key={asset.id} draggable onDragStart={e=>{setDraggedId(asset.id);e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',asset.id)}} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const id=e.dataTransfer.getData('text/plain')||draggedId;if(id)moveAsset(id,asset.id);setDraggedId(null)}} onDragEnd={()=>setDraggedId(null)}><span className="drag-handle" title="Glisser pour réordonner"><GripVertical size={18}/></span><div className="operation-main"><b>{asset.nom}</b><small>{asset.code_isin||'Sans ISIN'} · {valuation?.date_valorisation||'Non valorisé'}</small></div><strong>{eur(Number(value))}</strong><div className="order-actions"><button className="icon-btn" title="Monter" disabled={index===0} onClick={()=>shiftAsset(asset.id,-1)}><ChevronUp size={15}/></button><button className="icon-btn" title="Descendre" disabled={index===assets.length-1} onClick={()=>shiftAsset(asset.id,1)}><ChevronDown size={15}/></button></div><button className="icon-btn" title="Archiver le fonds" onClick={()=>void archiveFund(asset.id)}><Archive size={15}/></button></article>)}{!assets.length&&<div className="empty-state">Aucun fonds enregistré pour ce contrat.</div>}</div>
  </section>
  {showUpdate&&<div className="modal-backdrop" onClick={()=>setShowUpdate(false)}><form className="modal-card" onClick={e=>e.stopPropagation()} onSubmit={saveUpdate}><h2>Mise à jour du portefeuille</h2><label>Date de valorisation<input type="date" required value={date} onChange={e=>setDate(e.target.value)}/></label><div className="segmented-control"><button type="button" className={mode==='global'?'selected':''} onClick={()=>setMode('global')}>Montant global + ventilation</button><button type="button" className={mode==='individual'?'selected':''} onClick={()=>setMode('individual')}>Valeur par fonds</button></div>{mode==='global'&&<label>Montant global du contrat (€)<input type="number" min="0" step="0.01" value={total} onChange={e=>setTotal(e.target.value)} required/></label>}<h3>Ventilation par fonds</h3>{assets.map(a=><label key={a.id}>{a.nom}<div className="row"><input type="number" min="0" max={mode==='global'?100:undefined} step="0.01" value={draft[a.id]??''} onChange={e=>setDraft(old=>({...old,[a.id]:e.target.value}))}/>{mode==='global'&&<span className="muted">% · {eur(Number(total||0)*Number(draft[a.id]||0)/100)}</span>}</div></label>)}{mode==='global'&&<p className="muted">Total ventilé : <b>{Object.values(draft).reduce((s,x)=>s+Number(x||0),0).toFixed(2)} %</b> · Montant réparti : <b>{eur(Number(total||0))}</b>. La somme des pourcentages doit être égale à 100 %.</p>}<div className="modal-actions"><button type="button" className="secondary-action" onClick={()=>setShowUpdate(false)}>Annuler</button><button className="primary-action" disabled={busy||!assets.length}>{busy?'Enregistrement…':'Enregistrer les valeurs'}</button></div></form></div>}
  {showAdd&&<div className="modal-backdrop" onClick={()=>setShowAdd(false)}><form className="modal-card" onClick={e=>e.stopPropagation()} onSubmit={addFund}><h2>Ajouter un fonds</h2><label>Nom du fonds<input required value={name} onChange={e=>setName(e.target.value)}/></label><label>Code ISIN (facultatif)<input value={isin} onChange={e=>setIsin(e.target.value)}/></label><div className="modal-actions"><button type="button" className="secondary-action" onClick={()=>setShowAdd(false)}>Annuler</button><button className="primary-action" disabled={busy}>Ajouter</button></div></form></div>}
 </div>
}
