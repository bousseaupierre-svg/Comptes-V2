import { useEffect, useMemo, useState } from 'react'
import { RefreshCw, Archive, TrendingUp, GripVertical, ChevronUp, ChevronDown, ChevronLeft, ChevronRight, FileUp } from 'lucide-react'
import { supabase } from '../../../supabase'

type Account = { id: string; nom: string; typeCode?: string }
type Asset = { id: string; nom: string; code_isin: string | null; ordre: number | null }
type Valuation = { id: string; actif_id: string; date_valorisation: string; valeur_totale: number; quantite: number | null; commentaire: string | null }
const eur = (n: number) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(n)

export default function AssuranceViePanel({ foyerId, account, accounts, onTabChange }: { foyerId: string; userId: string; account: Account; accounts: Account[]; onTabChange: (tab: string) => void }) {
  const [assets, setAssets] = useState<Asset[]>([])
  const [values, setValues] = useState<Valuation[]>([])
  const [transactions, setTransactions] = useState<{ montant: number; date_operation: string }[]>([])
  const [error, setError] = useState('')
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [selectedMonth, setSelectedMonth] = useState('')

  const load = async () => {
    if (!supabase) return
    setError('')
    const [{ data: a, error: ae }, { data: v, error: ve }, { data: cat, error: ce }] = await Promise.all([
      supabase.from('actifs').select('id,nom,code_isin,ordre').eq('foyer_id', foyerId).eq('compte_id', account.id).eq('type_actif', 'fonds').is('archived_at', null).order('ordre', { ascending: true, nullsFirst: false }).order('nom'),
      supabase.from('valorisations').select('id,actif_id,date_valorisation,valeur_totale,quantite,commentaire').eq('foyer_id', foyerId).eq('est_courante', true).order('date_valorisation', { ascending: false }),
      supabase.from('categories').select('id').eq('foyer_id', foyerId).ilike('nom', 'Assurance vie').is('archived_at', null).limit(1).maybeSingle()
    ])
    if (ae || ve || ce) { setError(ae?.message || ve?.message || ce?.message || 'Erreur de chargement'); return }
    const aa = (a ?? []) as Asset[], vv = (v ?? []) as Valuation[]
    setAssets(aa); setValues(vv.filter(x => aa.some(y => y.id === x.actif_id)))
    const holder = account.nom.toLowerCase().includes('marion') ? 'Marion' : 'Pierre'
    const payer = accounts.find(x => x.nom.trim().toLowerCase() === holder.toLowerCase())
    if (payer && cat?.id) {
      const { data: tx, error: te } = await supabase.from('transactions').select('montant,date_operation').eq('foyer_id', foyerId).eq('compte_id', payer.id).eq('categorie_id', cat.id).is('archived_at', null)
      if (te) setError(te.message)
      else setTransactions((tx ?? []).map(x => ({ montant: Number(x.montant || 0), date_operation: x.date_operation })))
    } else setTransactions([])
  }
  useEffect(() => { void load() }, [foyerId, account.id])

  const latestDate = values.map(v => v.date_valorisation).sort().slice(-1)[0] || '—'
  const latestMonth = latestDate === '—' ? new Date().toISOString().slice(0, 7) : latestDate.slice(0, 7)
  const displayMonth = selectedMonth || latestMonth
  const monthLabel = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(new Date(Number(displayMonth.slice(0, 4)), Number(displayMonth.slice(5, 7)) - 1, 1))
  const current = useMemo(() => assets.map(asset => {
    const valuation = values.find(v => v.actif_id === asset.id && v.date_valorisation.slice(0, 7) === displayMonth)
    return { asset, valuation, value: Number(valuation?.valeur_totale ?? 0) }
  }).filter(x => x.valuation && !((x.valuation.commentaire ?? '').includes('support absent du relevé'))), [assets, values, displayMonth])
  const totalValue = current.reduce((s, x) => s + x.value, 0)
  const monthStart = displayMonth + '-01'
  const localDate = (date: Date) => date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0')
  const monthEnd = localDate(new Date(Number(displayMonth.slice(0, 4)), Number(displayMonth.slice(5, 7)), 0))
  const previousMonthEnd = localDate(new Date(Number(displayMonth.slice(0, 4)), Number(displayMonth.slice(5, 7)) - 1, 0))
  const invested = transactions.filter(t => t.date_operation <= monthEnd).reduce((s, t) => s + Math.max(0, -t.montant), 0)
  const monthlyContribution = transactions.filter(t => t.date_operation >= monthStart && t.date_operation <= monthEnd).reduce((s, t) => s + Math.max(0, -t.montant), 0)
  // Compare only funds actually present in the selected month's statement.
  // Funds with no current-month valuation may have been redeemed or matured;
  // carrying their last historical value forward creates a false monthly loss.
  const previousValue = current.reduce((sum, item) => {
    const previous = values.filter(v => v.actif_id === item.asset.id && v.date_valorisation <= previousMonthEnd)
      .sort((a, b) => b.date_valorisation.localeCompare(a.date_valorisation))[0]
    return sum + (previous && !((previous.commentaire ?? '').includes('support absent du relevé')) ? Number(previous.valeur_totale || 0) : 0)
  }, 0)
  const totalGain = totalValue - invested
  const monthlyGain = totalValue - previousValue - monthlyContribution
  const monthValuationDate = current.map(x => x.valuation?.date_valorisation ?? '').sort().slice(-1)[0] || '—'
  function changeMonth(delta: number) {
    const [year, month] = displayMonth.split('-').map(Number)
    const next = new Date(year, month - 1 + delta, 1)
    setSelectedMonth(next.getFullYear() + '-' + String(next.getMonth() + 1).padStart(2, '0'))
  }

  async function persistOrder(next: Asset[]) {
    setAssets(next)
    if (!supabase) return
    for (let i = 0; i < next.length; i++) {
      const { error: e } = await supabase.from('actifs').update({ ordre: i + 1 }).eq('id', next[i].id).eq('compte_id', account.id)
      if (e) { setError("Impossible d'enregistrer le nouvel ordre : " + e.message); await load(); return }
    }
  }
  function moveAsset(id: string, targetId: string) {
    if (id === targetId) return
    const next = [...assets], from = next.findIndex(a => a.id === id), to = next.findIndex(a => a.id === targetId)
    if (from < 0 || to < 0) return
    const [moved] = next.splice(from, 1); next.splice(to, 0, moved); void persistOrder(next)
  }
  function shiftAsset(id: string, direction: -1 | 1) {
    const index = assets.findIndex(a => a.id === id), target = assets[index + direction]
    if (target) moveAsset(id, target.id)
  }
  async function archiveFund(id: string) {
    if (!supabase || !confirm('Archiver ce fonds ? Son historique sera conservé.')) return
    const { error: e } = await supabase.from('actifs').update({ archived_at: new Date().toISOString(), est_actif: false }).eq('id', id)
    if (e) setError(e.message); else await load()
  }

  return <div className="module-page">
    <div className="page-heading"><div><span className="eyebrow">ÉPARGNE & INVESTISSEMENTS</span><h1>Assurance-vie {account.nom.replace(/^Assurance vie\\s*/i, '')}</h1><p className="muted">Historique des valorisations importées depuis les relevés CSV.</p></div><div className="row"><button className="secondary-action" onClick={() => void load()}><RefreshCw size={15}/> Actualiser</button><button className="primary-action" onClick={() => onTabChange('import-av')}><FileUp size={15}/> Importer un CSV</button></div></div>
    <div className="tab-strip">{['placements','dca','crypto','av-pierre','av-marion','pea-pierre','pea-marion','analyse','import-av'].map(t => <button key={t} className={t === (account.nom.toLowerCase().includes('marion') ? 'av-marion' : 'av-pierre') ? 'selected' : ''} onClick={() => onTabChange(t)}>{t === 'dca' ? 'DCA' : t === 'crypto' ? 'Crypto' : t === 'analyse' ? 'Analyse' : t === 'av-pierre' ? 'AV Pierre' : t === 'av-marion' ? 'AV Marion' : t === 'pea-pierre' ? 'PEA Pierre' : t === 'pea-marion' ? 'PEA Marion' : t === 'import-av' ? 'Import AV' : 'Placements'}</button>)}</div>
    <div className="operations-month-navigation"><button type="button" className="icon-btn" aria-label="Mois précédent" onClick={() => changeMonth(-1)}><ChevronLeft size={18}/></button><strong>{monthLabel}</strong><button type="button" className="icon-btn" aria-label="Mois suivant" onClick={() => changeMonth(1)}><ChevronRight size={18}/></button></div>
    {error && <div className="error-box">{error}</div>}
    <section className="metrics-grid">
      <article className="metric-card"><div className="metric-icon blue"><TrendingUp size={18}/></div><span className="metric-label">Montant du patrimoine</span><strong className="metric-value">{eur(totalValue)}</strong></article>
      <article className="metric-card"><span className="metric-label">Capital investi cumulé</span><strong className="metric-value">{eur(invested)}</strong></article>
      <article className="metric-card"><span className="metric-label">+/− value totale</span><strong className="metric-value" style={{ color: totalGain >= 0 ? '#16a34a' : '#dc2626' }}>{eur(totalGain)}</strong></article>
      <article className="metric-card"><span className="metric-label">+/− value mensuelle</span><strong className="metric-value" style={{ color: monthlyGain >= 0 ? '#16a34a' : '#dc2626' }}>{eur(monthlyGain)}</strong></article>
    </section>
    <section className="surface"><div className="surface-heading"><div><h2>Supports détenus</h2><p>{current.length} support(s) présent(s) · valorisation de {monthValuationDate === '—' ? monthLabel : new Date(monthValuationDate + 'T12:00:00').toLocaleDateString('fr-FR')}</p></div></div>
      <div className="operation-list">{current.map(({ asset, value, valuation }, index) => <article className={"operation-row reorderable-row" + (draggedId === asset.id ? ' is-dragging' : '')} key={asset.id} draggable onDragStart={e => { setDraggedId(asset.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', asset.id) }} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain') || draggedId; if (id) moveAsset(id, asset.id); setDraggedId(null) }} onDragEnd={() => setDraggedId(null)}>
        <span className="drag-handle" title="Glisser pour réordonner"><GripVertical size={18}/></span><div className="operation-main"><b>{asset.nom}</b><small>{asset.code_isin || 'Sans ISIN'} · {valuation?.date_valorisation || 'Non valorisé'}{valuation?.quantite != null ? ' · ' + valuation.quantite.toLocaleString('fr-FR') + ' parts' : ''}</small></div><strong>{eur(value)}</strong><div className="order-actions"><button className="icon-btn" title="Monter" disabled={index === 0} onClick={() => shiftAsset(asset.id, -1)}><ChevronUp size={15}/></button><button className="icon-btn" title="Descendre" disabled={index === assets.length - 1} onClick={() => shiftAsset(asset.id, 1)}><ChevronDown size={15}/></button></div><button className="icon-btn" title="Archiver le fonds" onClick={() => void archiveFund(asset.id)}><Archive size={15}/></button>
      </article>)}{!current.length && <div className="empty-state">Aucun support présent sur ce mois. Choisis un autre mois ou importe un relevé CSV.</div>}</div>
    </section>
  </div>
}
