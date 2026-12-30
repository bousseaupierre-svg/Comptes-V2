import { useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshCw, Wallet, Building2, Landmark } from 'lucide-react'
import { supabase } from '../../../supabase'
import { latestByKeyAt, monthEnd, monthRange } from '../../domain/valuation'

type OwnerShare = { id: string; nom: string; quote_part: number }
type Account = { id: string; nom: string; typeCode?: string; configuration?: Record<string, unknown> | null; balance?: number | null; archived_at?: string | null; compte_parent_id?: string | null; owners?: OwnerShare[] }
type Property = { id: string; nom: string; compte_id: string | null; notes: string | null; date_acquisition: string | null }
type Value = { bien_id: string; date_valorisation: string; valeur: number; version?:number }
type Loan = { id: string; bien_id: string; compte_id?: string | null; nom: string; archived_at?: string | null; crd_note?: number; capital_initial?: number; date_deblocage?: string | null; date_premiere_echeance?: string | null }
type Due = { pret_id: string; date_echeance: string; capital_restant_du: number | null }
type AccountSnapshot = { compte_id: string; date_solde: string; solde: number; version?:number; created_at?:string }
type Asset = { id: string; compte_id: string; type_actif: string; nom: string }
type AssetValue = { actif_id: string; date_valorisation: string; valeur_totale: number; version?:number; created_at?:string }
type HistoryRow = { month: string; gross: number; net: number; financial:number; realEstate:number; debt:number; fiscalClaim:number }
type FiscalOperation = { id:string; date_operation:string; type_operation:string; reduction_estimee:number }
type FiscalRefund = { operation_fiscale_id:string; date_remboursement:string; montant:number }

const eur = (n: number) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n)
const today = () => new Date().toISOString().slice(0, 10)
const noteDebt = (s: string | null) => { const m = s?.match(/CRD source\s+([0-9 .]+)\s*€/i); return m ? Number(m[1].replace(/[ .]/g, '')) : null }
const fallbackValue = (s: string | null) => { const m = s?.match(/valeur(?: totale)? de référence\s+([0-9][0-9 .]*(?:,[0-9]{1,2})?)\s*€/i); return m ? Number(m[1].replace(/[ .]/g, '').replace(',', '.')) : null }
const accountCategory = (a: Account) => { switch (a.typeCode) { case 'compte_courant': return 'Comptes courants'; case 'livret_epargne': return 'Livrets et épargne'; case 'assurance_vie': return 'Assurance-vie'; case 'pea': return 'PEA'; case 'per': return 'PER'; case 'compte_crypto': return 'Crypto-actifs'; case 'plateforme_investissement': return 'Portefeuille titres'; case 'investissement_prive': return 'Investissements privés'; case 'especes': return 'Liquidités'; default: return 'Autres actifs financiers' } }

