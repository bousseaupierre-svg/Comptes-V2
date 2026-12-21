import {useCallback,useEffect,useMemo,useState} from 'react'
import {ArrowDownLeft,ArrowUpRight,RefreshCw,ChevronLeft,ChevronRight,Wallet,House,Car,Users,ShoppingBasket,HeartPulse,Receipt,Wifi,Plane,TrendingUp} from 'lucide-react'
import {supabase} from '../../../supabase'

type Tx={id:string;compte_id:string;date_operation:string;libelle:string;montant:number;categorie_id:string|null}
type Category={id:string;nom:string;categorie_parent_id:string|null;type:string}
type Property={id:string;nom:string;compte_id:string|null;quote_part:number}
type Loan={id:string;bien_id:string}
type Due={pret_id:string;date_echeance:string;montant_mensualite:number;montant_capital:number|null;montant_interets:number|null;montant_assurance:number|null}
type Rent={bien_id:string;montant:number;date_revenu:string;libelle:string}
type Row={id:string;label:string;amount:number;source:'transaction'|'loyer'|'crédit';detail?:string}
type Group={id:string;label:string;rows:Row[];amount:number}
const euro=(n:number)=>new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(n)
const localMonth=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')}
const categories=[
 {id:'revenues',label:'Revenus',icon:TrendingUp},
 {id:'children',label:'Enfants et famille',icon:Users},
 {id:'home',label:'Logement et énergie',icon:House},
 {id:'transport',label:'Transports et véhicules',icon:Car},
 {id:'daily',label:'Alimentation et quotidien',icon:ShoppingBasket},
 {id:'leisure',label:'Loisirs et habillement',icon:Plane},
 {id:'health',label:'Santé et assurances',icon:HeartPulse},
 {id:'taxes',label:'Impôts et taxes',icon:Receipt},
 {id:'telecom',label:'Télécoms et abonnements',icon:Wifi},
 {id:'property',label:'Immobilier locatif et crédits',icon:House},
]
function normalize(s:string){return s.toLocaleLowerCase('fr').normalize('NFD').replace(/[\u0300-\u036f]/g,'')}
function classify(label:string,isIncome:boolean):string{
 const s=normalize(label)
 if(isIncome)return 'revenues'
 if(/nounou|creche|cantine|ecole|scolair|enfant|paje|activite enfant/.test(s))return 'children'
 if(/taxe fonciere|copropriet|syndic|loyer|pret immobilier|credit immobilier|emprunt|mensualite pret|assurance emprunteur|travaux locatif/.test(s))return 'property'
 if(/electricite|edf|engie|gaz|eau|chauffage|poubelle|ordures|entretien maison|maison/.test(s))return 'home'
 if(/essence|carburant|station|peage|parking|navigo|ratp|sncf|assurance auto|kangoo|ford transit|reparation vehicule|garage|controle technique/.test(s))return 'transport'
 if(/course|supermarche|aliment|boulanger|boucher|hyperm|carrefour|leclerc|drive|hygiene|menager|quotidien/.test(s))return 'daily'
 if(/restaurant|cinema|sortie|vacance|voyage|hotel|vetement|chaussure|loisir|sport/.test(s))return 'leisure'
 if(/mutuelle|sante|medecin|pharmacie|dentiste|optique|assurance habitation|responsabilite civile/.test(s))return 'health'
 if(/impot|taxe|prelevement a la source|dgfip/.test(s))return 'taxes'
 if(/mobile|telephone|internet|box|orange|sfr|free|bouygues|netflix|spotify|canal|cloud|abonnement|tv/.test(s))return 'telecom'
 return isIncome?'revenues':'daily'
}
export default function DashboardPage({foyerId}:{foyerId:string}){
 const [month,setMonth]=useState(localMonth),[transactions,setTransactions]=useState<Tx[]>([]),[cats,setCats]=useState<Category[]>([]),[properties,setProperties]=useState<Property[]>([]),[loans,setLoans]=useState<Loan[]>([]),[dues,setDues]=useState<Due[]>([]),[rents,setRents]=useState<Rent[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const load=useCallback(async()=>{
  if(!supabase)return
  setBusy(true);setError('')
  const [year,mo]=month.split('-').map(Number),start=month+'-01',end=new Date(year,mo,0).toISOString().slice(0,10)
  const [tx,ca,p,l,r]=await Promise.all([
   supabase.from('transactions').select('id,compte_id,date_operation,libelle,montant,categorie_id').eq('foyer_id',foyerId).is('archived_at',null).gte('date_operation',start).lte('date_operation',end).order('date_operation',{ascending:false}),
   supabase.from('categories').select('id,nom,categorie_parent_id,type').or('foyer_id.is.null,foyer_id.eq.'+foyerId).eq('actif',true).is('archived_at',null),
   supabase.from('biens_immobiliers').select('id,nom,compte_id').eq('foyer_id',foyerId).is('archived_at',null),
   supabase.from('prets_immobiliers').select('id,bien_id').eq('foyer_id',foyerId).is('archived_at',null),
   supabase.from('revenus_immobiliers').select('bien_id,montant,date_revenu,libelle').eq('foyer_id',foyerId).gte('date_revenu',start).lte('date_revenu',end)
  ])
  for(const x of [tx,ca,p,l,r])if(x.error)throw x.error
  const propertyRows=(p.data??[]) as any[],loanRows=(l.data??[]) as Loan[]
  const accountIds=propertyRows.map(x=>x.compte_id).filter(Boolean)
  const shares=accountIds.length?await supabase.from('comptes_proprietaires').select('compte_id,quote_part').eq('foyer_id',foyerId).in('compte_id',accountIds):{data:[],error:null}
  if(shares.error)throw shares.error
  const shareMap=new Map<string,number>();for(const s of shares.data??[])shareMap.set(s.compte_id,(shareMap.get(s.compte_id)||0)+Number(s.quote_part||0))
  const enriched=propertyRows.map(p=>({...p,quote_part:p.compte_id?(shareMap.get(p.compte_id)||100):100})) as Property[]
  let dueRows:Due[]=[]
  if(loanRows.length){
   const d=await supabase.from('echeances_prets').select('pret_id,date_echeance,montant_mensualite,montant_capital,montant_interets,montant_assurance').eq('foyer_id',foyerId).in('pret_id',loanRows.map(x=>x.id)).gte('date_echeance',start).lte('date_echeance',end)
   if(d.error)throw d.error
   dueRows=(d.data??[]) as Due[]
  }
  setTransactions((tx.data??[]) as Tx[]);setCats((ca.data??[]) as Category[]);setProperties(enriched);setLoans(loanRows);setDues(dueRows);setRents((r.data??[]) as Rent[])
  setBusy(false)
 },[foyerId,month])
 useEffect(()=>{void load().catch(e=>{setError(e instanceof Error?e.message:'Chargement impossible');setBusy(false)})},[load])
 const data=useMemo(()=>{
  const categoryMap=new Map(cats.map(c=>[c.id,c]))
  const rows:Record<string,Row[]>={};for(const c of categories)rows[c.id]=[]
  const transfer=/\b(virement|transfert|transfer|mise a disposition)\b/i
  const skip=new Set<string>()
  for(let i=0;i<transactions.length;i++)for(let j=i+1;j<transactions.length;j++){
   const a=transactions[i],b=transactions[j]
   if(a.compte_id!==b.compte_id&&Math.round(Math.abs(Number(a.montant))*100)===Math.round(Math.abs(Number(b.montant))*100)&&Number(a.montant)*Number(b.montant)<0&&(transfer.test(a.libelle)||transfer.test(b.libelle))){skip.add(a.id);skip.add(b.id)}
  }
  const loanLabels=/credit immobilier|pret immobilier|echeance de pret|mensualite pret|emprunt immobilier/i
  const incomeRent=rents.reduce((s,r)=>s+Number(r.montant),0)
  for(const tx of transactions){
   if(skip.has(tx.id))continue
   const amount=Number(tx.montant)||0;if(!amount)continue
   const category=categoryMap.get(tx.categorie_id??'')
   const parent=category?.categorie_parent_id?categoryMap.get(category.categorie_parent_id):category
   const rawLabel=[parent?.nom,category?.nom,tx.libelle].filter(Boolean).join(' ')
   if(amount<0&&loanLabels.test(rawLabel))continue
   if(amount>0&&/loyer|revenu locatif/i.test(rawLabel)&&rents.some(r=>Math.abs(Number(r.montant)-amount)<0.02))continue
   const id=classify(rawLabel,amount>0)
   rows[id].push({id:tx.id,label:tx.libelle,amount,source:'transaction',detail:category?.nom??'Opération'})
  }
  const propertyNames=new Map(properties.map(p=>[p.id,p.nom]))
  for(const rent of rents){const p=properties.find(x=>x.id===rent.bien_id);const amount=Number(rent.montant)*(p?.quote_part??100)/100;rows.revenues.push({id:'rent-'+rent.bien_id+'-'+rent.date_revenu+'-'+rent.libelle,label:rent.libelle||'Loyer encaissé',amount,source:'loyer',detail:propertyNames.get(rent.bien_id)??'Immobilier'})}
  let loanTotal=0,capital=0,interest=0,insurance=0
  for(const due of dues){const loan=loans.find(x=>x.id===due.pret_id),p=properties.find(x=>x.id===loan?.bien_id),share=(p?.quote_part??100)/100;const amount=Number(due.montant_mensualite)||0;loanTotal+=amount*share;capital+=(Number(due.montant_capital)||0)*share;interest+=(Number(due.montant_interets)||0)*share;insurance+=(Number(due.montant_assurance)||0)*share;rows.property.push({id:'loan-'+due.pret_id+'-'+due.date_echeance,label:'Mensualité de crédit',amount:-amount*share,source:'crédit',detail:(p?.nom??'Bien immobilier')+' · dont capital '+euro((Number(due.montant_capital)||0)*share)})}
  const groups=categories.map(c=>c.id)
  const mapped=categories
  const result=categories.map(c=>c.id)
  const totals=Object.fromEntries(Object.keys(rows).map(id=>[id,rows[id].reduce((s,r)=>s+r.amount,0)]))
  const income=totals.revenues||0,expenses=Object.entries(totals).filter(([id])=>id!=='revenues').reduce((s,[,v])=>s+Math.abs(Math.min(0,v as number)),0)
  return {rows,totals,income,expenses,capital,interest,insurance,loanTotal,groups,mapped,result}
 },[transactions,cats,properties,loans,dues,rents])
 const moneyRows=useMemo(()=>categories.map(c=>({ ...c,items:data.rows[c.id]??[],amount:data.totals[c.id]??0 })).filter(c=>c.items.length||c.id==='revenues'),[data])
 const ratio=data.income>0?Math.min(100,data.expenses/data.income*100):0
 const monthLabel=new Intl.DateTimeFormat('fr-FR',{month:'long',year:'numeric'}).format(new Date(Number(month.slice(0,4)),Number(month.slice(5,7))-1,1))
 const changeMonth=(delta:number)=>{const [y,m]=month.split('-').map(Number),d=new Date(y,m-1+delta,1);setMonth(d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'))}
 return <div className="module-page dashboard-budget">
  <div className="page-heading"><div><span className="eyebrow">VOTRE BUDGET FAMILIAL</span><h1>Tableau de bord</h1><p className="muted">Revenus, dépenses et reste à vivre · données enregistrées dans Comptes V2.</p></div><button className="icon-btn" onClick={()=>void load()} aria-label="Actualiser"><RefreshCw size={17}/></button></div>
  <div className="budget-month"><button className="icon-btn" onClick={()=>changeMonth(-1)} aria-label="Mois précédent"><ChevronLeft size={17}/></button><strong>{monthLabel}</strong><button className="icon-btn" onClick={()=>changeMonth(1)} aria-label="Mois suivant"><ChevronRight size={17}/></button><button className="secondary-action" onClick={()=>setMonth(localMonth())}>Mois actuel</button></div>
  {error&&<div className="error-box">{error}</div>}
  {busy?<div className="empty-state"><div className="loader"/>Chargement du budget…</div>:<>
   <section className="budget-kpis">
    <article className="budget-kpi income"><span>REVENUS</span><strong>{euro(data.income)}</strong><small>100 % des entrées</small></article>
    <article className="budget-kpi expense"><span>DÉPENSES</span><strong>{euro(data.expenses)}</strong><small>{ratio.toLocaleString('fr-FR',{maximumFractionDigits:1})} % des revenus</small></article>
    <article className="budget-kpi remaining"><span>RESTE À VIVRE</span><strong>{euro(data.income-data.expenses)}</strong><small>{(100-ratio).toLocaleString('fr-FR',{maximumFractionDigits:1})} % disponible</small></article>
   </section>
   <section className="budget-bar-card"><div className="budget-bar"><span style={{width:ratio+'%'}}/></div><div><span>Dépenses : {euro(data.expenses)} ({ratio.toLocaleString('fr-FR',{maximumFractionDigits:1})} %)</span><span>Reste à vivre : {euro(data.income-data.expenses)} ({(100-ratio).toLocaleString('fr-FR',{maximumFractionDigits:1})} %)</span></div></section>
   <section className="budget-grid">{moneyRows.map(group=>{const Icon=group.icon;return <article className={'budget-category '+(group.id==='revenues'?'budget-income-category':'')} key={group.id}><header><span><Icon size={16}/>{group.label}</span><strong>{euro(group.amount)}</strong></header>{group.items.length?group.items.map(item=><div className="budget-line" key={item.id}><span>{item.label}<small>{item.detail}</small></span><b>{euro(Math.abs(item.amount))}</b></div>):<div className="budget-empty">Aucune opération enregistrée</div>}</article>})}</section>
   <section className="budget-bottom"><div><b>RESTE À VIVRE : {euro(data.income-data.expenses)} / mois</b><span>Disponible après les sorties de trésorerie enregistrées.</span></div><div className="budget-capital"><b>Capital remboursé : {euro(data.capital)}</b><span>Part de mensualité qui augmente votre patrimoine · intérêts {euro(data.interest)} · assurance {euro(data.insurance)}</span></div></section>
  </>}
 </div>
}
