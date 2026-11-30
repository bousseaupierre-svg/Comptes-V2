import { useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshCw, Wallet, Building2, Landmark, Users } from 'lucide-react'
import { supabase } from '../../../supabase'

type OwnerShare = { id: string; nom: string; quote_part: number }
type Account = { id: string; nom: string; typeCode?: string; balance?: number | null; archived_at?: string | null; compte_parent_id?: string | null; owners?: OwnerShare[] }
type Property = { id: string; nom: string; compte_id: string | null; notes: string | null }
type Value = { bien_id: string; date_valorisation: string; valeur: number }
type Loan = { id: string; bien_id: string; nom: string; archived_at?: string | null }
type Due = { pret_id: string; date_echeance: string; capital_restant_du: number | null }
type AccountSnapshot = { compte_id: string; date_solde: string; solde: number }
type HistoryRow = { month: string; net: number }

const eur = (n: number) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n)
const fallbackValue = (s: string | null) => { const m = s?.match(/valeur(?: totale)? de référence ([0-9 .]+,[0-9]{2})\s*€/i); return m ? Number(m[1].replace(/\s/g, '').replace(/\./g, '').replace(',', '.')) : null }

export default function WealthPage({ foyerId, accounts }: { foyerId: string; accounts: Account[] }) {
  const [properties, setProperties] = useState<Property[]>([])
  const [values, setValues] = useState<Value[]>([])
  const [loans, setLoans] = useState<Loan[]>([])
  const [dues, setDues] = useState<Due[]>([])
  const [accountHistory, setAccountHistory] = useState<AccountSnapshot[]>([])
  const [propertyHistory, setPropertyHistory] = useState<Value[]>([])
  const [loanHistory, setLoanHistory] = useState<Due[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!supabase) return
    setBusy(true); setError('')
    const [p, v, l, ph] = await Promise.all([
      supabase.from('biens_immobiliers').select('id,nom,compte_id,notes').eq('foyer_id', foyerId).is('archived_at', null),
      supabase.from('valorisation_immobilieres').select('bien_id,date_valorisation,valeur').eq('foyer_id', foyerId).eq('est_courante', true).order('date_valorisation', { ascending: false }),
      supabase.from('prets_immobiliers').select('id,bien_id,nom,archived_at').eq('foyer_id', foyerId).is('archived_at', null),
      supabase.from('valorisation_immobilieres').select('bien_id,date_valorisation,valeur').eq('foyer_id', foyerId).order('date_valorisation', { ascending: true })
    ])
    for (const r of [p, v, l, ph]) if (r.error) setError(r.error.message)
    const propertyRows = (p.data ?? []) as Property[]
    const loanRows = (l.data ?? []) as Loan[]
    setProperties(propertyRows); setValues((v.data ?? []) as Value[]); setPropertyHistory((ph.data ?? []) as Value[]); setLoans(loanRows)
    const accountIds = accounts.filter(a => !a.archived_at && !a.compte_parent_id && !['bien_immobilier','pret_immobilier'].includes(a.typeCode ?? '')).map(a => a.id)
    if (accountIds.length) { const sh = await supabase.from('soldes_comptes').select('compte_id,date_solde,solde').eq('foyer_id', foyerId).in('compte_id', accountIds).order('date_solde', { ascending: true }); if (sh.error) setError(sh.error.message); setAccountHistory((sh.data ?? []) as AccountSnapshot[]) } else setAccountHistory([])
    if (loanRows.length) {
      const d = await supabase.from('echeances_prets').select('pret_id,date_echeance,capital_restant_du').eq('foyer_id', foyerId).in('pret_id', loanRows.map(x => x.id)).order('date_echeance', { ascending: false })
      if (d.error) setError(d.error.message)
      setDues((d.data ?? []) as Due[]); setLoanHistory((d.data ?? []) as Due[])
    } else { setDues([]); setLoanHistory([]) }
    setBusy(false)
  }, [foyerId, accounts])

  useEffect(() => { void load() }, [load])

  const history = useMemo<HistoryRow[]>(() => {
    const activeAccounts = accounts.filter(a => !a.archived_at && !a.compte_parent_id && !['bien_immobilier','pret_immobilier'].includes(a.typeCode ?? ''))
    const dates = [...accountHistory.map(x => x.date_solde), ...propertyHistory.map(x => x.date_valorisation), ...loanHistory.map(x => x.date_echeance)].sort()
    if (!dates.length) return []
    const first = new Date(dates[0] + 'T12:00:00'); first.setDate(1)
    const now = new Date(); now.setDate(1)
    const months: string[] = []; const cursor = new Date(first)
    while (cursor <= now && months.length < 120) { months.push(cursor.toISOString().slice(0,7)); cursor.setMonth(cursor.getMonth()+1) }
    const latestBefore = (items: any[], key: string, dateKey: string, id: string, end: string) => items.filter(x => x[key] === id && x[dateKey] <= end).sort((a,b) => b[dateKey].localeCompare(a[dateKey]))[0]
    return months.map(month => { const end = month + '-31'; const financial = activeAccounts.reduce((sum,a) => { const s = latestBefore(accountHistory,'compte_id','date_solde',a.id,end); return sum + (s ? Number(s.solde)||0 : 0) },0); const realEstate = properties.reduce((sum,p) => { const v = latestBefore(propertyHistory,'bien_id','date_valorisation',p.id,end); return sum + (v ? Number(v.valeur)||0 : 0) },0); const debt = loans.reduce((sum,l) => { const d = latestBefore(loanHistory,'pret_id','date_echeance',l.id,end); return sum + Math.max(0,Number(d?.capital_restant_du)||0) },0); return { month, net: financial + realEstate - debt } })
  }, [accounts, accountHistory, propertyHistory, loanHistory, properties, loans])

  const model = useMemo(() => {
    const latestValues = new Map<string, Value>()
    for (const v of values) if (!latestValues.has(v.bien_id)) latestValues.set(v.bien_id, v)
    const latestDues = new Map<string, Due>()
    for (const d of dues) if (!latestDues.has(d.pret_id)) latestDues.set(d.pret_id, d)
    const activeAccounts = accounts.filter(a => !a.archived_at && !a.compte_parent_id && !['bien_immobilier', 'pret_immobilier'].includes(a.typeCode ?? ''))
    const accountTotal = activeAccounts.reduce((s, a) => s + (Number(a.balance) || 0), 0)
    const propertyValues = properties.map(p => ({ property: p, value: Number(latestValues.get(p.id)?.valeur ?? fallbackValue(p.notes) ?? 0) }))
    const realEstateTotal = propertyValues.reduce((s, p) => s + p.value, 0)
    const debtRows = loans.map(l => ({ loan: l, balance: Math.max(0, Number(latestDues.get(l.id)?.capital_restant_du) || 0) }))
    const debtTotal = debtRows.reduce((s, d) => s + d.balance, 0)
    const owners = new Map<string, { name: string; assets: number; debt: number }>()
    const add = (shares: OwnerShare[] | undefined, amount: number, kind: 'assets' | 'debt') => {
      const usable = shares?.filter(x => x.id && x.quote_part > 0) ?? []
      if (!usable.length) {
        const key = 'unassigned'; const item = owners.get(key) ?? { name: 'Non attribué', assets: 0, debt: 0 }
        item[kind] += amount; owners.set(key, item); return
      }
      for (const share of usable) {
        const item = owners.get(share.id) ?? { name: share.nom, assets: 0, debt: 0 }
        item[kind] += amount * share.quote_part / 100; owners.set(share.id, item)
      }
    }
    for (const a of activeAccounts) add(a.owners, Number(a.balance) || 0, 'assets')
    for (const p of propertyValues) {
      const account = accounts.find(a => a.id === p.property.compte_id)
      add(account?.owners, p.value, 'assets')
    }
    for (const d of debtRows) {
      const property = properties.find(p => p.id === d.loan.bien_id)
      const account = accounts.find(a => a.id === property?.compte_id)
      add(account?.owners, d.balance, 'debt')
    }
    return { accountTotal, realEstateTotal, debtTotal, net: accountTotal + realEstateTotal - debtTotal, owners: [...owners.values()].sort((a, b) => (b.assets - b.debt) - (a.assets - a.debt)), propertyCount: properties.length, loanCount: loans.length }
  }, [accounts, properties, values, loans, dues])

  return <div className="module-page">
    <div className="page-heading"><div><span className="eyebrow">VISION CONSOLIDÉE DU FOYER</span><h1>Patrimoine</h1><p className="muted">Actifs financiers et immobiliers, moins les capitaux restant dus.</p></div><button className="icon-btn" onClick={() => void load()} aria-label="Actualiser"><RefreshCw size={16}/></button></div>
    {error && <div className="error-box">{error}</div>}
    <section className="metrics-grid">
      <article className="metric-card"><div className="metric-icon violet"><Wallet size={18}/></div><span className="metric-label">Actifs financiers</span><strong className="metric-value">{eur(model.accountTotal)}</strong><small>Soldes des comptes principaux</small></article>
      <article className="metric-card"><div className="metric-icon blue"><Building2 size={18}/></div><span className="metric-label">Immobilier</span><strong className="metric-value">{eur(model.realEstateTotal)}</strong><small>{model.propertyCount} bien(s), valeur la plus récente</small></article>
      <article className="metric-card"><div className="metric-icon orange"><Landmark size={18}/></div><span className="metric-label">Capital restant dû</span><strong className="metric-value">− {eur(model.debtTotal)}</strong><small>{model.loanCount} prêt(s), dernière échéance connue</small></article>
      <article className="metric-card"><div className="metric-icon green"><Users size={18}/></div><span className="metric-label">Patrimoine net</span><strong className="metric-value">{eur(model.net)}</strong><small>Vision actuelle du foyer</small></article>
    </section>
    <section className="surface"><div className="surface-heading"><div><h2>Évolution du patrimoine net</h2><p>Historique mensuel à partir des soldes et valorisations conservés.</p></div></div>{history.length>1 ? <div className="wealth-chart"><svg viewBox="0 0 640 190" role="img" aria-label="Courbe historique du patrimoine net"><polyline fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" points={history.map((p,i)=>{const min=Math.min(...history.map(x=>x.net)),max=Math.max(...history.map(x=>x.net)),x=18+i*604/(history.length-1),y=162-(p.net-min)/(max-min||1)*132;return x+','+y}).join(' ')}/></svg><div className="chart-labels"><span>{history[0].month}</span><b>{eur(history[history.length-1].net)}</b><span>{history[history.length-1].month}</span></div></div> : <div className="empty-state">Historique insuffisant pour tracer une évolution mensuelle.</div>}</section>
    <section className="surface"><div className="surface-heading"><div><h2>Répartition par propriétaire</h2><p>Quotes-parts des comptes et des biens liés à un compte</p></div></div>
      {busy ? <div className="empty-state">Chargement…</div> : model.owners.length ? model.owners.map((o, i) => <article className="data-card" key={i}><div><b>{o.name}</b><small>Actifs {eur(o.assets)} · Dettes {eur(o.debt)}</small></div><strong>{eur(o.assets - o.debt)}</strong></article>) : <div className="empty-state">Aucune répartition disponible.</div>}
      <p className="muted">Les biens sans compte associé et les actifs sans propriétaire attribué sont présentés séparément. Les valorisations de placements ne sont pas ajoutées une seconde fois aux soldes des comptes.</p>
    </section>
  </div>
}
