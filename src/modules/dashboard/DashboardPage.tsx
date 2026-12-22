import {useCallback,useEffect,useMemo,useState} from 'react'
import {RefreshCw,ChevronLeft,ChevronRight,ChevronDown,ChevronUp,House,Car,Users,ShoppingBasket,HeartPulse,Receipt,Wifi,Plane,TrendingUp,PiggyBank} from 'lucide-react'
import {supabase} from '../../../supabase'

type Tx={id:string;compte_id:string;date_operation:string;libelle:string;montant:number;categorie_id:string|null}
type Category={id:string;nom:string;categorie_parent_id:string|null;type:string}
type OperationDetail={date:string;label:string;amount:number}
type Row={id:string;label:string;amount:number;source:'transaction';detail?:string;operations?:OperationDetail[]}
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
 {id:'taxes',label:'Impôts',icon:Receipt},
 {id:'telecom',label:'Télécoms et abonnements',icon:Wifi},
 {id:'savings',label:'Épargne',icon:PiggyBank},
 {id:'exceptional',label:'Exceptionnel',icon:Receipt},
 {id:'property',label:'Immobilier locatif et crédits',icon:House},
]
function normalize(s:string){return s.toLocaleLowerCase('fr').normalize('NFD').replace(/[\u0300-\u036f]/g,'')}
function isInternalTransfer(label:string,categoryName:string){
 const s=normalize(label),c=normalize(categoryName)
 if(/virement credit|virement debit|alimentation compte|^epargne$|^cc$/.test(c))return true
 if(/incoming transfer from m (?:pierre|mme marion)|\b(virement|transfert|transfer)\b/.test(s))return true
 if(/\bvir\s+(?:de\s+)?(?:mme\s+)?(?:m\s+)?(?:pierre|marion)\s+bousseau\b/.test(s))return true
 if(/\bvir\s+inst\s+m\s+p\s+bousseau\b/.test(s))return true
 if(/^vir\s+(?:cj|lb|livret bleu)\b/.test(s)||/\bvir inst vir alim compte\b/.test(s)||/\bvir inst m p(?:ierre)? bousseau\b/.test(s)||/\bvir de mme marion bousseau\b/.test(s))return true
 if(/\b(credit lb|debit lb|debit cc|credit cc)\b/.test(s))return true
 return false
}
const explicitCategoryMap:Record<string,string>={
 'revenu':'revenues','salaire':'revenues','allocations':'revenues','loyer percu':'revenues','loyers':'revenues',
 'enfants':'children','bebe':'children','cantine':'children','cantine lmg':'children','gym valentin':'children','paje':'children','ecole valentin':'children','kinous garde':'children','kinous':'children',
 'maison':'home','maison mureaux':'home','energie':'home','eau':'home','electricite':'home','assurance habitation':'property','assurance habitation st denis':'property','charge copro':'property','charge co pro':'property','charges copro':'property',
 'voiture':'transport','essence':'transport','ad blue':'transport','parking gare':'transport','peage autoroute':'transport','assurance auto 208':'transport','assurance auto':'transport','navigo':'transport','sncf':'transport','train':'transport','velo':'transport','parking':'transport','peage':'transport','garage':'transport',
 'alimentation':'daily','course':'daily','courses':'daily','lidl':'daily','restau entreprise':'daily','midi':'daily','nespresso':'daily',
 'restaurant':'leisure','loisir':'leisure','vacances':'leisure','vetement':'leisure','vetements':'leisure','vetement bebe':'children','sport':'leisure',
 'sante':'health','mutuelle':'health','medecin':'health','pharmacie':'health','assurance pret':'property','assurance emprunteur':'property',
 'impot':'taxes','impots':'taxes','taxe fonciere':'taxes','taxe d habitation':'taxes','taxe d\'habitation':'taxes','dons':'taxes','don assoc - ecole valentin':'taxes',
 'telephone':'telecom','internet':'telecom','abonnement':'telecom','disney plus':'telecom','kube':'telecom','darty':'telecom','apple':'telecom',
 'pret immo':'property','pret immobilier':'property','ptz':'property','credit immobilier':'property','credit':'property','emprunt':'property','copropriete':'property','syndic':'property',
 'exceptionnel':'exceptional','exceptionnelle':'exceptional',
 'trade republic':'savings','trade repu':'savings','pea':'savings','compte pea':'savings','assurance vie':'savings','achat crypto':'savings','livret bleu':'ignore','ldd':'ignore','cel':'ignore','virement credit':'ignore','cc':'ignore','cj':'ignore','debit':'ignore','epargne':'ignore','per pierre':'ignore','placements':'ignore','dca-crypto':'ignore','crypto':'ignore','bourse':'ignore'
}
function isFuelOperation(parentName:string,childName:string,label:string){
 const p=normalize(parentName),c=normalize(childName),l=normalize(label)
 return /essence|carburant|gazole|diesel|ad blue/.test(p+' '+c)||/station total|total epone|total pornic|esso|shell|rel\.prunay|rel\.fontaine|auchan verneuil/.test(l)
}
function classify(parentName:string,childName:string,label:string,isIncome:boolean):string{
 const labelText=normalize(label)
 if(/\b(ecole valentin|kinous(?: garde)?|kinou garde)\b/.test(labelText))return 'children'
 if(/parking verneuil(?:le)?/.test(labelText))return 'transport'
 if(/\bkube\b|\bdarty\b|apple(?:\.com\/bill)?/.test(labelText))return 'telecom'
 if(isIncome)return 'revenues'
 if(isFuelOperation(parentName,childName,label))return 'transport'
 if(/\bdons?\b|donation|unicef|restos du coeur|medecins du monde/.test(normalize(childName+' '+label)))return 'taxes'
 const normalizedParent=normalize(parentName),normalizedChild=normalize(childName),normalizedLabel=normalize(label)
 if(explicitCategoryMap[normalizedChild])return explicitCategoryMap[normalizedChild]
 if(explicitCategoryMap[normalizedParent])return explicitCategoryMap[normalizedParent]
 if(/pret immo|ech pret|ptz|assurance de pret|assurance pret|credit immobilier|emprunt/.test(normalizedLabel))return 'property'
 if(/voiture|auto|essence|carburant|garage|peage|parking|navigo|ratp|sncf|train|velo/.test(normalizedLabel))return 'transport'
 if(/electricite|edf|engie|gaz|eau|chauffage|maison|habitation/.test(normalizedLabel))return 'home'
 if(/impot|taxe|dgfip/.test(normalizedLabel))return 'taxes'
 if(/mutuelle|sante|medecin|pharmacie|dentiste|optique/.test(normalizedLabel))return 'health'
 if(/creche|cantine|ecole|scolair|enfant|paje/.test(normalizedLabel))return 'children'
 if(/restaurant|cinema|sortie|vacance|voyage|hotel|vetement|chaussure|loisir|sport/.test(normalizedLabel))return 'leisure'
 if(/mobile|telephone|internet|box|orange|sfr|free|bouygues|netflix|spotify|canal|abonnement/.test(normalizedLabel))return 'telecom'
 return 'daily'
}
export default function DashboardPage({foyerId}:{foyerId:string}){
 const [month,setMonth]=useState(localMonth),[collapsed,setCollapsed]=useState<Set<string>>(()=>new Set(categories.map(c=>c.id))),[expandedSubcategories,setExpandedSubcategories]=useState<Set<string>>(()=>new Set()),[transactions,setTransactions]=useState<Tx[]>([]),[cats,setCats]=useState<Category[]>([]),[investmentAccountIds,setInvestmentAccountIds]=useState<Set<string>>(()=>new Set()),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const load=useCallback(async()=>{
  if(!supabase)return
  setBusy(true);setError('')
  const [year,mo]=month.split('-').map(Number),periodStart=new Date(year,mo-12,1),start=periodStart.getFullYear()+'-'+String(periodStart.getMonth()+1).padStart(2,'0')+'-01',end=month+'-'+String(new Date(year,mo,0).getDate()).padStart(2,'0')
  const [tx,ca,ac]=await Promise.all([
   supabase.from('transactions').select('id,compte_id,date_operation,libelle,montant,categorie_id').eq('foyer_id',foyerId).is('archived_at',null).gte('date_operation',start).lte('date_operation',end).order('date_operation',{ascending:false}),
   supabase.from('categories').select('id,nom,categorie_parent_id,type').or('foyer_id.is.null,foyer_id.eq.'+foyerId).eq('actif',true).is('archived_at',null),
   supabase.from('comptes').select('id,nom,libelle').eq('foyer_id',foyerId).is('archived_at',null)
  ])
  for(const x of [tx,ca,ac])if(x.error)throw x.error
  const investmentIds=new Set((ac.data??[]).filter(a=>/pea|assurance vie|kraken|trade republic/i.test([a.nom,a.libelle].filter(Boolean).join(' '))).map(a=>a.id))
  setTransactions((tx.data??[]) as Tx[]);setCats((ca.data??[]) as Category[]);setInvestmentAccountIds(investmentIds)
  setBusy(false)
 },[foyerId,month])
 useEffect(()=>{void load().catch(e=>{setError(e instanceof Error?e.message:'Chargement impossible');setBusy(false)})},[load])
 useEffect(()=>{
  const client=supabase
  if(!client)return
  const channel=client.channel('dashboard-transactions-'+foyerId)
   .on('postgres_changes',{event:'*',schema:'public',table:'transactions',filter:'foyer_id=eq.'+foyerId},()=>{void load().catch(e=>setError(e instanceof Error?e.message:'Actualisation impossible'))})
   .subscribe()
  const refreshWhenVisible=()=>{if(document.visibilityState==='visible')void load().catch(e=>setError(e instanceof Error?e.message:'Actualisation impossible'))}
  window.addEventListener('focus',refreshWhenVisible)
  document.addEventListener('visibilitychange',refreshWhenVisible)
  return ()=>{window.removeEventListener('focus',refreshWhenVisible);document.removeEventListener('visibilitychange',refreshWhenVisible);void client.removeChannel(channel)}
 },[foyerId,load])
 const data=useMemo(()=>{
  const categoryMap=new Map(cats.map(c=>[c.id,c]))
  const [selectedYear,selectedMonth]=month.split('-').map(Number)
  const monthly:Record<string,{income:number;expenses:number}>={}
  for(let offset=0;offset<12;offset++){const d=new Date(selectedYear,selectedMonth-1-offset,1),key=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');monthly[key]={income:0,expenses:0}}
  const rows:Record<string,Row[]>={};for(const c of categories)rows[c.id]=[]
  const skip=new Set<string>(),savingsTransfers=new Set<string>()
  const categoryText=(tx:Tx)=>{const c=categoryMap.get(tx.categorie_id??'');const p=c?.categorie_parent_id?categoryMap.get(c.categorie_parent_id):c;return normalize([p?.nom,c?.nom].filter(Boolean).join(' '))}
  const savingsDestination=(tx:Tx)=>investmentAccountIds.has(tx.compte_id)
  for(let i=0;i<transactions.length;i++)for(let j=i+1;j<transactions.length;j++){
   const a=transactions[i],b=transactions[j]
   const transferLabel=isInternalTransfer(a.libelle,'')||isInternalTransfer(b.libelle,'')||/\bvir\b/.test(normalize(a.libelle))||/\bvir\b/.test(normalize(b.libelle))
   if(transferLabel&&a.date_operation===b.date_operation&&a.compte_id!==b.compte_id&&Math.round(Math.abs(Number(a.montant))*100)===Math.round(Math.abs(Number(b.montant))*100)&&Number(a.montant)*Number(b.montant)<0){
    const outgoing=Number(a.montant)<0?a:b,incoming=Number(a.montant)>0?a:b
    if(savingsDestination(incoming)){savingsTransfers.add(outgoing.id);skip.add(incoming.id)}else{skip.add(a.id);skip.add(b.id)}
   }
  }
  const grouped:Record<string,Map<string,{label:string;amount:number;count:number;operations:OperationDetail[]}>>={}
  for(const id of Object.keys(rows))grouped[id]=new Map()
  let dividendTotal=0,dividendCount=0;const dividendDetails:OperationDetail[]=[]
  for(const tx of transactions){
   const amount=Number(tx.montant)||0;if(!amount||investmentAccountIds.has(tx.compte_id)||(skip.has(tx.id)&&!savingsTransfers.has(tx.id)))continue
   const category=categoryMap.get(tx.categorie_id??'')
   const parent=category?.categorie_parent_id?categoryMap.get(category.categorie_parent_id):category
   const categoryName=[parent?.nom,category?.nom].filter(Boolean).join(' ')
   const normalizedLabel=normalize(tx.libelle),normalizedCategory=normalize(categoryName)
   const txMonth=tx.date_operation.slice(0,7)
   if(!monthly[txMonth])continue
   const incomingSavingsTransfer=amount>0&&(/incoming transfer from/.test(normalizedLabel)||/\b(vir|virement)\b/.test(normalizedLabel))&&/trade republic|traderepu|livret bleu|\bcel\b|epargne/.test(normalizedCategory+' '+normalizedLabel)
   if(incomingSavingsTransfer||(isInternalTransfer(tx.libelle,categoryName)&&!savingsTransfers.has(tx.id)))continue
   if(/dividend|dividende/.test(normalizedLabel)){
    monthly[txMonth].income+=amount
    if(txMonth===month){dividendTotal+=amount;dividendCount++;dividendDetails.push({date:tx.date_operation,label:tx.libelle,amount})}
    continue
   }
   const savingsOperation=amount<0&&!/frais|commission|droits de garde/.test(normalizedLabel)&&(/trade republic|traderepu|assurance vie|apicil epargne|\bkraken\b|\bpea\b|compte pea/.test(normalizedCategory+' '+normalizedLabel))
   const id=savingsTransfers.has(tx.id)||savingsOperation?'savings':classify(parent?.nom??'',category?.nom??'',tx.libelle,amount>0)
   if(id==='ignore')continue
   if(amount>0&&id==='revenues')monthly[txMonth].income+=amount
   else if(amount<0)monthly[txMonth].expenses+=Math.abs(amount)
   if(txMonth!==month)continue
   const subLabel=savingsTransfers.has(tx.id)?'Virements vers placements':isFuelOperation(parent?.nom??'',category?.nom??'',tx.libelle)?'Essence':(/ecole valentin|kinous(?: garde)?|kinou garde/.test(normalizedLabel)?'École et garde':/parking verneuil(?:le)?/.test(normalizedLabel)?'Parking Verneuil':/\bkube\b|\bdarty\b|apple(?:\.com\/bill)?/.test(normalizedLabel)?'Abonnements':(category?.categorie_parent_id?category.nom:(category?.nom??'Autres opérations')))
   const key=normalize(subLabel)
   const bucket=grouped[id].get(key)??{label:subLabel,amount:0,count:0,operations:[]}
   bucket.amount+=amount;bucket.count++;bucket.operations.push({date:tx.date_operation,label:tx.libelle,amount});grouped[id].set(key,bucket)
  }
  for(const id of Object.keys(grouped)){
   rows[id]=[...grouped[id].entries()].map(([key,b])=>({id:id+'-'+key,label:b.label,amount:b.amount,source:'transaction' as const,detail:b.count+' opération'+(b.count>1?'s':''),operations:b.operations.sort((a,b)=>b.date.localeCompare(a.date))})).sort((a,b)=>Math.abs(b.amount)-Math.abs(a.amount))
  }
  if(dividendCount)rows.revenues.push({id:'dividends-'+month,label:'Dividendes',amount:dividendTotal,source:'transaction',detail:dividendCount+' versement'+(dividendCount>1?'s':''),operations:dividendDetails.sort((a,b)=>b.date.localeCompare(a.date))})
  const totals=Object.fromEntries(Object.keys(rows).map(id=>[id,rows[id].reduce((s,r)=>s+r.amount,0)]))
  const income=totals.revenues||0,expenses=Object.entries(totals).filter(([id])=>id!=='revenues').reduce((s,[,v])=>s+Math.abs(Math.min(0,v as number)),0)
  const averageIncome=Object.values(monthly).reduce((sum,m)=>sum+m.income,0)/12
  const averageExpenses=Object.values(monthly).reduce((sum,m)=>sum+m.expenses,0)/12
  return {rows,totals,income,expenses,averageIncome,averageExpenses,averageRemaining:averageIncome-averageExpenses}
 },[transactions,cats,investmentAccountIds,month])
 const moneyRows=useMemo(()=>categories.map(c=>({ ...c,items:data.rows[c.id]??[],amount:data.totals[c.id]??0 })).filter(c=>c.items.length),[data])
 const ratio=data.income>0?Math.min(100,data.expenses/data.income*100):0
 const monthLabel=new Intl.DateTimeFormat('fr-FR',{month:'long',year:'numeric'}).format(new Date(Number(month.slice(0,4)),Number(month.slice(5,7))-1,1))
 const changeMonth=(delta:number)=>{const [y,m]=month.split('-').map(Number),d=new Date(y,m-1+delta,1);setMonth(d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'))}
 return <div className="module-page dashboard-budget">
  <div className="page-heading"><div><span className="eyebrow">VOTRE BUDGET FAMILIAL</span><h1>Tableau de bord</h1><p className="muted">Synthèse calculée exclusivement à partir des opérations importées.</p></div><button className="icon-btn" onClick={()=>void load()} aria-label="Actualiser"><RefreshCw size={17}/></button></div>
  <div className="budget-month"><button className="icon-btn" onClick={()=>changeMonth(-1)} aria-label="Mois précédent"><ChevronLeft size={17}/></button><strong>{monthLabel}</strong><button className="icon-btn" onClick={()=>changeMonth(1)} aria-label="Mois suivant"><ChevronRight size={17}/></button><button className="secondary-action" onClick={()=>setMonth(localMonth())}>Mois actuel</button></div>
  {error&&<div className="error-box">{error}</div>}
  {busy?<div className="empty-state"><div className="loader"/>Chargement du budget…</div>:<>
   <section className="budget-kpis">
    <article className="budget-kpi income"><span>REVENUS</span><strong>{euro(data.income)}</strong><small>100 % des entrées</small><small className="budget-kpi-average">Moyenne 12 mois : {euro(data.averageIncome)} / mois</small></article>
    <article className="budget-kpi expense"><span>DÉPENSES</span><strong>{euro(data.expenses)}</strong><small>{ratio.toLocaleString('fr-FR',{maximumFractionDigits:1})} % des revenus</small><small className="budget-kpi-average">Moyenne 12 mois : {euro(data.averageExpenses)} / mois</small></article>
    <article className="budget-kpi remaining"><span>RESTE À VIVRE</span><strong>{euro(data.income-data.expenses)}</strong><small>{(100-ratio).toLocaleString('fr-FR',{maximumFractionDigits:1})} % disponible</small><small className="budget-kpi-average">Moyenne 12 mois : {euro(data.averageRemaining)} / mois</small></article>
   </section>
   <section className="budget-bar-card"><div className="budget-bar"><span style={{width:ratio+'%'}}/></div><div><span>Dépenses : {euro(data.expenses)} ({ratio.toLocaleString('fr-FR',{maximumFractionDigits:1})} %)</span><span>Reste à vivre : {euro(data.income-data.expenses)} ({(100-ratio).toLocaleString('fr-FR',{maximumFractionDigits:1})} %)</span></div></section>
   <section className="budget-grid">{moneyRows.map(group=>{const Icon=group.icon;return <article className={'budget-category '+(group.id==='revenues'?'budget-income-category':'')} key={group.id}><header><span><Icon size={16}/>{group.label}</span><div className="budget-category-total"><small>{group.items.reduce((n,item)=>n+Number((item.detail??'0').split(' ')[0]),0)} opérations</small><strong>{euro(group.amount)}</strong><button type="button" className="budget-toggle" aria-expanded={!collapsed.has(group.id)} aria-controls={'budget-subcategories-'+group.id} aria-label={(collapsed.has(group.id)?'Afficher':'Masquer')+' les sous-catégories de '+group.label} onClick={()=>setCollapsed(previous=>{const next=new Set(previous);if(next.has(group.id))next.delete(group.id);else next.add(group.id);return next})}>{collapsed.has(group.id)?<ChevronDown size={16}/>:<ChevronUp size={16}/>}</button></div></header>{!collapsed.has(group.id)&&<div id={'budget-subcategories-'+group.id}>{group.items.map(item=><div className="budget-subcategory-wrap" key={item.id}><button type="button" className="budget-line budget-subcategory" aria-expanded={expandedSubcategories.has(item.id)} onClick={()=>setExpandedSubcategories(previous=>{const next=new Set(previous);if(next.has(item.id))next.delete(item.id);else next.add(item.id);return next})}><span>{item.label}<small>{item.detail} · Voir le détail</small></span><b>{euro(Math.abs(item.amount))}</b></button>{expandedSubcategories.has(item.id)&&<div className="budget-operation-list">{(item.operations??[]).map((op,index)=><div className="budget-operation" key={item.id+'-'+op.date+'-'+index}><span><small>{new Intl.DateTimeFormat('fr-FR').format(new Date(op.date+'T12:00:00'))}</small>{op.label}</span><b>{euro(Math.abs(op.amount))}</b></div>)}</div>}</div>)}</div>}</article>})}</section>
   <section className="budget-bottom"><div><b>RESTE À VIVRE : {euro(data.income-data.expenses)} / mois</b><span>Calculé uniquement sur les opérations importées du mois.</span></div></section>
  </>}
 </div>
}
