import {useCallback,useEffect,useMemo,useState,useRef} from 'react'
import {RefreshCw,Landmark} from 'lucide-react'
import {supabase} from '../../../supabase'
type Loan={id:string;nom:string;bien_id:string;type_pret:string;capital_initial:number;date_fin_prevue:string|null;crd_note?:number;monthly_note?:number|null;source_note?:boolean}
type Due={pret_id:string;date_echeance:string;montant_mensualite:number;capital_restant_du:number|null}
const today=()=>new Date().toISOString().slice(0,10)
const eur=(n:number)=>new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(n)
const noteAmount=(notes:string|null,label:string)=>{const m=notes?.match(new RegExp(label+'\\s+([0-9 .]+(?:,[0-9]{1,2})?)\\s*€','i'));return m?Number(m[1].replace(/[ .]/g,'').replace(',','.')):null}
export default function LoansPage({foyerId}:{foyerId:string}){
 const [loans,setLoans]=useState<Loan[]>([]),[due,setDue]=useState<Due[]>([]),[names,setNames]=useState<Record<string,string>>({}),[ownerShares,setOwnerShares]=useState<Record<string,number>>({}),[error,setError]=useState(''),[busy,setBusy]=useState(false),[selected,setSelected]=useState('all'),[scheduleLoan,setScheduleLoan]=useState<Loan|null>(null),[schedule,setSchedule]=useState<any[]>([]),[scheduleBusy,setScheduleBusy]=useState(false)
 const currentInstallmentRef=useRef<HTMLTableRowElement|null>(null)
 useEffect(()=>{if(schedule.length&&scheduleLoan)currentInstallmentRef.current?.scrollIntoView({block:'center',behavior:'auto'})},[schedule,scheduleLoan])
 const load=useCallback(async()=>{
  if(!supabase)return
  setBusy(true);setError('')
  const [l,b]=await Promise.all([
   supabase.from('prets_immobiliers').select('id,nom,bien_id,type_pret,capital_initial,date_fin_prevue').eq('foyer_id',foyerId).is('archived_at',null).order('date_fin_prevue'),
   supabase.from('biens_immobiliers').select('id,nom,notes,compte_id').eq('foyer_id',foyerId).is('archived_at',null)
  ])
  if(l.error)setError(l.error.message)
  if(b.error)setError(b.error.message)
  const realLoans=(l.data??[]) as Loan[]
  const properties=(b.data??[]) as {id:string;nom:string;notes:string|null;compte_id:string|null}[]
  const accountIds=[...new Set(properties.map(p=>p.compte_id).filter(Boolean) as string[])]
  const {data:ownerRows,error:ownerError}=accountIds.length?await supabase.from('comptes_proprietaires').select('compte_id,quote_part').in('compte_id',accountIds):{data:[],error:null}
  if(ownerError)setError(ownerError.message)
  const sharesByAccount=new Map<string,number>()
  for(const row of ownerRows??[])sharesByAccount.set(row.compte_id,(sharesByAccount.get(row.compte_id)??0)+(Number(row.quote_part)||0))
  const sharesByProperty=Object.fromEntries(properties.map(p=>[p.id,Math.min(100,Math.max(0,sharesByAccount.get(p.compte_id??'')||100))]))
  setOwnerShares(sharesByProperty)
  const noteLoans:Loan[]=properties.filter(p=>!realLoans.some(x=>x.bien_id===p.id)).flatMap(p=>{
   const crd=noteAmount(p.notes,'CRD source')
   if(crd===null)return []
   return [{id:'fiche-'+p.id,nom:'Financement (fiche du bien)',bien_id:p.id,type_pret:'Source fiche',capital_initial:crd,date_fin_prevue:null,crd_note:crd,monthly_note:noteAmount(p.notes,'mensualité'),source_note:true}]
  })
  const allLoans=[...realLoans,...noteLoans]
  setLoans(allLoans);setNames(Object.fromEntries(properties.map(p=>[p.id,p.nom])))
  if(realLoans.length){
   const d=await supabase.from('echeances_prets').select('pret_id,date_echeance,montant_mensualite,capital_restant_du').eq('foyer_id',foyerId).in('pret_id',realLoans.map(x=>x.id)).lte('date_echeance',today()).order('date_echeance',{ascending:false})
   if(d.error)setError(d.error.message);else setDue((d.data??[]) as Due[])
  }else setDue([])
  setBusy(false)
 },[foyerId])
 useEffect(()=>{void load()},[load])
 const latest=useMemo(()=>{const m=new Map<string,Due>();for(const d of due)if(!m.has(d.pret_id))m.set(d.pret_id,d);return m},[due])
 async function openSchedule(loan:Loan){setScheduleLoan(loan);setSchedule([]);if(loan.source_note)return;setScheduleBusy(true);const {data,error}=await supabase!.from('echeances_prets').select('numero_echeance,date_echeance,montant_mensualite,montant_capital,montant_interets,montant_assurance,capital_restant_du').eq('foyer_id',foyerId).eq('pret_id',loan.id).order('date_echeance');if(error)setError(error.message);else{const monthly=new Map<string,any>();for(const row of data??[])monthly.set(String(row.date_echeance).slice(0,7),row);setSchedule([...monthly.values()])}setScheduleBusy(false)}
 const shareFor=(loan:Loan)=>ownerShares[loan.bien_id]??100
 const total=loans.reduce((s,l)=>s+(Number(latest.get(l.id)?.capital_restant_du??l.crd_note)||0)*shareFor(l)/100,0)
 const monthly=loans.reduce((s,l)=>s+(Number(latest.get(l.id)?.montant_mensualite??l.monthly_note)||0)*shareFor(l)/100,0)
 const shown=selected==='all'?loans:loans.filter(l=>l.bien_id===selected)
 return <div className="module-page">
  <div className="page-heading"><div><span className="eyebrow">FINANCEMENT IMMOBILIER</span><h1>Prêts</h1><p className="muted">Capital restant dû à partir des échéances passées et des données des fiches de biens.</p></div><button className="icon-btn" onClick={()=>void load()} aria-label="Actualiser"><RefreshCw size={16}/></button></div>
  <section className="metrics-grid"><article className="metric-card"><div className="metric-icon blue"><Landmark size={18}/></div><span className="metric-label">Capital restant dû</span><strong className="metric-value">{eur(total)}</strong><small>Dernière échéance passée ou CRD de la fiche</small></article><article className="metric-card"><span className="metric-label">Mensualités</span><strong className="metric-value">{eur(monthly)}</strong><small>Mensualités connues, échéancier ou fiche</small></article></section>
  <section className="surface"><div className="operations-toolbar"><label>Bien immobilier<select value={selected} onChange={e=>setSelected(e.target.value)}><option value="all">Tous les biens</option>{Object.entries(names).map(([id,n])=><option key={id} value={id}>{n}</option>)}</select></label></div>
   {error&&<div className="error-box">{error}</div>}
   {busy?<div className="empty-state">Chargement…</div>:shown.map(l=>{const d=latest.get(l.id),share=shareFor(l),balance=(Number(d?.capital_restant_du??l.crd_note)||0)*share/100,payment=(Number(d?.montant_mensualite??l.monthly_note)||0)*share/100;return <article className="data-card" key={l.id}><div><button type="button" className="text-action" onClick={()=>void openSchedule(l)}>{names[l.bien_id]??'Bien'} · Tableau d’amortissement</button><b>{l.nom}</b><small>{l.type_pret}{share<100?' · Quote-part du foyer : '+share+' %':''}{l.source_note?' · Donnée de fiche, sans échéancier':' · Fin '+(l.date_fin_prevue??'non définie')}</small></div><strong>{eur(balance)}</strong><small>{d?'Échéance '+eur(payment)+' · '+d.date_echeance:l.source_note?'Mensualité indiquée : '+eur(payment)+' · CRD non historisé':'Échéance passée non renseignée'}</small></article>})}
   {!busy&&!shown.length&&<div className="empty-state">Aucun prêt enregistré.</div>}
  </section>
  {scheduleLoan&&<div className="modal-backdrop" onClick={()=>setScheduleLoan(null)}><div className="modal-card amortization-modal" style={{width:'min(98vw,1300px)',maxWidth:'98vw',maxHeight:'calc(100dvh - 24px)',overflow:'auto'}} onClick={e=>e.stopPropagation()}><div className="surface-heading"><div><h2>Tableau d’amortissement</h2><p>{names[scheduleLoan.bien_id]??'Bien'} · {scheduleLoan.nom}</p></div><button className="secondary-action" onClick={()=>setScheduleLoan(null)}>Fermer</button></div>{scheduleLoan.source_note?<div className="empty-state">Aucun échéancier détaillé n’est enregistré pour ce financement.</div>:scheduleBusy?<div className="empty-state">Chargement…</div>:<div className="table-scroll"><table className="amortization-table"><thead><tr><th>N°</th><th>Date</th><th>Mensualité</th><th>Capital</th><th>Intérêts</th><th>Assurance</th><th>CRD</th></tr></thead><tbody>{schedule.map((d:any)=><tr key={d.numero_echeance+'-'+d.date_echeance} ref={d.date_echeance.slice(0,7)===today().slice(0,7)?currentInstallmentRef:undefined} className={d.date_echeance.slice(0,7)===today().slice(0,7)?'current-installment':''}><td data-label="N°">{d.numero_echeance}</td><td data-label="Date">{new Intl.DateTimeFormat('fr-FR').format(new Date(d.date_echeance+'T12:00:00'))}</td><td data-label="Mensualité"><strong>{eur(Number(d.montant_mensualite)||0)}</strong></td><td data-label="Capital">{eur(Number(d.montant_capital)||0)}</td><td data-label="Intérêts">{eur(Number(d.montant_interets)||0)}</td><td data-label="Assurance">{eur(Number(d.montant_assurance)||0)}</td><td data-label="CRD">{d.capital_restant_du==null?'—':eur(Number(d.capital_restant_du))}</td></tr>)}</tbody></table>{!schedule.length&&<div className="empty-state">Aucune échéance enregistrée.</div>}</div>}</div></div>}

 </div>
}