export default function WealthPage({ foyerId, accounts }: { foyerId: string; accounts: Account[] }) {
  const [properties, setProperties] = useState<Property[]>([])
  const [values, setValues] = useState<Value[]>([])
  const [loans, setLoans] = useState<Loan[]>([])
  const [dues, setDues] = useState<Due[]>([])
  const [accountHistory, setAccountHistory] = useState<AccountSnapshot[]>([])
  const [propertyHistory, setPropertyHistory] = useState<Value[]>([])
  const [loanHistory, setLoanHistory] = useState<Due[]>([])
  const [assets, setAssets] = useState<Asset[]>([])
  const [assetValues, setAssetValues] = useState<AssetValue[]>([])
  const [assetHistory, setAssetHistory] = useState<AssetValue[]>([])
  const [fiscalOperations,setFiscalOperations]=useState<FiscalOperation[]>([])
  const [fiscalRefunds,setFiscalRefunds]=useState<FiscalRefund[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [view, setView] = useState<'gross' | 'net'>('net')
  const [selectedOwner,setSelectedOwner]=useState<string|null>(null)
  const [selectedMonth,setSelectedMonth]=useState(new Date().toISOString().slice(0,7))
  const [bookletPeriod,setBookletPeriod]=useState<'12'|'24'|'36'|'60'|'all'>('24')
  const [selectedBookletIds,setSelectedBookletIds]=useState<string[]>(()=>accounts.filter(a=>a.typeCode==='livret_epargne'&&!a.archived_at&&!a.compte_parent_id).map(a=>a.id))

  const load = useCallback(async () => {
    if (!supabase) return
    setBusy(true); setError('')
    const [p, v, l, ph, a, fo, fr] = await Promise.all([
      supabase.from('biens_immobiliers').select('id,nom,compte_id,notes,date_acquisition').eq('foyer_id', foyerId).is('archived_at', null),
      supabase.from('valorisation_immobilieres').select('bien_id,date_valorisation,valeur,version').eq('foyer_id', foyerId).eq('est_courante', true).order('date_valorisation', { ascending: false }),
      supabase.from('prets_immobiliers').select('id,bien_id,compte_id,nom,archived_at,capital_initial,date_deblocage,date_premiere_echeance').eq('foyer_id', foyerId).is('archived_at', null),
      supabase.from('valorisation_immobilieres').select('bien_id,date_valorisation,valeur').eq('foyer_id', foyerId).eq('est_courante', true).order('date_valorisation', { ascending: true }),
      supabase.from('actifs').select('id,compte_id,type_actif,nom').eq('foyer_id', foyerId).is('archived_at', null),
      supabase.from('operations_fiscales').select('id,date_operation,type_operation,reduction_estimee').eq('foyer_id',foyerId).is('archived_at',null),
      supabase.from('operations_fiscales_remboursements').select('operation_fiscale_id,date_remboursement,montant').eq('foyer_id',foyerId)
    ])
    for (const r of [p, v, l, ph, a, fo, fr]) if (r.error) setError(r.error.message)
    setFiscalOperations((fo.data??[]) as FiscalOperation[]); setFiscalRefunds((fr.data??[]) as FiscalRefund[])
    const propertyRows = (p.data ?? []) as Property[]
    const realLoanRows = (l.data ?? []) as Loan[]
    const noteLoans: Loan[] = propertyRows.filter(property => !realLoanRows.some(loan => loan.bien_id === property.id)).flatMap(property => { const crd = noteDebt(property.notes); return crd === null ? [] : [{ id: 'fiche-' + property.id, bien_id: property.id, nom: 'Financement (fiche du bien)', crd_note: crd }] })
    const loanRows = [...realLoanRows, ...noteLoans]
    const assetRows = (a.data ?? []) as Asset[]
    setProperties(propertyRows); setValues((v.data ?? []) as Value[]); setPropertyHistory((ph.data ?? []) as Value[]); setLoans(loanRows); setAssets(assetRows)
    const excludedAccountIds = new Set([...propertyRows.map(x=>x.compte_id), ...realLoanRows.map(x=>x.compte_id).filter(Boolean) as string[]])
    const financialAccounts = accounts.filter(x => !x.archived_at && !x.compte_parent_id && !excludedAccountIds.has(x.id) && !['bien_immobilier', 'pret_immobilier'].includes(x.typeCode ?? ''))
    const accountIds = financialAccounts.map(x => x.id)
    if (accountIds.length) {
      const sh = await supabase.from('soldes_comptes').select('compte_id,date_solde,solde,version,created_at').eq('foyer_id', foyerId).in('compte_id', accountIds).order('date_solde', { ascending: true }).order('version', { ascending: true })
      if (sh.error) setError(sh.error.message)
      setAccountHistory((sh.data ?? []) as AccountSnapshot[])
    } else setAccountHistory([])
    const assetIds = assetRows.map(x => x.id)
    if (assetIds.length) {
      const [current, history] = await Promise.all([
        supabase.from('valorisations').select('actif_id,date_valorisation,valeur_totale,version,created_at').eq('foyer_id', foyerId).eq('est_courante', true).in('actif_id', assetIds).order('date_valorisation', { ascending: false }),
        supabase.from('valorisations').select('actif_id,date_valorisation,valeur_totale').eq('foyer_id', foyerId).eq('est_courante', true).in('actif_id', assetIds).order('date_valorisation', { ascending: true })
      ])
      if (current.error) setError(current.error.message)
      if (history.error) setError(history.error.message)
      setAssetValues((current.data ?? []) as AssetValue[])
      setAssetHistory((history.data ?? []) as AssetValue[])
    } else { setAssetValues([]); setAssetHistory([]) }
    if (realLoanRows.length) {
      const d = await supabase.from('echeances_prets').select('pret_id,date_echeance,capital_restant_du').eq('foyer_id', foyerId).in('pret_id', realLoanRows.map(x => x.id)).lte('date_echeance', today()).order('date_echeance', { ascending: false })
      if (d.error) setError(d.error.message)
      setDues((d.data ?? []) as Due[]); setLoanHistory((d.data ?? []) as Due[])
    } else { setDues([]); setLoanHistory([]) }
    setBusy(false)
  }, [foyerId, accounts])

  useEffect(() => { void load() }, [load])

  const currentAssetByAccount = useMemo(() => {
    const byId = new Map(assets.map(x => [x.id, x]))
    const accountById = new Map(accounts.map(x => [x.id, x]))
    const latestByAsset = latestByKeyAt(assetValues,v=>v.actif_id,v=>v.date_valorisation,'9999-12-31')
    const latestDateByAccount = new Map<string, string>()
    for (const [assetId, v] of latestByAsset) {
      const accountId = byId.get(assetId)?.compte_id
      if (accountId && (!latestDateByAccount.has(accountId) || v.date_valorisation > latestDateByAccount.get(accountId)!)) {
        latestDateByAccount.set(accountId, v.date_valorisation)
      }
    }
    const totals = new Map<string, number>()
    for (const [assetId, v] of latestByAsset) {
      const asset = byId.get(assetId)
      if (!asset?.compte_id) continue
      const account = accountById.get(asset.compte_id)
      // AV et PEA : ne retenir que les supports présents dans le dernier relevé du compte.
      if (['assurance_vie', 'pea'].includes(account?.typeCode ?? '') && v.date_valorisation !== latestDateByAccount.get(asset.compte_id)) continue
      totals.set(asset.compte_id, (totals.get(asset.compte_id) ?? 0) + (Number(v.valeur_totale) || 0))
    }
    return totals
  }, [accounts, assets, assetValues])

  const accountValue = useCallback((a: Account) => {
    const balance = Number(a.balance) || 0
    const assetTotal = currentAssetByAccount.get(a.id) ?? 0
    if (['compte_crypto', 'assurance_vie', 'pea', 'plateforme_investissement'].includes(a.typeCode ?? '')) return Math.max(balance, assetTotal)
    if (a.typeCode === 'investissement_prive') return Math.max(balance, assetTotal, Number(a.configuration?.montant_initial) || 0)
    if (a.balance == null) return assetTotal
    return balance
  }, [currentAssetByAccount])

  const history = useMemo<HistoryRow[]>(() => {
    const excludedAccountIds = new Set([...properties.map(x=>x.compte_id), ...loans.map(x=>x.compte_id).filter(Boolean) as string[]])
    const activeAccounts = accounts.filter(a => !a.archived_at && !a.compte_parent_id && !excludedAccountIds.has(a.id) && !['bien_immobilier', 'pret_immobilier'].includes(a.typeCode ?? ''))
    const dates = [...accountHistory.map(x => x.date_solde), ...propertyHistory.map(x => x.date_valorisation), ...assetHistory.map(x => x.date_valorisation), ...fiscalOperations.map(x=>x.date_operation), ...fiscalRefunds.map(x=>x.date_remboursement), ...loanHistory.map(x => x.date_echeance), ...properties.map(x => x.date_acquisition).filter((x): x is string => !!x)].sort()
    if (!dates.length) return []
    const firstMonth = dates[0].slice(0, 7)
    const currentMonth = today().slice(0, 7)
    const months = monthRange(firstMonth,currentMonth)
    return months.map(month => {
      const end = monthEnd(month)
      const accountSnapshots=latestByKeyAt(accountHistory,x=>x.compte_id,x=>x.date_solde,end)
      const assetSnapshots=latestByKeyAt(assetHistory,x=>x.actif_id,x=>x.date_valorisation,end)
      const propertySnapshots=latestByKeyAt(propertyHistory,x=>x.bien_id,x=>x.date_valorisation,end)
      const loanSnapshots=latestByKeyAt(loanHistory,x=>x.pret_id,x=>x.date_echeance,end)
      const financial = activeAccounts.reduce((sum, account) => {
        const snapshot = accountSnapshots.get(account.id)
        const balance = snapshot ? Number(snapshot.solde) || 0 : 0
        const positionRows = assets.filter(x => x.compte_id === account.id).map(asset => ({
          valuation: assetSnapshots.get(asset.id)
        })).filter((x): x is { valuation: AssetValue } => !!x.valuation)
        const latestAccountDate = positionRows.reduce((latest, x) => x.valuation.date_valorisation > latest ? x.valuation.date_valorisation : latest, '')
        // AV/PEA : un relevé représente un instantané complet. Ne pas additionner
        // des supports provenant de relevés antérieurs à celui du mois considéré.
        const positions = positionRows.reduce((sum, x) => {
          if (['assurance_vie', 'pea'].includes(account.typeCode ?? '') && x.valuation.date_valorisation !== latestAccountDate) return sum
          return sum + (Number(x.valuation.valeur_totale) || 0)
        }, 0)
        const currentMonth = today().slice(0, 7)
        const initialInvestment = month === currentMonth && account.typeCode === 'investissement_prive' ? Number(account.configuration?.montant_initial) || 0 : 0
        const usesAssetValuation = ['compte_crypto', 'assurance_vie', 'pea', 'plateforme_investissement'].includes(account.typeCode ?? '')
        return sum + (usesAssetValuation || account.typeCode === 'investissement_prive' && month === currentMonth || !snapshot ? Math.max(balance, positions, initialInvestment) : balance)
      }, 0)
      const realEstate = properties.reduce((sum, property) => {
        if (property.date_acquisition && month < property.date_acquisition.slice(0, 7)) return sum
        const dedicated = propertySnapshots.get(property.id)
        const linkedAsset = assets.find(x => x.compte_id === property.compte_id)
        const linkedValue = linkedAsset ? assetSnapshots.get(linkedAsset.id) : null
        const account = accounts.find(x => x.id === property.compte_id)
        const share = account?.owners?.reduce((total, owner) => total + (Number(owner.quote_part) || 0), 0) || 100
        return sum + (Number(dedicated?.valeur ?? linkedValue?.valeur_totale) || 0) * share / 100
      }, 0)
      const currentMonth = today().slice(0, 7)
      const debt = loans.reduce((sum, loan) => {
        const d = loanSnapshots.get(loan.id)
        const property = properties.find(p => p.id === loan.bien_id)
        const startDate = loan.date_deblocage ?? property?.date_acquisition ?? loan.date_premiere_echeance
        const loanStarted = !!startDate && month >= startDate.slice(0, 7)
        // Avant la première échéance, le capital initial existe déjà : ne pas afficher artificiellement un patrimoine sans dette.
        const balance = d ? Number(d.capital_restant_du) || 0 : (loanStarted && Number(loan.capital_initial) > 0 ? Number(loan.capital_initial) : month === currentMonth ? Number(loan.crd_note) || 0 : 0)
        return sum + Math.max(0, balance)
      }, 0)
      const fiscalClaim = fiscalOperations.filter(op=>op.date_operation<=end).reduce((sum,op)=>{const received=fiscalRefunds.filter(r=>r.operation_fiscale_id===op.id&&r.date_remboursement<=end).reduce((s,r)=>s+Number(r.montant),0);return sum+Math.max(0,Number(op.reduction_estimee)-received)},0)
      const gross = financial + realEstate + fiscalClaim
      return { month, gross, net: gross - debt, financial, realEstate, debt, fiscalClaim }
    })
  }, [accounts, accountHistory, propertyHistory, assetHistory, assets, properties, loanHistory, loans, fiscalOperations, fiscalRefunds])

  const communalOwner=useMemo(()=>accounts.flatMap(a=>a.owners??[]).find(o=>/joint|commun/i.test(o.nom)),[accounts])
  const model = useMemo(() => {
    const latestValues = latestByKeyAt(values,v=>v.bien_id,v=>v.date_valorisation,'9999-12-31')
    const latestDues = new Map<string, Due>()
    for (const d of dues) if (!latestDues.has(d.pret_id)) latestDues.set(d.pret_id, d)
    const excludedAccountIds = new Set([...properties.map(x=>x.compte_id), ...loans.map(x=>x.compte_id).filter(Boolean) as string[]])
    const activeAccounts = accounts.filter(a => !a.archived_at && !a.compte_parent_id && !excludedAccountIds.has(a.id) && !['bien_immobilier', 'pret_immobilier'].includes(a.typeCode ?? ''))
    const accountTotal = activeAccounts.reduce((s, a) => s + accountValue(a), 0) + fiscalOperations.reduce((sum,op)=>sum+Math.max(0,Number(op.reduction_estimee)-fiscalRefunds.filter(r=>r.operation_fiscale_id===op.id).reduce((s,r)=>s+Number(r.montant),0)),0)
    const propertyValues = properties.map(p => {
      const linked = p.compte_id ? currentAssetByAccount.get(p.compte_id) : undefined
      const account = accounts.find(a => a.id === p.compte_id)
      const share = account?.owners?.reduce((sum, owner) => sum + (Number(owner.quote_part) || 0), 0) || 100
      return { property: p, value: Number(latestValues.get(p.id)?.valeur ?? linked ?? fallbackValue(p.notes) ?? 0) * share / 100 }
    })
    const realEstateTotal = propertyValues.reduce((s, p) => s + p.value, 0)
    const debtRows = loans.map(l => {
      const property = properties.find(p => p.id === l.bien_id)
      const account = accounts.find(a => a.id === property?.compte_id)
      const share = account?.owners?.reduce((sum, owner) => sum + (Number(owner.quote_part) || 0), 0) || 100
      return { loan: l, balance: Math.max(0, Number(latestDues.get(l.id)?.capital_restant_du ?? l.crd_note) || 0) * share / 100 }
    })
    const debtTotal = debtRows.reduce((s, d) => s + d.balance, 0)
    const owners = new Map<string, { id:string; name: string; assets: number; debt: number }>()
    const add = (shares: OwnerShare[] | undefined, amount: number, kind: 'assets' | 'debt') => {
      const usable = shares?.filter(x => x.id && x.quote_part > 0) ?? []
      if (!usable.length) {
        const key = 'unassigned'; const item = owners.get(key) ?? { id:'unassigned', name: 'Non attribué', assets: 0, debt: 0 }
        item[kind] += amount; owners.set(key, item); return
      }
      for (const share of usable) {
        const item = owners.get(share.id) ?? { id:share.id, name: share.nom, assets: 0, debt: 0 }
        item[kind] += amount * share.quote_part / 100; owners.set(share.id, item)
      }
    }
    for (const a of activeAccounts) add(a.owners, accountValue(a), 'assets')
    const fiscalClaimTotal=fiscalOperations.reduce((sum,op)=>sum+Math.max(0,Number(op.reduction_estimee)-fiscalRefunds.filter(r=>r.operation_fiscale_id===op.id).reduce((s,r)=>s+Number(r.montant),0)),0)
    if(fiscalClaimTotal){const key=communalOwner?.id??'unassigned';const item=owners.get(key)??{id:key,name:communalOwner?.nom??'Non attribué',assets:0,debt:0};item.assets+=fiscalClaimTotal;owners.set(key,item)}
    for (const p of propertyValues) {
      const account = accounts.find(a => a.id === p.property.compte_id)
      const share = account?.owners?.reduce((sum, owner) => sum + (Number(owner.quote_part) || 0), 0) || 100
      add(account?.owners, p.value * 100 / share, 'assets')
    }
    for (const d of debtRows) {
      const property = properties.find(p => p.id === d.loan.bien_id)
      const account = accounts.find(a => a.id === property?.compte_id)
      const share = account?.owners?.reduce((sum, owner) => sum + (Number(owner.quote_part) || 0), 0) || 100
      add(account?.owners, d.balance * 100 / share, 'debt')
    }
    const gross = accountTotal + realEstateTotal
    return { accountTotal, realEstateTotal, debtTotal, gross, net: gross - debtTotal, owners: [...owners.values()].sort((a, b) => (b.assets - b.debt) - (a.assets - a.debt)), propertyValues, debtRows, propertyCount: properties.length, loanCount: loans.length }
  }, [accounts, properties, values, loans, dues, accountValue, currentAssetByAccount, fiscalOperations, fiscalRefunds, communalOwner])

  const ownerAccountGroups = useMemo(() => {
    if (!selectedOwner) return []
    const excluded = new Set([...properties.map(p => p.compte_id).filter(Boolean) as string[], ...loans.map(l => l.compte_id).filter(Boolean) as string[]])
    const groups = new Map<string, Account[]>()
    for (const account of accounts.filter(a => {
      if (a.archived_at || a.compte_parent_id || excluded.has(a.id)) return false
      const shares = a.owners?.filter(o => o.id && o.quote_part > 0) ?? []
      return selectedOwner === 'unassigned' ? shares.length === 0 : shares.some(o => o.id === selectedOwner)
    })) {
      const key = accountCategory(account)
      groups.set(key, [...(groups.get(key) ?? []), account])
    }
    return [...groups.entries()].sort((a,b) => a[0].localeCompare(b[0], 'fr'))
  }, [accounts, selectedOwner, properties, loans])

  const selectedHistory=history.find(x=>x.month===selectedMonth)??history[history.length-1]
  useEffect(()=>{if(history.length&&!history.some(x=>x.month===selectedMonth))setSelectedMonth(history[history.length-1].month)},[history,selectedMonth])
  const selectedFinancial=selectedHistory?selectedHistory.financial:model.accountTotal
  const selectedRealEstate=selectedHistory?.realEstate??model.realEstateTotal
  const selectedDebt=selectedHistory?.debt??model.debtTotal
  const monthTitle=selectedMonth?new Intl.DateTimeFormat('fr-FR',{month:'long',year:'numeric'}).format(new Date(selectedMonth+'-01T12:00:00')):''
  const monthIndex=history.findIndex(x=>x.month===selectedMonth)
  const firstRecordedAccounts=useMemo(()=>accounts.flatMap(account=>{const first=accountHistory.filter(x=>x.compte_id===account.id).sort((a,b)=>a.date_solde.localeCompare(b.date_solde))[0];return first?.date_solde.slice(0,7)===selectedMonth&&Number(first.solde)!==0?[{nom:account.nom,montant:Number(first.solde)}]:[]}),[accounts,accountHistory,selectedMonth])
  const firstRecordedTotal=firstRecordedAccounts.reduce((sum,x)=>sum+x.montant,0)
  const shown = selectedHistory ? (view === 'gross' ? selectedHistory.gross : selectedHistory.net) : (view === 'gross' ? model.gross : model.net)
  const [historySelection,setHistorySelection]=useState<string[]>(['financial','realEstate','fiscalClaim','debt','gross','net'])
  const historySeries=[
    {id:'financial',label:'Actifs financiers',color:'#315f91',value:(p:HistoryRow)=>p.financial},
    {id:'realEstate',label:'Immobilier',color:'#2f855a',value:(p:HistoryRow)=>p.realEstate},
    {id:'fiscalClaim',label:'Avantages fiscaux',color:'#805ad5',value:(p:HistoryRow)=>p.fiscalClaim},
    {id:'debt',label:'Capital restant dû',color:'#c05621',value:(p:HistoryRow)=>p.debt},
    {id:'gross',label:'Patrimoine brut',color:'#319795',value:(p:HistoryRow)=>p.gross},
    {id:'net',label:'Patrimoine net',color:'#b83280',value:(p:HistoryRow)=>p.net}
  ]
  const visibleHistorySeries=historySeries.filter(s=>historySelection.includes(s.id))
  const chartValues=history.flatMap(p=>visibleHistorySeries.map(s=>s.value(p)))
  const chartMin=Math.min(0,...chartValues), chartMax=Math.max(1,...chartValues)
  const toggleHistorySeries=(id:string)=>setHistorySelection(current=>current.includes(id)?current.filter(x=>x!==id):[...current,id])
   const bookletAccounts=useMemo(()=>accounts.filter(a=>a.typeCode==='livret_epargne'&&!a.archived_at&&!a.compte_parent_id),[accounts])
   const bookletHistory=useMemo(()=>bookletPeriod==='all'?history:history.slice(-Number(bookletPeriod)),[history,bookletPeriod])
   const bookletSeries=useMemo(()=>bookletAccounts.filter(account=>selectedBookletIds.includes(account.id)).map(account=>{const values=bookletHistory.map(point=>{const snapshot=latestByKeyAt(accountHistory,x=>x.compte_id,x=>x.date_solde,monthEnd(point.month)).get(account.id);return snapshot?Number(snapshot.solde)||0:null});const available=values.filter((x):x is number=>x!==null);return {account,values,current:available.length?available[available.length-1]:null}}),[bookletAccounts,bookletHistory,accountHistory,selectedBookletIds])
   const bookletMax=Math.max(1,...bookletSeries.flatMap(x=>x.values.filter((v):v is number=>v!==null)))
   const bookletColors=['#315f91','#2f855a','#b7791f','#805ad5','#c05621','#319795','#b83280','#4a5568','#718096','#d69e2e']
   const toggleBooklet=(id:string)=>setSelectedBookletIds(current=>current.includes(id)?current.filter(x=>x!==id):[...current,id])
  return <div className="module-page">
    <div className="page-heading"><div><span className="eyebrow">VISION CONSOLIDÉE DU FOYER</span><h1>Patrimoine</h1><p className="muted"></p></div><button className="icon-btn" onClick={() => void load()} aria-label="Actualiser"><RefreshCw size={16}/></button></div>
    {error && <div className="error-box">{error}</div>}
    <div className="month-navigator wealth-month-navigator"><button className="icon-btn" onClick={()=>{const x=history[monthIndex-1];if(x)setSelectedMonth(x.month)}} disabled={monthIndex<=0} aria-label="Mois précédent">‹</button><strong>{monthTitle}</strong><button className="icon-btn" onClick={()=>{const x=history[monthIndex+1];if(x)setSelectedMonth(x.month)}} disabled={monthIndex<0||monthIndex>=history.length-1} aria-label="Mois suivant">›</button></div>
    <section className="surface"><div className="surface-heading"><div><h2>Valeur du patrimoine</h2><p></p></div><div className="tab-strip"><button className={view === 'gross' ? 'selected' : ''} onClick={() => setView('gross')}>Brut</button><button className={view === 'net' ? 'selected' : ''} onClick={() => setView('net')}>Net</button></div></div><strong className="metric-value">{eur(shown)}</strong><small className="muted">{view === 'gross' ? 'Actifs avant déduction des emprunts' : 'Actifs moins les capitaux restant dus'}</small></section>
    <section className="metrics-grid">
      <article className="metric-card"><div className="metric-icon violet"><Wallet size={18}/></div><span className="metric-label">Actifs financiers</span><strong className="metric-value">{eur(selectedFinancial)}</strong><small>Comptes, épargne, placements et crypto</small></article>
      <article className="metric-card"><div className="metric-icon blue"><Building2 size={18}/></div><span className="metric-label">Immobilier</span><strong className="metric-value">{eur(selectedRealEstate)}</strong><small>{model.propertyCount} bien(s), valorisations disponibles</small></article>
      <article className="metric-card"><div className="metric-icon violet"><Landmark size={18}/></div><span className="metric-label">Avantages fiscaux estimés</span><strong className="metric-value">{eur(selectedHistory?.fiscalClaim ?? 0)}</strong><small>Girardin, dons et garde d’enfants non encore imputés</small></article>
      <article className="metric-card"><div className="metric-icon orange"><Landmark size={18}/></div><span className="metric-label">Capital restant dû</span><strong className="metric-value">− {eur(selectedDebt)}</strong><small>{model.loanCount} prêt(s), dernière échéance passée</small></article>
    </section>
    {firstRecordedAccounts.length>0&&<div className="notice-box wealth-history-warning"><span>Historique partiel en {monthTitle} : première valeur enregistrée pour {firstRecordedAccounts.length} compte(s), soit {eur(firstRecordedTotal)}. Ce montant ne signifie pas nécessairement une hausse sur le mois ; aucun solde antérieur n’est disponible pour ces comptes.</span></div>}
    <section className="surface"><div className="surface-heading"><div><h2>Historique détaillé du patrimoine</h2><p>Évolution mensuelle de chaque composante et des totaux</p></div></div>{history.length > 1 ? <><div className="wealth-chart wealth-axis-chart"><div className="wealth-y-axis">{[0,1,2,3,4].map(t=>{const value=chartMax-(chartMax-chartMin)*t/4;return <span key={t}>{eur(value)}</span>})}</div><div className="wealth-plot"><svg viewBox="0 0 640 210" role="img" aria-label="Historique détaillé du patrimoine" preserveAspectRatio="none">{[0,1,2,3,4].map(t=><line key={t} x1="0" x2="640" y1={12+t*43} y2={12+t*43} stroke="currentColor" opacity=".18" strokeDasharray="3 4"/>)}{visibleHistorySeries.map(series=><polyline key={series.id} fill="none" stroke={series.color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" points={history.map((p,i)=>{const x=i*640/(history.length-1),y=12+((chartMax-series.value(p))/(chartMax-chartMin||1))*172;return x+','+y}).join(' ')}/>)}</svg><div className="wealth-x-axis">{history.filter((_,i)=>i===0||i===history.length-1||i%Math.max(1,Math.ceil(history.length/6))===0).map(p=><span key={p.month}>{new Intl.DateTimeFormat('fr-FR',{month:'short',year:'2-digit'}).format(new Date(p.month+'-01T12:00:00'))}</span>)}</div></div></div><div className="wealth-history-selection"><strong>Éléments à afficher</strong><div>{historySeries.map(series=><label key={series.id}><input type="checkbox" checked={historySelection.includes(series.id)} onChange={()=>toggleHistorySeries(series.id)}/><i style={{background:series.color}}/><span>{series.label}</span></label>)}</div></div></> : <div className="empty-state">Historique insuffisant pour tracer une évolution mensuelle.</div>}</section>
    <section className="surface booklet-history-panel"><div className="surface-heading"><div><h2>Historique des livrets et de l’épargne</h2><p></p></div></div><div className="booklet-history-controls"><label>Période<select value={bookletPeriod} onChange={e=>setBookletPeriod(e.target.value as '12'|'24'|'36'|'60'|'all')}><option value="12">1 an</option><option value="24">2 ans</option><option value="36">3 ans</option><option value="60">5 ans</option><option value="all">Tout l’historique</option></select></label><div className="booklet-history-selection"><div className="booklet-history-selection-heading"><strong>Portefeuilles à afficher</strong><button type="button" className="text-button" onClick={()=>setSelectedBookletIds(selectedBookletIds.length===bookletAccounts.length?[]:bookletAccounts.map(a=>a.id))}>{selectedBookletIds.length===bookletAccounts.length?'Tout décocher':'Tout cocher'}</button></div><div className="booklet-history-checkboxes">{bookletAccounts.map((account,index)=><label key={account.id}><input type="checkbox" checked={selectedBookletIds.includes(account.id)} onChange={()=>toggleBooklet(account.id)}/><i style={{background:bookletColors[index%bookletColors.length]}}/><span>{account.nom}</span></label>)}</div></div></div>{bookletSeries.length&&bookletHistory.length>1?<><div className="booklet-history-chart"><div className="booklet-history-y-axis"><span>{eur(bookletMax)}</span><span>{eur(bookletMax/2)}</span><span>0 €</span></div><div className="booklet-history-plot"><svg viewBox="0 0 640 190" role="img" aria-label="Historique des livrets sélectionnés" preserveAspectRatio="none">{[0,1,2].map(i=><line key={i} x1="0" x2="640" y1={10+i*85} y2={10+i*85} stroke="currentColor" opacity=".16" strokeDasharray="3 4"/>)}{bookletSeries.map(series=>{const points=series.values.map((value,i)=>value===null?null:(i*640/Math.max(1,bookletHistory.length-1))+','+(10+(bookletMax-value)/bookletMax*170)).filter(Boolean).join(' ');return points?<polyline key={series.account.id} fill="none" stroke={bookletColors[bookletAccounts.findIndex(a=>a.id===series.account.id)%bookletColors.length]} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" points={points}/>:null})}</svg><div className="wealth-x-axis">{bookletHistory.filter((_,i)=>i===0||i===bookletHistory.length-1||i%Math.max(1,Math.ceil(bookletHistory.length/6))===0).map(p=><span key={p.month}>{new Intl.DateTimeFormat('fr-FR',{month:'short',year:'2-digit'}).format(new Date(p.month+'-01T12:00:00'))}</span>)}</div></div></div><div className="booklet-history-legend">{bookletSeries.map(series=><div key={series.account.id}><i style={{background:bookletColors[bookletAccounts.findIndex(a=>a.id===series.account.id)%bookletColors.length]}}/><span>{series.account.nom}</span><strong>{series.current===null?'—':eur(series.current)}</strong></div>)}</div></>:<div className="empty-state">{bookletAccounts.length?'Coche au moins un portefeuille pour afficher son historique.':'Aucun livret disponible.'}</div>}</section>
    <section className="surface"><div className="surface-heading"><div><h2>Répartition par propriétaire</h2><p></p></div></div>
      {busy ? <div className="empty-state">Chargement…</div> : model.owners.length ? model.owners.map(o => <button type="button" className="data-card owner-detail-button" key={o.id} onClick={()=>setSelectedOwner(o.id)}><div><b>{o.name}</b><small>Actifs {eur(o.assets)} · Dettes {eur(o.debt)}</small></div><strong>{eur(o.assets - o.debt)}</strong><span>Voir le détail ›</span></button>) : <div className="empty-state">Aucune répartition disponible.</div>}
      <p className="muted"></p>
    </section>
    {selectedOwner&&<div className="modal-backdrop" onClick={()=>setSelectedOwner(null)}><div className="modal-card" onClick={e=>e.stopPropagation()}><div className="surface-heading"><div><h2>Détail du patrimoine</h2><p>{model.owners.find(o=>o.id===selectedOwner)?.name}</p></div><button className="secondary-action" onClick={()=>setSelectedOwner(null)}>Fermer</button></div><h3>Comptes et placements par catégorie d’actifs</h3>{ownerAccountGroups.map(([category,items])=><section key={category}><h4>{category}</h4>{items.map(a=><div className="data-card" key={a.id}><span>{a.nom}</span><strong>{eur(selectedOwner === 'unassigned' ? accountValue(a) : accountValue(a)*((a.owners?.find(o=>o.id===selectedOwner)?.quote_part??0)/100))}</strong></div>)}</section>)}{selectedOwner===communalOwner?.id&&<><h3>Avantages fiscaux estimés</h3>{['girardin','don','garde_enfants'].map(type=>{const amount=fiscalOperations.filter(op=>op.type_operation===type).reduce((sum,op)=>sum+Math.max(0,Number(op.reduction_estimee)-fiscalRefunds.filter(r=>r.operation_fiscale_id===op.id).reduce((s,r)=>s+Number(r.montant),0)),0);return <div className="data-card" key={type}><span>{type==='girardin'?'Girardin':type==='don'?'Dons':'Garde d’enfants'}</span><strong>{eur(amount)}</strong></div>})}</>}<h3>Immobilier</h3>{model.propertyValues?.filter((p:any)=>{const shares=accounts.find(a=>a.id===p.property.compte_id)?.owners?.filter(o=>o.id&&o.quote_part>0)??[];return selectedOwner==='unassigned'?shares.length===0:shares.some(o=>o.id===selectedOwner)}).map((p:any)=>{const shares=accounts.find(a=>a.id===p.property.compte_id)?.owners?.filter(o=>o.id&&o.quote_part>0)??[];const share=shares.find(o=>o.id===selectedOwner)?.quote_part??0;return <div className="data-card" key={p.property.id}><span>{p.property.nom}</span><strong>{eur(selectedOwner==='unassigned'?p.value:p.value*share/Math.max(1,shares.reduce((sum,o)=>sum+o.quote_part,0)))}</strong></div>})}<h3>Emprunts</h3>{model.debtRows?.filter((d:any)=>{const p=properties.find(x=>x.id===d.loan.bien_id),shares=accounts.find(x=>x.id===p?.compte_id)?.owners?.filter(o=>o.id&&o.quote_part>0)??[];return selectedOwner==='unassigned'?shares.length===0:shares.some(o=>o.id===selectedOwner)}).map((d:any)=><div className="data-card" key={d.loan.id}><span>{d.loan.nom}</span><strong>− {eur(d.balance)}</strong></div>)}</div></div>}
  </div>
}
