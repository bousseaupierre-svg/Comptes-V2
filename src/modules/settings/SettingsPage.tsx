import {useEffect,useMemo,useState} from 'react'
import {Archive,Plus,RefreshCw,GripVertical,Pencil,Check,X,ChevronDown,ChevronRight,RotateCcw} from 'lucide-react'
import {supabase} from '../../../supabase'

type C={id:string;nom:string;type:string;systeme:boolean;actif:boolean;archived_at:string|null;categorie_parent_id:string|null}
type R={id:string;nom:string;valeur_recherche:string;categorie_id:string;priorite:number;mode_correspondance:string;actif:boolean;archived_at:string|null}
type AccountOrder={id:string;nom:string;ordre_affichage:number}

export default function SettingsPage({foyerId,accounts,onAccountsUpdated}:{foyerId:string;accounts:AccountOrder[];onAccountsUpdated:()=>void}){
 const [tab,setTab]=useState('categories')
 const [cats,setCats]=useState<C[]>([])
 const [rules,setRules]=useState<R[]>([])
 const [name,setName]=useState('')
 const [type,setType]=useState('mixte')
 const [parentForNew,setParentForNew]=useState('')
 const [newSub,setNewSub]=useState<Record<string,string>>({})
 const [ruleName,setRuleName]=useState('')
 const [match,setMatch]=useState('')
 const [target,setTarget]=useState('')
 const [mode,setMode]=useState('contient')
 const [priority,setPriority]=useState('100')
 const [editingCategory,setEditingCategory]=useState<string|null>(null)
 const [editingName,setEditingName]=useState('')
 const [editingRule,setEditingRule]=useState<string|null>(null)
 const [editingRuleName,setEditingRuleName]=useState('')
 const [editingKeyword,setEditingKeyword]=useState('')
 const [editingTarget,setEditingTarget]=useState('')
 const [editingMode,setEditingMode]=useState('contient')
 const [editingPriority,setEditingPriority]=useState('100')
 const [expanded,setExpanded]=useState<string[]>([])
 const [showArchived,setShowArchived]=useState(false)
 const [err,setErr]=useState('')
 const [accountOrder,setAccountOrder]=useState<AccountOrder[]>([])
 const [draggedId,setDraggedId]=useState<string|null>(null)
 const [savingOrder,setSavingOrder]=useState(false)
 const parents=useMemo(()=>cats.filter(c=>!c.categorie_parent_id),[cats])
 const children=(id:string)=>cats.filter(c=>c.categorie_parent_id===id)
 const activeCats=cats.filter(c=>c.actif&&!c.archived_at)
 const targetOptions=useMemo(()=>activeCats.flatMap(c=>[{id:c.id,label:c.nom},...activeCats.filter(x=>x.categorie_parent_id===c.id).map(x=>({id:x.id,label:c.nom+' › '+x.nom}))]),[cats])
 async function load(){
  if(!supabase)return
  setErr('')
  const [c,r]=await Promise.all([
   supabase.from('categories').select('id,nom,type,systeme,actif,archived_at,categorie_parent_id').or('foyer_id.is.null,foyer_id.eq.'+foyerId).order('nom'),
   supabase.from('regles_categorisation').select('id,nom,valeur_recherche,categorie_id,priorite,mode_correspondance,actif,archived_at').eq('foyer_id',foyerId).order('priorite',{ascending:false})
  ])
  if(c.error)setErr(c.error.message);else setCats((c.data??[]) as C[])
  if(r.error)setErr(r.error.message);else setRules((r.data??[]) as R[])
 }
 useEffect(()=>{void load()},[foyerId])
 useEffect(()=>{setAccountOrder([...accounts].sort((a,b)=>a.ordre_affichage-b.ordre_affichage||a.nom.localeCompare(b.nom,'fr')))},[accounts])
 function moveAccount(targetId:string){
  if(!draggedId||draggedId===targetId)return
  setAccountOrder(old=>{const next=[...old],from=next.findIndex(x=>x.id===draggedId),to=next.findIndex(x=>x.id===targetId);if(from<0||to<0)return old;const [item]=next.splice(from,1);next.splice(to,0,item);return next})
 }
 async function saveAccountOrder(){
  if(!supabase||!draggedId)return
  const client=supabase;setDraggedId(null);setSavingOrder(true)
  const results=await Promise.all(accountOrder.map((a,i)=>client.from('comptes').update({ordre_affichage:(i+1)*10}).eq('foyer_id',foyerId).eq('id',a.id)))
  const failed=results.find(x=>x.error)
  if(failed?.error)setErr(failed.error.message);else onAccountsUpdated()
  setSavingOrder(false)
 }
 async function addCategory(){
  if(!supabase||!name.trim())return
  const {error}=await supabase.from('categories').insert({foyer_id:foyerId,nom:name.trim(),type,actif:true,systeme:false,categorie_parent_id:parentForNew||null})
  if(error)setErr(error.message);else{setName('');setParentForNew('');void load()}
 }
 async function addSubcategory(parent:C){
  if(!supabase)return
  const value=(newSub[parent.id]??'').trim();if(!value)return
  const {error}=await supabase.from('categories').insert({foyer_id:foyerId,nom:value,type:parent.type,actif:true,systeme:false,categorie_parent_id:parent.id})
  if(error)setErr(error.message);else{setNewSub(old=>({...old,[parent.id]:''}));setExpanded(old=>old.includes(parent.id)?old:[...old,parent.id]);void load()}
 }
 async function saveCategoryName(c:C){
  if(!supabase)return
  const value=editingName.trim();if(!value){setErr('Le nom ne peut pas être vide.');return}
  const {error}=await supabase.from('categories').update({nom:value}).eq('id',c.id).eq('foyer_id',foyerId)
  if(error)setErr(error.message);else{setEditingCategory(null);setEditingName('');void load()}
 }
 async function archiveCategory(c:C){
  if(!supabase||c.systeme)return
  const restoring=!!c.archived_at
  const ids=[c.id,...children(c.id).map(x=>x.id)]
  if(!restoring&&!window.confirm('Archiver « '+c.nom+' » et ses sous-catégories ? Les opérations historiques conserveront leur classement.'))return
  const stamp=restoring?null:new Date().toISOString()
  const {error}=await supabase.from('categories').update({actif:restoring,archived_at:stamp}).in('id',ids).eq('foyer_id',foyerId)
  if(error){setErr(error.message);return}
  if(!restoring){const {error:ruleError}=await supabase.from('regles_categorisation').update({actif:false,archived_at:stamp}).eq('foyer_id',foyerId).in('categorie_id',ids);if(ruleError)setErr(ruleError.message)}
  void load()
 }
 async function addRule(){
  if(!supabase||!match.trim()||!target)return
  const {error}=await supabase.from('regles_categorisation').insert({foyer_id:foyerId,nom:ruleName.trim()||match.trim(),critere:'libelle',valeur_recherche:match.trim(),mode_correspondance:mode,categorie_id:target,priorite:Number(priority)||100,actif:true})
  if(error)setErr(error.message);else{setRuleName('');setMatch('');setTarget('');setMode('contient');setPriority('100');void load()}
 }
 function beginEditRule(r:R){setEditingRule(r.id);setEditingRuleName(r.nom);setEditingKeyword(r.valeur_recherche);setEditingTarget(r.categorie_id);setEditingMode(r.mode_correspondance);setEditingPriority(String(r.priorite))}
 async function saveRule(r:R){
  if(!supabase||!editingKeyword.trim()||!editingTarget)return
  const {error}=await supabase.from('regles_categorisation').update({nom:editingRuleName.trim()||editingKeyword.trim(),valeur_recherche:editingKeyword.trim(),categorie_id:editingTarget,mode_correspondance:editingMode,priorite:Number(editingPriority)||100}).eq('id',r.id).eq('foyer_id',foyerId)
  if(error)setErr(error.message);else{setEditingRule(null);void load()}
 }
 async function archiveRule(r:R){
  if(!supabase)return
  const restoring=!!r.archived_at
  const {error}=await supabase.from('regles_categorisation').update({actif:restoring,archived_at:restoring?null:new Date().toISOString()}).eq('id',r.id).eq('foyer_id',foyerId)
  if(error)setErr(error.message);else void load()
 }
 const categoryLabel=(id:string)=>targetOptions.find(x=>x.id===id)?.label??'Catégorie archivée'
 const visibleCategories=parents.filter(c=>showArchived||(!c.archived_at&&c.actif))
 const visibleRules=rules.filter(r=>showArchived||(!r.archived_at&&r.actif))
 return <div className="module-page">
  <div className="page-heading"><div><span className="eyebrow">CONFIGURATION</span><h1>Paramètres</h1><p className="muted">Gestion manuelle des catégories, sous-catégories et règles automatiques.</p></div><button className="secondary-action" onClick={()=>void load()}><RefreshCw size={14}/> Actualiser</button></div>
  <div className="tab-strip"><button className={tab==='categories'?'selected':''} onClick={()=>setTab('categories')}>Catégories</button><button className={tab==='rules'?'selected':''} onClick={()=>setTab('rules')}>Règles de catégorisation</button><button className={tab==='order'?'selected':''} onClick={()=>setTab('order')}>Ordre des comptes</button></div>
  {err&&<div className="error-box">{err}</div>}
  {tab==='categories'?<section className="surface">
   <div className="surface-heading"><div><h2>Catégories et sous-catégories</h2><p className="muted">Développe une catégorie pour gérer ses sous-catégories. Les changements sont répercutés automatiquement dans les sélecteurs.</p></div><label className="muted"><input type="checkbox" checked={showArchived} onChange={e=>setShowArchived(e.target.checked)}/> Afficher les catégories archivées</label></div>
   <div className="module-form-grid">
    <label>Nom<input value={name} onChange={e=>setName(e.target.value)} placeholder="Nouvelle catégorie"/></label>
    <label>Type<select value={type} onChange={e=>setType(e.target.value)}><option value="mixte">Mixte</option><option value="depense">Dépense</option><option value="revenu">Revenu</option></select></label>
    <label>Rattacher à une catégorie<select value={parentForNew} onChange={e=>setParentForNew(e.target.value)}><option value="">Catégorie principale</option>{activeCats.filter(c=>!c.categorie_parent_id).map(c=><option key={c.id} value={c.id}>{c.nom}</option>)}</select></label>
    <button className="primary-action" onClick={()=>void addCategory()}><Plus size={14}/> Ajouter</button>
   </div>
   <div className="category-management-list">
    {visibleCategories.map(c=><div className="category-management-card" key={c.id}>
     <div className="category-management-heading">
      <button className="category-expand" onClick={()=>setExpanded(old=>old.includes(c.id)?old.filter(x=>x!==c.id):[...old,c.id])}>{expanded.includes(c.id)?<ChevronDown size={16}/>:<ChevronRight size={16}/>}</button>
      {editingCategory===c.id?<><input value={editingName} onChange={e=>setEditingName(e.target.value)} aria-label="Nom de catégorie"/><button className="icon-btn" onClick={()=>void saveCategoryName(c)} title="Enregistrer"><Check size={15}/></button><button className="icon-btn" onClick={()=>setEditingCategory(null)} title="Annuler"><X size={15}/></button></>:<><div className="category-management-title"><b>{c.nom}</b><small>{c.type} · {c.systeme?'Système':'Personnalisée'} · {c.archived_at?'Archivée':'Active'}</small></div>{!c.systeme&&<><button className="icon-btn" title="Renommer" onClick={()=>{setEditingCategory(c.id);setEditingName(c.nom)}}><Pencil size={14}/></button><button className="icon-btn" title={c.archived_at?'Restaurer':'Archiver'} onClick={()=>void archiveCategory(c)}>{c.archived_at?<RotateCcw size={14}/>:<Archive size={14}/>}</button></>}</>}
     </div>
     {expanded.includes(c.id)&&<div className="category-management-children">
      {children(c.id).filter(x=>showArchived||(!x.archived_at&&x.actif)).map(s=><div className="category-management-child" key={s.id}>
       {editingCategory===s.id?<><input value={editingName} onChange={e=>setEditingName(e.target.value)} aria-label="Nom de sous-catégorie"/><button className="icon-btn" onClick={()=>void saveCategoryName(s)}><Check size={15}/></button><button className="icon-btn" onClick={()=>setEditingCategory(null)}><X size={15}/></button></>:<><span>{s.nom}{s.archived_at?' · Archivée':''}</span>{!s.systeme&&<><button className="icon-btn" title="Renommer" onClick={()=>{setEditingCategory(s.id);setEditingName(s.nom)}}><Pencil size={13}/></button><button className="icon-btn" title={s.archived_at?'Restaurer':'Archiver'} onClick={()=>void archiveCategory(s)}>{s.archived_at?<RotateCcw size={13}/>:<Archive size={13}/>}</button></>}</>}
      </div>)}
      <div className="category-add-sub"><input value={newSub[c.id]??''} onChange={e=>setNewSub(old=>({...old,[c.id]:e.target.value}))} placeholder={'Nouvelle sous-catégorie de '+c.nom}/><button className="secondary-action" onClick={()=>void addSubcategory(c)}><Plus size={13}/> Ajouter</button></div>
     </div>}
    </div>)}
    {!visibleCategories.length&&<p className="muted">Aucune catégorie.</p>}
   </div>
  </section>:tab==='rules'?<section className="surface">
   <div className="surface-heading"><div><h2>Règles d'affectation automatique</h2><p className="muted">Le mot-clé le plus précis doit être prioritaire. Les règles peuvent être modifiées ou archivées.</p></div><label className="muted"><input type="checkbox" checked={showArchived} onChange={e=>setShowArchived(e.target.checked)}/> Afficher les règles archivées</label></div>
   <div className="module-form-grid">
    <label>Nom de règle<input value={ruleName} onChange={e=>setRuleName(e.target.value)} placeholder="Ex. Abonnement Netflix"/></label>
    <label>Mot-clé du libellé<input value={match} onChange={e=>setMatch(e.target.value)} placeholder="Ex. NETFLIX"/></label>
    <label>Correspondance<select value={mode} onChange={e=>setMode(e.target.value)}><option value="contient">Contient</option><option value="commence">Commence par</option><option value="egal">Égal à</option></select></label>
    <label>Catégorie cible<select value={target} onChange={e=>setTarget(e.target.value)}><option value="">Choisir</option>{targetOptions.map(x=><option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
    <label>Priorité<input type="number" value={priority} onChange={e=>setPriority(e.target.value)}/></label>
    <button className="primary-action" onClick={()=>void addRule()}><Plus size={14}/> Ajouter la règle</button>
   </div>
   <div className="category-management-list">
    {visibleRules.map(r=><div className="data-card category-rule-card" key={r.id}>
     {editingRule===r.id?<><div className="category-rule-edit"><label>Nom<input value={editingRuleName} onChange={e=>setEditingRuleName(e.target.value)}/></label><label>Mot-clé<input value={editingKeyword} onChange={e=>setEditingKeyword(e.target.value)}/></label><label>Correspondance<select value={editingMode} onChange={e=>setEditingMode(e.target.value)}><option value="contient">Contient</option><option value="commence">Commence par</option><option value="egal">Égal à</option></select></label><label>Catégorie cible<select value={editingTarget} onChange={e=>setEditingTarget(e.target.value)}>{targetOptions.map(x=><option key={x.id} value={x.id}>{x.label}</option>)}</select></label><label>Priorité<input type="number" value={editingPriority} onChange={e=>setEditingPriority(e.target.value)}/></label></div><button className="icon-btn" title="Enregistrer" onClick={()=>void saveRule(r)}><Check size={15}/></button><button className="icon-btn" title="Annuler" onClick={()=>setEditingRule(null)}><X size={15}/></button></>:<><div><b>{r.nom}</b><small>{r.mode_correspondance} « {r.valeur_recherche} » · {categoryLabel(r.categorie_id)} · priorité {r.priorite}{r.archived_at?' · Archivée':''}</small></div><button className="icon-btn" title="Modifier" onClick={()=>beginEditRule(r)}><Pencil size={14}/></button><button className="icon-btn" title={r.archived_at?'Restaurer':'Archiver'} onClick={()=>void archiveRule(r)}>{r.archived_at?<RotateCcw size={14}/>:<Archive size={14}/>}</button></>}
    </div>)}
    {!visibleRules.length&&<p className="muted">Aucune règle.</p>}
   </div>
  </section>:<section className="surface">
   <div className="surface-heading"><div><h2>Ordre des comptes</h2><p>Maintiens un compte appuyé puis fais-le glisser à sa nouvelle place. Cet ordre sera repris dans les différents onglets.</p></div><span className="muted">{savingOrder?'Enregistrement…':'Glisser-déposer'}</span></div>
   <div className="account-order-list">{accountOrder.map((a,i)=><div key={a.id} className={'account-order-row '+(draggedId===a.id?'dragging':'')} onPointerDown={()=>setDraggedId(a.id)} onPointerEnter={()=>moveAccount(a.id)} onPointerUp={()=>void saveAccountOrder()} onPointerCancel={()=>void saveAccountOrder()} style={{touchAction:'none'}}><GripVertical size={18}/><b>{a.nom}</b><span className="muted">{i+1}</span></div>)}</div>
  </section>}
 </div>
}
