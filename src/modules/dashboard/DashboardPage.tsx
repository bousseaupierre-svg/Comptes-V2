import {useCallback,useEffect,useMemo,useState} from 'react'
import {RefreshCw,ChevronLeft,ChevronRight,ChevronDown,ChevronUp,House,Car,Users,ShoppingBasket,HeartPulse,Receipt,Wifi,Plane,TrendingUp,PiggyBank,CircleHelp} from 'lucide-react'
import {supabase} from '../../../supabase'
import { monthEnd } from '../../domain/valuation'

type Tx={id:string;compte_id:string;date_operation:string;libelle:string;montant:number;categorie_id:string|null}
type Category={id:string;nom:string;categorie_parent_id:string|null;type:string}
type OperationDetail={date:string;label:string;amount:number}
type Row={id:string;label:string;amount:number;source:'transaction';categoryId?:string;categoryIds?:string[];detail?:string;operations?:OperationDetail[]}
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
 {id:'unassigned',label:'Non affectées',icon:CircleHelp},
]
function normalize(s:string){return s.toLocaleLowerCase('fr').normalize('NFD').replace(/[\u0300-\u036f]/g,'')}
function isInternalTransfer(label:string,categoryName:string){
 const s=normalize(label),c=normalize(categoryName)
 if(/virement credit|virement debit|alimentation compte|^epargne$|^cc$/.test(c))return true
 if(/\b(virement|transfert|transfer)\b/.test(s))return true
 if(/\b(credit lb|debit lb|debit cc|credit cc)\b/.test(s))return true
 return false
}
export default function DashboardPage({foyerId}:{foyerId:string}){
 const [month,setMonth]=useState(localMonth),[collapsed,setCollapsed]=useState<Set<string>>(()=>new Set(categories.map(c=>c.id))),[expandedSubcategories,setExpandedSubcategories]=useState<Set<string>>(()=>new Set()),[transactions,setTransactions]=useState<Tx[]>([]),[cats,setCats]=useState<Category[]>([]),[investmentAccountIds,setInvestmentAccountIds]=useState<Set<string>>(()=>new Set()),[dashboardMappings,setDashboardMappings]=useState<Record<string,{groupe_code:string;sous_categorie:string|null}>>({}),[editMode,setEditMode]=useState(false),[selectedEdit,setSelectedEdit]=useState<Row|null>(null),[editGroup,setEditGroup]=useState('unassigned'),[editSubcategory,setEditSubcategory]=useState(''),[savingMapping,setSavingMapping]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const load=useCallback(async()=>{
  if(!supabase)return
  setBusy(true);setError('')
  const [year,mo]=month.split('-').map(Number),periodStart=new Date(year,mo-12,1),start=periodStart.getFullYear()+'-'+String(periodStart.getMonth()+1).padStart(2,'0')+'-01',end=monthEnd(month)
  const [tx,ca,ac,mp]=await Promise.all([
   supabase.from('transactions').select('id,compte_id,date_operation,libelle,montant,categorie_id').eq('foyer_id',foyerId).is('archived_at',null).gte('date_operation',start).lte('date_operation',end).order('date_operation',{ascending:false}),
   supabase.from('categories').select('id,nom,categorie_parent_id,type').or('foyer_id.is.null,foyer_id.eq.'+foyerId).eq('actif',true).is('archived_at',null),
   supabase.from('comptes').select('id,nom,libelle').eq('foyer_id',foyerId).is('archived_at',null),
   supabase.from('categories_tableau_bord').select('categorie_id,groupe_code,sous_categorie').eq('foyer_id',foyerId)
  ])
  for(const x of [tx,ca,ac,mp])if(x.error)throw x.error
  const investmentIds=new Set((ac.data??[]).filter(a=>/pea|assurance vie|kraken|binance|ledger|trade republic|\bper\b|investissement|pme|pony/i.test([a.nom,a.libelle].filter(Boolean).join(' '))).map(a=>a.id))
  setTransactions((tx.data??[]) as Tx[]);setCats((ca.data??[]) as Category[]);setInvestmentAccountIds(investmentIds);setDashboardMappings(Object.fromEntries((mp.data??[]).map((x:any)=>[x.categorie_id,{groupe_code:x.groupe_code,sous_categorie:x.sous_categorie??null}])))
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
  const savingsDestination=(tx:Tx)=>investmentAccountIds.has(tx.compte_id)
  for(let i=0;i<transactions.length;i++)for(let j=i+1;j<transactions.length;j++){
   const a=transactions[i],b=transactions[j]
   const transferLabel=isInternalTransfer(a.libelle,'')||isInternalTransfer(b.libelle,'')||/\bvir\b/.test(normalize(a.libelle))||/\bvir\b/.test(normalize(b.libelle))
   if(transferLabel&&a.date_operation===b.date_operation&&a.compte_id!==b.compte_id&&Math.round(Math.abs(Number(a.montant))*100)===Math.round(Math.abs(Number(b.montant))*100)&&Number(a.montant)*Number(b.montant)<0){
    const outgoing=Number(a.montant)<0?a:b,incoming=Number(a.montant)>0?a:b
    if(savingsDestination(incoming)){savingsTransfers.add(outgoing.id);skip.add(incoming.id)}else{skip.add(a.id);skip.add(b.id)}
   }
  }
  const grouped:Record<string,Map<string,{label:string;amount:number;count:number;operations:OperationDetail[];categoryId?:string;categoryIds:string[]}>>={}
  for(const id of Object.keys(rows))grouped[id]=new Map()
  let dividendTotal=0,dividendCount=0;const dividendDetails:OperationDetail[]=[]
  const seenInvestmentTransactions=new Set<string>()
  for(const tx of transactions){
   const amount=Number(tx.montant)||0;if(!amount||(skip.has(tx.id)&&!savingsTransfers.has(tx.id)))continue
   const category=categoryMap.get(tx.categorie_id??'')
   const parent=category?.categorie_parent_id?categoryMap.get(category.categorie_parent_id):category
   const categoryName=[parent?.nom,category?.nom].filter(Boolean).join(' ')
   const normalizedLabel=normalize(tx.libelle),normalizedCategory=normalize(categoryName)
   if(/^dca[- ]?crypto$/.test(normalize(category?.nom??'')))continue
   if(investmentAccountIds.has(tx.compte_id)){
    const duplicateKey=[tx.compte_id,tx.date_operation,normalizedLabel,Math.round(amount*100)].join('|')
    if(seenInvestmentTransactions.has(duplicateKey))continue
    seenInvestmentTransactions.add(duplicateKey)
   }
   const txMonth=tx.date_operation.slice(0,7)
   if(!monthly[txMonth])continue
   const incomingSavingsTransfer=amount>0&&(/incoming transfer from/.test(normalizedLabel)||/\b(vir|virement)\b/.test(normalizedLabel))&&/trade republic|traderepu|livret bleu|\bcel\b|epargne/.test(normalizedCategory+' '+normalizedLabel)
   if(incomingSavingsTransfer||(isInternalTransfer(tx.libelle,categoryName)&&!savingsTransfers.has(tx.id)))continue
   // Les opérations internes aux portefeuilles ne participent jamais au budget du foyer.
   if(investmentAccountIds.has(tx.compte_id))continue
   if(/dividend|dividende/.test(normalizedLabel)){
    monthly[txMonth].income+=amount
    if(txMonth===month){dividendTotal+=amount;dividendCount++;dividendDetails.push({date:tx.date_operation,label:tx.libelle,amount})}
    continue
   }
   const childMapping=dashboardMappings[category?.id??''];const parentMapping=dashboardMappings[parent?.id??''];const mappedGroup=childMapping?.groupe_code??parentMapping?.groupe_code??'unassigned'
   const hasDashboardMapping=!!childMapping||!!parentMapping;const isStockPurchase=investmentAccountIds.has(tx.compte_id)&&(/achat action/.test(normalize(category?.nom??''))||/execution d'ordre|savings plan execution/.test(normalizedLabel));const isAssuranceVieContribution=amount<0&&/assurance vie/.test(normalizedCategory);const isTradeRepublicContribution=amount<0&&!investmentAccountIds.has(tx.compte_id)&&/trade republic|traderepu/.test(normalizedCategory);const isCryptoContribution=amount<0&&!investmentAccountIds.has(tx.compte_id)&&(/achat crypto|crypto/.test(normalizedCategory)||/kraken|binance/.test(normalizedLabel));const isPeaContribution=amount<0&&!investmentAccountIds.has(tx.compte_id)&&/(alimentation pea|\bpea\b)/.test(normalizedCategory);const isPerContribution=amount<0&&!investmentAccountIds.has(tx.compte_id)&&(/\bper\b/.test(normalizedCategory)||/\bper\b/.test(normalizedLabel));const isPeaFee=amount<0&&!investmentAccountIds.has(tx.compte_id)&&/(frais pea|compte pea)/.test(normalizedCategory);const isAlternativeInvestmentFlow=/(girardin|pony|pme|fip|elevation immo)/.test(normalizedCategory);const id=savingsTransfers.has(tx.id)||isAssuranceVieContribution||isTradeRepublicContribution||isCryptoContribution||isPeaContribution||isPerContribution||isPeaFee||isAlternativeInvestmentFlow||mappedGroup==='investments'?'savings':hasDashboardMapping?(mappedGroup==='ignore'?'unassigned':mappedGroup):'unassigned'
   if(id!=='investments'&&amount>0&&id==='revenues')monthly[txMonth].income+=amount
   else if(id!=='investments'&&amount<0)monthly[txMonth].expenses+=Math.abs(amount)
   if(txMonth!==month)continue
   const originalSubLabel=savingsTransfers.has(tx.id)?'Virements vers placements':isStockPurchase?'Achats d’actions':(category?.categorie_parent_id?category.nom:(category?.nom??'Opérations sans catégorie'))
   const rawSubLabel=childMapping?.sous_categorie?.trim()||originalSubLabel
   const subLabel=/^vetements?$/.test(normalize(rawSubLabel))?'Vêtements':rawSubLabel
   const customSubcategory=childMapping?.sous_categorie?.trim();const key=id==='unassigned'?(customSubcategory?'custom-'+normalize(subLabel):(category?.id??('synthetic-'+normalize(originalSubLabel)))):'label-'+normalize(subLabel)
   const bucket=grouped[id].get(key)??{label:subLabel,amount:0,count:0,operations:[],categoryId:category?.id,categoryIds:[]}
   bucket.amount+=amount;bucket.count++;bucket.operations.push({date:tx.date_operation,label:tx.libelle,amount});if(category?.id&&!bucket.categoryIds.includes(category.id))bucket.categoryIds.push(category.id);grouped[id].set(key,bucket)
  }
  for(const id of Object.keys(grouped)){
   rows[id]=[...grouped[id].entries()].map(([key,b])=>({id:id+'-'+key,label:b.label,amount:b.amount,source:'transaction' as const,categoryId:b.categoryId,categoryIds:b.categoryIds,detail:b.count+' opération'+(b.count>1?'s':''),operations:b.operations.sort((a,b)=>b.date.localeCompare(a.date))})).sort((a,b)=>Math.abs(b.amount)-Math.abs(a.amount))
  }
  if(dividendCount)rows.revenues.push({id:'dividends-'+month,label:'Dividendes',amount:dividendTotal,source:'transaction',detail:dividendCount+' versement'+(dividendCount>1?'s':''),operations:dividendDetails.sort((a,b)=>b.date.localeCompare(a.date))})
  const totals=Object.fromEntries(Object.keys(rows).map(id=>[id,rows[id].reduce((s,r)=>s+r.amount,0)]))
  const income=totals.revenues||0,expenses=Object.entries(totals).filter(([id])=>id!=='revenues').reduce((s,[,v])=>s+Math.abs(Math.min(0,v as number)),0)
  const averageIncome=Object.values(monthly).reduce((sum,m)=>sum+m.income,0)/12
  const averageExpenses=Object.values(monthly).reduce((sum,m)=>sum+m.expenses,0)/12
  return {rows,totals,income,expenses,averageIncome,averageExpenses,averageRemaining:averageIncome-averageExpenses}
 },[transactions,cats,investmentAccountIds,dashboardMappings,month])
 const moneyRows=useMemo(()=>categories.map(c=>({ ...c,items:data.rows[c.id]??[],amount:data.totals[c.id]??0 })).filter(c=>c.items.length),[data])
 const ratio=data.income>0?data.expenses/data.income*100:0
 const monthLabel=new Intl.DateTimeFormat('fr-FR',{month:'long',year:'numeric'}).format(new Date(Number(month.slice(0,4)),Number(month.slice(5,7))-1,1))
 const changeMonth=(delta:number)=>{const [y,m]=month.split('-').map(Number),d=new Date(y,m-1+delta,1);setMonth(d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'))}
 const startEdit=(item:Row)=>{const ids=item.categoryIds?.length?item.categoryIds:(item.categoryId?[item.categoryId]:[]);if(!ids.length)return;const mapping=dashboardMappings[ids[0]];setSelectedEdit(item);setEditGroup(mapping?.groupe_code??'unassigned');setEditSubcategory(mapping?.sous_categorie??item.label)}
 const saveEdit=async()=>{const ids=selectedEdit?.categoryIds?.length?selectedEdit.categoryIds:(selectedEdit?.categoryId?[selectedEdit.categoryId]:[]);if(!ids.length||!supabase)return;setSavingMapping(true);setError('');const mapping={groupe_code:editGroup,sous_categorie:editSubcategory.trim()||null};const result=await supabase.from('categories_tableau_bord').upsert(ids.map(categorie_id=>({foyer_id:foyerId,categorie_id,...mapping,updated_at:new Date().toISOString()})),{onConflict:'foyer_id,categorie_id'});setSavingMapping(false);if(result.error){setError(result.error.message);return}setDashboardMappings(previous=>({...previous,...Object.fromEntries(ids.map(id=>[id,mapping]))}));setSelectedEdit(null)}
 return <div className="module-page dashboard-budget">
  <div className="page-heading"><div><span className="eyebrow">VOTRE BUDGET FAMILIAL</span><h1>Tableau de bord</h1></div><button className="icon-btn" onClick={()=>void load()} aria-label="Actualiser"><RefreshCw size={17}/></button></div>
  <div className="budget-month"><button className="icon-btn" onClick={()=>changeMonth(-1)} aria-label="Mois précédent"><ChevronLeft size={17}/></button><strong>{monthLabel}</strong><button className="icon-btn" onClick={()=>changeMonth(1)} aria-label="Mois suivant"><ChevronRight size={17}/></button><button className="secondary-action" onClick={()=>setMonth(localMonth())}>Mois actuel</button></div>
  {error&&<div className="error-box">{error}</div>}
  {busy?<div className="empty-state"><div className="loader"/>Chargement du budget…</div>:<>
   <section className="budget-kpis">
    <article className="budget-kpi income"><span>REVENUS</span><strong>{euro(data.income)}</strong><small>100 % des entrées</small><small className="budget-kpi-average">Moyenne 12 mois : {euro(data.averageIncome)} / mois</small></article>
    <article className="budget-kpi expense"><span>DÉPENSES</span><strong>{euro(data.expenses)}</strong><small>{ratio.toLocaleString('fr-FR',{maximumFractionDigits:1})} % des revenus</small><small className="budget-kpi-average">Moyenne 12 mois : {euro(data.averageExpenses)} / mois</small></article>
    <article className="budget-kpi remaining"><span>RESTE À VIVRE</span><strong>{euro(data.income-data.expenses)}</strong><small>{(100-ratio).toLocaleString('fr-FR',{maximumFractionDigits:1})} % disponible</small><small className="budget-kpi-average">Moyenne 12 mois : {euro(data.averageRemaining)} / mois</small></article>
   </section>
   <section className="budget-bar-card"><div className="budget-bar" style={{width:'100%',maxWidth:'100%',display:'flex',overflow:'hidden'}}><span style={{width:(Math.min(100,ratio)/Math.max(100,ratio,1)*100)+'%',flexShrink:0,borderRadius:ratio>100?'20px 0 0 20px':'20px'}}/>{ratio>100&&<span style={{width:((ratio-100)/Math.max(100,ratio)*100)+'%',flexShrink:0,backgroundColor:'#dc2626',borderRadius:'0 20px 20px 0'}}/>}</div><div><span>Dépenses : {euro(data.expenses)} ({ratio.toLocaleString('fr-FR',{maximumFractionDigits:1})} %)</span><span>Reste à vivre : {euro(data.income-data.expenses)} ({(100-ratio).toLocaleString('fr-FR',{maximumFractionDigits:1})} %)</span></div></section>
   <section className="budget-grid">{moneyRows.map(group=>{const Icon=group.icon;return <article className={'budget-category '+(group.id==='revenues'?'budget-income-category':'')} key={group.id}><header><span><Icon size={16}/>{group.label}</span><div className="budget-category-total"><small>{group.items.reduce((n,item)=>n+Number((item.detail??'0').split(' ')[0]),0)} opérations</small><strong>{euro(group.amount)}</strong><button type="button" className="budget-toggle" aria-expanded={!collapsed.has(group.id)} aria-controls={'budget-subcategories-'+group.id} aria-label={(collapsed.has(group.id)?'Afficher':'Masquer')+' les sous-catégories de '+group.label} onClick={()=>setCollapsed(previous=>{const next=new Set(previous);if(next.has(group.id))next.delete(group.id);else next.add(group.id);return next})}>{collapsed.has(group.id)?<ChevronDown size={16}/>:<ChevronUp size={16}/>}</button></div></header>{!collapsed.has(group.id)&&<div id={'budget-subcategories-'+group.id}>{group.items.map(item=><div className="budget-subcategory-wrap" key={item.id}><button type="button" className={'budget-line budget-subcategory '+(editMode&&item.categoryId?'budget-editable-line':'')} aria-expanded={!editMode&&expandedSubcategories.has(item.id)} onClick={()=>{if(editMode){startEdit(item);return}setExpandedSubcategories(previous=>{const next=new Set(previous);if(next.has(item.id))next.delete(item.id);else next.add(item.id);return next})}}><span>{item.label}<small>{editMode?(item.categoryId?'Cliquer pour modifier la catégorie':'Modification indisponible pour cette ligne'):item.detail+' · Voir le détail'}</small></span><b>{euro(Math.abs(item.amount))}</b></button>{!editMode&&expandedSubcategories.has(item.id)&&<div className="budget-operation-list">{(item.operations??[]).map((op,index)=><div className="budget-operation" key={item.id+'-'+op.date+'-'+index}><span><small>{new Intl.DateTimeFormat('fr-FR').format(new Date(op.date+'T12:00:00'))}</small>{op.label}</span><b>{euro(Math.abs(op.amount))}</b></div>)}</div>}</div>)}</div>}</article>})}</section>
   <section className="budget-bottom"><div><b>RESTE À VIVRE : {euro(data.income-data.expenses)} / mois</b><span>Calculé uniquement sur les opérations importées du mois.</span></div></section>
  </>}
  <div className="budget-category-editor-footer"><button type="button" className="secondary-action budget-edit-toggle" onClick={()=>{if(editMode){setEditMode(false);setSelectedEdit(null)}else{setEditMode(true);setCollapsed(new Set())}}}>{editMode?'Fin modification':'Modifier les catégories'}</button></div>{selectedEdit&&editMode&&<div className="budget-edit-modal-backdrop" role="presentation" onClick={()=>setSelectedEdit(null)}><section className="budget-edit-panel budget-edit-modal" role="dialog" aria-modal="true" aria-labelledby="budget-edit-title" onClick={e=>e.stopPropagation()}><div className="budget-edit-modal-heading"><strong id="budget-edit-title">Modifier « {selectedEdit.label} »</strong><button type="button" className="budget-edit-close" aria-label="Fermer" onClick={()=>setSelectedEdit(null)}>×</button></div><label>Catégorie du tableau de bord<select value={editGroup} onChange={e=>setEditGroup(e.target.value)}>{categories.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select></label><label>Sous-catégorie<input value={editSubcategory} onChange={e=>setEditSubcategory(e.target.value)} placeholder="Nom de la sous-catégorie"/></label><div className="budget-edit-modal-actions"><button type="button" className="secondary-action" onClick={()=>setSelectedEdit(null)}>Annuler</button><button type="button" className="primary-action" disabled={savingMapping} onClick={()=>void saveEdit()}>{savingMapping?'Enregistrement…':'Enregistrer'}</button></div></section></div>}
 </div>
}
