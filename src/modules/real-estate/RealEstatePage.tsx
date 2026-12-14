import {useCallback,useEffect,useMemo,useState} from 'react'
import {Building2,RefreshCw,Plus} from 'lucide-react'
import {supabase} from '../../../supabase'
type AccountOrder={id:string;ordre_affichage:number}
type Property={id:string;nom:string;compte_id:string|null;type_bien:string;ville:string|null;mode_detention:string;statut:string;notes:string|null;date_acquisition:string|null;quote_part?:number}
type Value={id?:string;bien_id:string;date_valorisation:string;valeur:number;version?:number}
type Loan={id:string;bien_id:string;nom:string;mensualite_hors_assurance:number|null;assurance_mensuelle:number|null;crd_note?:number;monthly_note?:number|null;source_note?:boolean}
type Due={pret_id:string;date_echeance:string;montant_mensualite:number;capital_restant_du:number|null}
type Rent={bien_id:string;montant:number;date_revenu:string;libelle:string}
type RecurringRent={libelle:string;montant:number;jour:number|null}
type PropertyAssetValue={compte_id:string;date_valorisation:string;valeur_totale:number}
const norm=(s:string)=>s.toLocaleLowerCase('fr').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'')
const eur=(n:number)=>new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(n)
const today=()=>new Date().toISOString().slice(0,10)
const noteAmount=(notes:string|null,label:string)=>{const m=notes?.match(new RegExp(label+'\\s+([0-9 .]+(?:,[0-9]{1,2})?)\\s*€','i'));return m?Number(m[1].replace(/[ .]/g,'').replace(',','.')):null}
const noteValue=(s:string|null)=>{const m=s?.match(/valeur(?: totale)? de référence\s+([0-9][0-9 .]*(?:,[0-9]{1,2})?)\s*€/i);return m?Number(m[1].replace(/[ .]/g,'').replace(',','.')):null}
export default function RealEstatePage({foyerId,userId,accounts}:{foyerId:string;userId:string;accounts:AccountOrder[]}){
 const [properties,setProperties]=useState<Property[]>([]),[values,setValues]=useState<Value[]>([]),[propertyAssetValues,setPropertyAssetValues]=useState<PropertyAssetValue[]>([]),[loans,setLoans]=useState<Loan[]>([]),[dues,setDues]=useState<Due[]>([]),[rents,setRents]=useState<Rent[]>([]),[recurringRents,setRecurringRents]=useState<RecurringRent[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[selected,setSelected]=useState<Property|null>(null),[date,setDate]=useState(today()),[amount,setAmount]=useState('')
 const load=useCallback(async()=>{
  if(!supabase)return
  setBusy(true);setError('')
  const [p,v,l,r,cr]=await Promise.all([
   supabase.from('biens_immobiliers').select('id,nom,compte_id,type_bien,ville,mode_detention,statut,notes,date_acquisition').eq('foyer_id',foyerId).is('archived_at',null).order('nom'),
   supabase.from('valorisation_immobilieres').select('id,bien_id,date_valorisation,valeur,version').eq('foyer_id',foyerId).eq('est_courante',true).order('date_valorisation',{ascending:false}),
   supabase.from('prets_immobiliers').select('id,bien_id,nom,mensualite_hors_assurance,assurance_mensuelle').eq('foyer_id',foyerId).is('archived_at',null),
   supabase.from('revenus_immobiliers').select('bien_id,montant,date_revenu,libelle').eq('foyer_id',foyerId).order('date_revenu',{ascending:false}),
   supabase.from('charges_recurrentes').select('libelle,montant,jour').eq('foyer_id',foyerId).eq('actif',true).eq('ignore',false).ilike('libelle','%loyer%')
  ])
  for(const x of [p,v,l,r,cr])if(x.error)setError(x.error.message)
  const propertyRows=(p.data??[]) as Property[],realLoanRows=(l.data??[]) as Loan[]
  const propertyAccountIds=propertyRows.map(x=>x.compte_id).filter((x):x is string=>!!x)
  if(propertyAccountIds.length){const shares=await supabase.from('comptes_proprietaires').select('compte_id,quote_part').eq('foyer_id',foyerId).in('compte_id',propertyAccountIds);if(shares.error)setError(shares.error.message);const totals=new Map<string,number>();for(const row of shares.data??[])totals.set(row.compte_id,(totals.get(row.compte_id)??0)+Number(row.quote_part||0));for(const property of propertyRows)property.quote_part=property.compte_id?(totals.get(property.compte_id)||100):100}
  const noteLoans:Loan[]=propertyRows.filter(property=>!realLoanRows.some(loan=>loan.bien_id===property.id)).flatMap(property=>{const crd=noteAmount(property.notes,'CRD source');return crd===null?[]:[{id:'fiche-'+property.id,bien_id:property.id,nom:'Financement (fiche du bien)',mensualite_hors_assurance:noteAmount(property.notes,'mensualité'),assurance_mensuelle:null,crd_note:crd,monthly_note:noteAmount(property.notes,'mensualité'),source_note:true}]})
  const loanRows=[...realLoanRows,...noteLoans]
  setProperties(propertyRows);setValues((v.data??[]) as Value[]);setLoans(loanRows);setRents((r.data??[]) as Rent[]);setRecurringRents((cr.data??[]) as RecurringRent[])
  if(realLoanRows.length){
   const d=await supabase.from('echeances_prets').select('pret_id,date_echeance,montant_mensualite,capital_restant_du').eq('foyer_id',foyerId).in('pret_id',realLoanRows.map(x=>x.id)).lte('date_echeance',today()).order('date_echeance',{ascending:false})
   if(d.error)setError(d.error.message);setDues((d.data??[]) as Due[])
  }else setDues([])
  const accountIds=propertyRows.map(x=>x.compte_id).filter((x):x is string=>!!x)
  if(accountIds.length){
   const a=await supabase.from('actifs').select('id,compte_id').eq('foyer_id',foyerId).in('compte_id',accountIds).is('archived_at',null)
   if(a.error)setError(a.error.message)
   const assetIds=(a.data??[]).map((x:any)=>x.id)
   if(assetIds.length){const av=await supabase.from('valorisations').select('actif_id,date_valorisation,valeur_totale').eq('foyer_id',foyerId).eq('est_courante',true).in('actif_id',assetIds).order('date_valorisation',{ascending:false});if(av.error)setError(av.error.message);const byAsset=new Map((a.data??[]).map((x:any)=>[x.id,x.compte_id]));setPropertyAssetValues((av.data??[]).map((x:any)=>({compte_id:byAsset.get(x.actif_id),date_valorisation:x.date_valorisation,valeur_totale:Number(x.valeur_totale)})).filter((x:any)=>!!x.compte_id) as PropertyAssetValue[])}
   else setPropertyAssetValues([])
  }else setPropertyAssetValues([])
  setBusy(false)
 },[foyerId])
 useEffect(()=>{void load()},[load])
 const latest=useMemo(()=>{const m=new Map<string,Value>();for(const v of values)if(!m.has(v.bien_id))m.set(v.bien_id,v);return m},[values])
 const latestDues=useMemo(()=>{const m=new Map<string,Due>();for(const d of dues)if(!m.has(d.pret_id))m.set(d.pret_id,d);return m},[dues])
 const propertyValue=(p:Property)=>{const dedicated=latest.get(p.id);const linked=p.compte_id?propertyAssetValues.find(x=>x.compte_id===p.compte_id):undefined;return Number(dedicated?.valeur??linked?.valeur_totale??noteValue(p.notes)??0)*(p.quote_part??100)/100}
 const orderedProperties=useMemo(()=>[...properties].sort((a,b)=>{const order=new Map(accounts.map(x=>[x.id,x.ordre_affichage]));return (order.get(a.compte_id??'')??Number.MAX_SAFE_INTEGER)-(order.get(b.compte_id??'')??Number.MAX_SAFE_INTEGER)||a.nom.localeCompare(b.nom,'fr')}),[properties,accounts])

 const propertyEvolution=useMemo(()=>{const months=[...new Set(values.map(v=>v.date_valorisation.slice(0,7)))].sort();return months.map(month=>{const end=month+'-31';const totalAtMonth=properties.reduce((sum,p)=>{const v=values.filter(x=>x.bien_id===p.id&&x.date_valorisation<=end).sort((a,b)=>b.date_valorisation.localeCompare(a.date_valorisation))[0];return sum+(Number(v?.valeur??(v?0:0))||0)*(p.quote_part??100)/100},0);return {month,value:totalAtMonth}})},[values,properties])
 const propertyEvolutionMax=Math.max(1,...propertyEvolution.map(x=>x.value))
 const total=properties.reduce((s,p)=>s+propertyValue(p),0)
 const totalDebt=loans.reduce((s,l)=>{const property=properties.find(p=>p.id===l.bien_id);return s+Math.max(0,Number(latestDues.get(l.id)?.capital_restant_du??l.crd_note)||0)*(property?.quote_part??100)/100},0)
 async function save(e:React.FormEvent){
  e.preventDefault();if(!supabase||!selected)return
  setBusy(true);setError('')
  try{
   const {data:prev,error:pe}=await supabase.from('valorisation_immobilieres').select('id,version').eq('bien_id',selected.id).eq('date_valorisation',date).eq('est_courante',true).maybeSingle()
   if(pe)throw pe
   const {error:ie}=await supabase.from('valorisation_immobilieres').insert({foyer_id:foyerId,bien_id:selected.id,date_valorisation:date,valeur:Number(amount),origine:'manuelle',version:(prev?.version??0)+1,valorisation_precedente_id:prev?.id??null,created_by:userId,est_courante:true})
   if(ie)throw ie
   setSelected(null);setAmount('');await load()
  }catch(e){setError(e instanceof Error?e.message:'Erreur lors de l’enregistrement')}finally{setBusy(false)}
 }
 return <div className="module-page">
  <div className="page-heading"><div><span className="eyebrow">ACTIFS IMMOBILIERS</span><h1>Immobilier</h1><p className="muted">Valeurs, financements et revenus par bien.</p></div><button className="icon-btn" onClick={()=>void load()} aria-label="Actualiser"><RefreshCw size={16}/></button></div>
  <section className="metrics-grid"><article className="metric-card"><div className="metric-icon blue"><Building2 size={18}/></div><span className="metric-label">Valeur immobilière brute</span><strong className="metric-value">{eur(total)}</strong><small>Valorisations liées aux biens et valeurs des fiches</small></article><article className="metric-card"><span className="metric-label">Capital restant dû</span><strong className="metric-value">{eur(totalDebt)}</strong><small>Sur la base des dernières échéances passées</small></article><article className="metric-card"><span className="metric-label">Biens détenus</span><strong className="metric-value">{properties.length}</strong><small>Hors biens archivés</small></article></section>
  {error&&<div className="error-box">{error}</div>}
  <section className="surface" style={{marginTop:16}}><div className="surface-heading"><div><h2>Évolution de la valeur immobilière</h2><p>Historique des valorisations enregistrées pour les biens du foyer.</p></div></div>{propertyEvolution.length>1?<div className="wealth-axis-chart"><div className="wealth-y-axis">{[0,1,2,3,4].map(t=><span key={t}>{eur(propertyEvolutionMax*(1-t/4))}</span>)}</div><div className="wealth-plot"><svg viewBox="0 0 640 210" role="img" aria-label="Évolution de la valeur immobilière" preserveAspectRatio="none">{[0,1,2,3,4].map(t=><line key={t} x1="0" x2="640" y1={12+t*43} y2={12+t*43} stroke="currentColor" opacity=".18" strokeDasharray="3 4"/>)}<polyline fill="none" stroke="#315f91" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" points={propertyEvolution.map((p,i)=>{const x=i*640/(propertyEvolution.length-1),y=12+(propertyEvolutionMax-p.value)/propertyEvolutionMax*172;return x+','+y}).join(' ')}/></svg><div className="wealth-x-axis"><span>{propertyEvolution[0].month}</span><span>{propertyEvolution[propertyEvolution.length-1].month}</span></div></div></div>:<div className="empty-state">Historique insuffisant pour tracer une évolution immobilière.</div>}</section>
  <section className="surface">{busy?<div className="empty-state">Chargement…</div>:orderedProperties.map(p=>{const v=latest.get(p.id),linked=p.compte_id?propertyAssetValues.find(x=>x.compte_id===p.compte_id):undefined,fallback=noteValue(p.notes),ls=loans.filter(l=>l.bien_id===p.id),rent=rents.filter(r=>r.bien_id===p.id),recurring=recurringRents.find(r=>norm(r.libelle).includes(norm(p.nom)));return <article className="data-card real-estate-card" key={p.id}><div className="real-estate-info"><b>{p.nom}</b><small>{p.ville??p.type_bien} · {p.mode_detention} · {p.statut} · Quote-part {p.quote_part??100}%</small>{ls.length?ls.map(l=>{const d=latestDues.get(l.id),crd=d?.capital_restant_du??l.crd_note,payment=d?.montant_mensualite??l.monthly_note;return <small key={l.id}>{l.nom} · CRD {crd!=null?eur((Number(crd)||0)*(p.quote_part??100)/100):'non renseigné'} · mensualité {payment!=null?eur(Number(payment)||0):'—'}{l.source_note?' · fiche sans échéancier':''}</small>}):<small>Aucun prêt associé</small>}{rent.map((r,i)=><small key={i}>{r.libelle}: {eur(Number(r.montant)*(p.quote_part??100)/100)}</small>)}{recurring&&<small>Loyer récurrent prévu: {eur(Number(recurring.montant)*(p.quote_part??100)/100)}/mois · le {recurring.jour??'—'}</small>}</div><div className="data-value"><strong>{eur(propertyValue(p))}</strong><small>{v?.date_valorisation??linked?.date_valorisation??(fallback!==null?'Valeur de référence de la fiche':'Valeur non datée')}</small></div><div className="heading-actions"><button className="secondary-action" onClick={()=>{setSelected(p);setDate(today());setAmount(String(propertyValue(p)||''))}}><Plus size={14}/> Valoriser</button></div></article>})}{!busy&&!properties.length&&<div className="empty-state">Aucun bien immobilier enregistré.</div>}</section>
  {selected&&<div className="modal-backdrop" onClick={()=>setSelected(null)}><form className="modal-card" onClick={e=>e.stopPropagation()} onSubmit={save}><h2>Valoriser {selected.nom}</h2><label>Date de valorisation<input type="date" required value={date} onChange={e=>setDate(e.target.value)}/></label><label>Valeur du bien (€)<input type="number" min="0" step="0.01" required value={amount} onChange={e=>setAmount(e.target.value)}/></label><p className="muted">La nouvelle valeur est historisée ; les anciennes valorisations sont conservées.</p><div className="modal-actions"><button type="button" className="secondary-action" onClick={()=>setSelected(null)}>Annuler</button><button className="primary-action" disabled={busy}>Enregistrer</button></div></form></div>}
 </div>
}
