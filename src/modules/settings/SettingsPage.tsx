import {useEffect,useState} from 'react'
import {Archive,Plus,RefreshCw,GripVertical} from 'lucide-react'
import {supabase} from '../../../supabase'

type C={id:string;nom:string;type:string;systeme:boolean;actif:boolean;archived_at:string|null}
type R={id:string;nom:string;valeur_recherche:string;categorie_id:string;priorite:number}
type AccountOrder={id:string;nom:string;ordre_affichage:number}

export default function SettingsPage({foyerId,accounts,onAccountsUpdated}:{foyerId:string;accounts:AccountOrder[];onAccountsUpdated:()=>void}){
 const [tab,setTab]=useState('categories')
 const [cats,setCats]=useState<C[]>([])
 const [rules,setRules]=useState<R[]>([])
 const [name,setName]=useState('')
 const [type,setType]=useState('mixte')
 const [rule,setRule]=useState('')
 const [match,setMatch]=useState('')
 const [cat,setCat]=useState('')
 const [err,setErr]=useState('')
 const [accountOrder,setAccountOrder]=useState<AccountOrder[]>([])
 const [draggedId,setDraggedId]=useState<string|null>(null)
 const [savingOrder,setSavingOrder]=useState(false)

 async function load(){
  if(!supabase)return
  const [c,r]=await Promise.all([
   supabase.from('categories').select('id,nom,type,systeme,actif,archived_at').or('foyer_id.is.null,foyer_id.eq.'+foyerId).order('nom'),
   supabase.from('regles_categorisation').select('id,nom,valeur_recherche,categorie_id,priorite').eq('foyer_id',foyerId).is('archived_at',null).order('priorite',{ascending:false})
  ])
  if(c.error)setErr(c.error.message);else setCats(c.data??[])
  if(r.error)setErr(r.error.message);else setRules(r.data??[])
 }
 useEffect(()=>{void load()},[foyerId])
 useEffect(()=>{setAccountOrder([...accounts].sort((a,b)=>a.ordre_affichage-b.ordre_affichage||a.nom.localeCompare(b.nom,'fr')))},[accounts])

 function moveAccount(targetId:string){
  if(!draggedId||draggedId===targetId)return
  setAccountOrder(old=>{
   const next=[...old]
   const from=next.findIndex(x=>x.id===draggedId)
   const to=next.findIndex(x=>x.id===targetId)
   if(from<0||to<0)return old
   const [item]=next.splice(from,1)
   next.splice(to,0,item)
   return next
  })
 }
 async function saveAccountOrder(){
  if(!supabase||!draggedId)return
  const client=supabase
  setDraggedId(null)
  setSavingOrder(true)
  const results=await Promise.all(accountOrder.map((a,i)=>client.from('comptes').update({ordre_affichage:(i+1)*10}).eq('foyer_id',foyerId).eq('id',a.id)))
  const failed=results.find(x=>x.error)
  if(failed?.error)setErr(failed.error.message)
  else onAccountsUpdated()
  setSavingOrder(false)
 }
 async function addCat(){
  if(!supabase||!name.trim())return
  const {error}=await supabase.from('categories').insert({foyer_id:foyerId,nom:name.trim(),type,actif:true,systeme:false})
  if(error)setErr(error.message);else{setName('');void load()}
 }
 async function archive(c:C){
  if(!supabase||c.systeme)return
  const isArchived=!!c.archived_at
  const {error}=await supabase.from('categories').update({actif:isArchived,archived_at:isArchived?null:new Date().toISOString()}).eq('id',c.id)
  if(error)setErr(error.message);else void load()
 }
 async function addRule(){
  if(!supabase||!rule.trim()||!match.trim()||!cat)return
  const {error}=await supabase.from('regles_categorisation').insert({foyer_id:foyerId,nom:rule.trim(),critere:'libelle',valeur_recherche:match.trim(),mode_correspondance:'contient',categorie_id:cat,priorite:100,actif:true})
  if(error)setErr(error.message);else{setRule('');setMatch('');void load()}
 }
 async function archiveRule(r:R){
  if(!supabase)return
  const {error}=await supabase.from('regles_categorisation').update({actif:false,archived_at:new Date().toISOString()}).eq('id',r.id)
  if(error)setErr(error.message);else void load()
 }

 return <div className="module-page">
  <div className="page-heading">
   <div><span className="eyebrow">CONFIGURATION</span><h1>Paramètres</h1><p className="muted">Catégories, règles automatiques et ordre des comptes.</p></div>
   <button className="secondary-action" onClick={()=>void load()}><RefreshCw size={14}/> Actualiser</button>
  </div>
  <div className="tab-strip">
   <button className={tab==='categories'?'selected':''} onClick={()=>setTab('categories')}>Catégories</button>
   <button className={tab==='rules'?'selected':''} onClick={()=>setTab('rules')}>Règles de catégorisation</button>
   <button className={tab==='order'?'selected':''} onClick={()=>setTab('order')}>Ordre des comptes</button>
  </div>
  {err&&<div className="error-box">{err}</div>}
  {tab==='categories'?<section className="surface">
   <h2>Catégories</h2>
   <div className="module-form-grid">
    <label>Nom<input value={name} onChange={e=>setName(e.target.value)} placeholder="Nouvelle catégorie"/></label>
    <label>Type<select value={type} onChange={e=>setType(e.target.value)}><option value="mixte">Mixte</option><option value="depense">Dépense</option><option value="revenu">Revenu</option></select></label>
    <button className="primary-action" onClick={()=>void addCat()}><Plus size={14}/> Ajouter</button>
   </div>
   {cats.map(c=><div className="data-card" key={c.id}><div><b>{c.nom}</b><small>{c.type} · {c.systeme?'Système':'Personnalisée'}</small></div><strong>{c.archived_at?'Archivée':c.actif?'Active':'Inactive'}</strong>{!c.systeme&&<button className="icon-btn" title="Archiver / restaurer" onClick={()=>void archive(c)}><Archive size={14}/></button>}</div>)}
  </section>:tab==='rules'?<section className="surface">
   <h2>Règles automatiques</h2>
   <div className="module-form-grid">
    <label>Nom de règle<input value={rule} onChange={e=>setRule(e.target.value)} placeholder="Ex. Abonnement"/></label>
    <label>Libellé à détecter<input value={match} onChange={e=>setMatch(e.target.value)} placeholder="Ex. EDF"/></label>
    <label>Catégorie<select value={cat} onChange={e=>setCat(e.target.value)}><option value="">Choisir</option>{cats.filter(c=>c.actif&&!c.archived_at).map(c=><option key={c.id} value={c.id}>{c.nom}</option>)}</select></label>
    <button className="primary-action" onClick={()=>void addRule()}><Plus size={14}/> Ajouter</button>
   </div>
   {rules.map(r=><div className="data-card" key={r.id}><div><b>{r.nom}</b><small>Contient « {r.valeur_recherche} » · {cats.find(c=>c.id===r.categorie_id)?.nom??'Catégorie'}</small></div><strong>Priorité {r.priorite}</strong><button className="icon-btn" onClick={()=>void archiveRule(r)} title="Archiver"><Archive size={14}/></button></div>)}
  </section>:<section className="surface">
   <div className="surface-heading">
    <div><h2>Ordre des comptes</h2><p>Maintiens un compte appuyé puis fais-le glisser à sa nouvelle place. Cet ordre sera repris dans les différents onglets.</p></div>
    <span className="muted">{savingOrder?'Enregistrement…':'Glisser-déposer'}</span>
   </div>
   <div className="account-order-list">
    {accountOrder.map((a,i)=><div key={a.id} className={'account-order-row '+(draggedId===a.id?'dragging':'')} onPointerDown={()=>setDraggedId(a.id)} onPointerEnter={()=>moveAccount(a.id)} onPointerUp={()=>void saveAccountOrder()} onPointerCancel={()=>void saveAccountOrder()} style={{touchAction:'none'}}>
     <GripVertical size={18}/><b>{a.nom}</b><span className="muted">{i+1}</span>
    </div>)}
   </div>
  </section>}
 </div>
}
