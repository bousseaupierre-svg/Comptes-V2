import { useCallback, useEffect, useMemo, useState } from 'react'
import { Plus, RefreshCw, Bitcoin, ArrowLeft, TrendingUp } from 'lucide-react'
import { supabase } from '../../../supabase'

type Asset = { id: string; nom: string; compte_id: string }
type Movement = { id: string; date_mouvement: string; quantite_delta: number; prix_unitaire: number | null; frais: number | null; libelle: string | null; transaction_id: string | null }
type Account = { id: string; nom: string; typeCode?: string }
const eur = (n: number) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 }).format(n)
const today = () => new Date().toISOString().slice(0, 10)

export default function DcaBitcoinPanel({ foyerId, userId, accounts, onBack }: { foyerId: string; userId: string; accounts: Account[]; onBack: () => void }) {
  const [asset, setAsset] = useState<Asset | null>(null)
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [rows, setRows] = useState<Movement[]>([])
  const [marketValue,setMarketValue]=useState<number|null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ date: today(), amount: '30', quantity: '', fees: '0' })
  const load = useCallback(async () => {
    if (!supabase) return
    setError('')
    const { data: assets, error: ae } = await supabase.from('actifs').select('id,nom,compte_id').eq('foyer_id', foyerId).eq('type_actif', 'crypto').is('archived_at', null).order('nom')
    if (ae) { setError(ae.message); return }
    const btc = (assets ?? []).find((a: Asset) => /^(btc|bitcoin( \\(btc\\))?)$/i.test(a.nom.trim()) && accounts.some(c => c.id === a.compte_id && c.nom.toLocaleLowerCase('fr').includes('kraken')))
    if (!btc) { setAsset(null); setRows([]); setError('Actif BTC du compte Kraken introuvable.'); return }
    setAsset(btc)
    const { data: category, error: ce } = await supabase.from('categories').select('id').eq('foyer_id', foyerId).eq('nom', 'DCA-Crypto').is('archived_at', null).maybeSingle()
    if (ce) { setError(ce.message); return }
    setCategoryId(category?.id ?? null)
    const { data, error: me } = await supabase.from('mouvements_actifs').select('id,date_mouvement,quantite_delta,prix_unitaire,frais,libelle,transaction_id').eq('foyer_id', foyerId).eq('actif_id', btc.id).eq('type_mouvement', 'achat').order('date_mouvement', { ascending: false })
    if (me) setError(me.message); else setRows((data ?? []) as Movement[])
    const {data:valuation,error:ve}=await supabase.from('valorisations').select('valeur_totale').eq('foyer_id',foyerId).eq('actif_id',btc.id).eq('est_courante',true).order('date_valorisation',{ascending:false}).limit(1).maybeSingle()
    if(ve)setError(ve.message);else setMarketValue(valuation?Number(valuation.valeur_totale):null)
  }, [foyerId, accounts])
  useEffect(() => { void load() }, [load])
  const stats = useMemo(() => rows.reduce((s, r) => ({ quantity: s.quantity + Number(r.quantite_delta || 0), invested: s.invested + Number(r.prix_unitaire || 0) * Number(r.quantite_delta || 0) + Number(r.frais || 0) }), { quantity: 0, invested: 0 }), [rows])
  const cumulative=useMemo(()=>{let total=0;return [...rows].sort((a,b)=>a.date_mouvement.localeCompare(b.date_mouvement)).map(r=>{total+=Number(r.prix_unitaire||0)*Number(r.quantite_delta||0)+Number(r.frais||0);return {date:r.date_mouvement,value:total}})},[rows])
  const pnl=marketValue===null?null:marketValue-stats.invested
  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!supabase || !asset) return
    const amount = Number(form.amount), quantity = Number(form.quantity), fees = Number(form.fees || 0)
    if (!(amount > 0 && quantity > 0 && fees >= 0)) { setError('Saisis un montant et une quantité positifs.'); return }
    setBusy(true); setError('')
    try {
      const account = accounts.find(a => a.nom.trim().toLocaleLowerCase('fr') === 'pierre')
      if (!account) throw new Error('Compte courant Pierre introuvable.')
      if (!categoryId) throw new Error('Catégorie DCA-Crypto introuvable.')
      const { data: tx, error: te } = await supabase.from('transactions').insert({ foyer_id: foyerId, compte_id: account.id, categorie_id: categoryId, date_operation: form.date, libelle: 'Achat DCA-Crypto BTC', montant: -(amount + fees), origine: 'manuel', created_by: userId }).select('id').single()
      if (te) throw te
      const { error: me } = await supabase.from('mouvements_actifs').insert({ foyer_id: foyerId, actif_id: asset.id, date_mouvement: form.date, type_mouvement: 'achat', quantite_delta: quantity, prix_unitaire: amount / quantity, frais: fees, transaction_id: tx.id, libelle: 'Achat DCA Bitcoin', created_by: userId })
      if (me) {
        await supabase.from('transactions').update({ archived_at: new Date().toISOString() }).eq('id', tx.id)
        throw me
      }
      setOpen(false); setForm({ date: today(), amount: '30', quantity: '', fees: '0' }); await load()
    } catch (e) { setError(e instanceof Error ? e.message : 'Erreur lors de l’enregistrement de l’achat.') }
    finally { setBusy(false) }
  }
  return <div className="module-page">
    <div className="page-heading"><div><button className="secondary-action" onClick={onBack}><ArrowLeft size={14}/> Retour aux placements</button><span className="eyebrow">ACHATS RÉCURRENTS</span><h2>DCA Bitcoin</h2><p className="muted">Historique des achats de BTC, débité du compte courant Pierre.</p></div><button className="primary-action" onClick={() => setOpen(true)} disabled={!asset}><Plus size={16}/> Ajouter un achat</button></div>
    {error && <div className="error-box">{error}</div>}
    <section className="metrics-grid"><article className="metric-card"><div className="metric-icon orange"><Bitcoin size={18}/></div><span className="metric-label">BTC acquis</span><strong className="metric-value">{stats.quantity.toFixed(8)} BTC</strong></article><article className="metric-card"><div className="metric-icon blue"><RefreshCw size={18}/></div><span className="metric-label">Capital investi</span><strong className="metric-value">{eur(stats.invested)}</strong></article><article className="metric-card"><div className="metric-icon green"><Bitcoin size={18}/></div><span className="metric-label">Valeur actuelle</span><strong className="metric-value">{marketValue===null?'—':eur(marketValue)}</strong></article><article className="metric-card"><div className="metric-icon violet"><TrendingUp size={18}/></div><span className="metric-label">Plus / moins-value</span><strong className={'metric-value '+(pnl!==null&&pnl>=0?'positive':'negative')}>{pnl===null?'À valoriser':(pnl>=0?'+':'')+eur(pnl)}</strong></article></section>
    <section className="surface"><div className="surface-heading"><div><h3>Évolution des achats cumulés</h3><p>Montant investi cumulé à chaque achat, classé chronologiquement.</p></div></div>{cumulative.length>1?<div className="dca-line-chart"><svg viewBox="0 0 640 180" role="img" aria-label="Courbe des achats cumulés"><line x1="20" y1="150" x2="620" y2="150" stroke="currentColor" opacity=".2"/><polyline fill="none" stroke="#4779bd" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" points={cumulative.map((p,i)=>{const max=Math.max(1,...cumulative.map(x=>x.value));return (20+i*600/(cumulative.length-1))+','+(150-p.value/max*125)}).join(' ')}/></svg><div className="chart-labels"><span>{cumulative[0].date}</span><b>{eur(cumulative[cumulative.length-1].value)}</b><span>{cumulative[cumulative.length-1].date}</span></div></div>:<div className="empty-state">Ajoute plusieurs achats pour afficher la courbe.</div>}</section>
    <section className="surface"><div className="surface-heading"><div><h3>Historique des achats</h3><p>Les achats sont conservés indépendamment des valorisations de marché.</p></div><button className="icon-btn" onClick={() => void load()} aria-label="Actualiser"><RefreshCw size={16}/></button></div>
      {rows.length ? <div className="operation-list">{rows.map(r => <article className="operation-row" key={r.id}><div className="operation-date">{new Intl.DateTimeFormat('fr-FR',{day:'2-digit',month:'short',year:'numeric'}).format(new Date(r.date_mouvement+'T12:00:00'))}</div><div className="operation-main"><b>{r.libelle || 'Achat BTC'}</b><small>{Number(r.quantite_delta).toLocaleString('fr-FR',{minimumFractionDigits:8,maximumFractionDigits:11})} BTC · {r.prix_unitaire ? eur(Number(r.prix_unitaire))+'/BTC' : 'Prix non renseigné'}</small></div><strong className="negative">{eur(Number(r.prix_unitaire || 0)*Number(r.quantite_delta || 0)+Number(r.frais || 0))}</strong></article>)}</div> : <div className="empty-state">Aucun achat DCA enregistré.</div>}
    </section>
    {open && <div className="modal-backdrop" onClick={() => setOpen(false)}><form className="modal-card" onClick={e => e.stopPropagation()} onSubmit={save}><h3>Nouvel achat Bitcoin</h3><label>Date d’achat<input type="date" required value={form.date} onChange={e => setForm({...form,date:e.target.value})}/></label><label>Montant investi (€)<input type="number" min="0.01" step="0.01" required value={form.amount} onChange={e => setForm({...form,amount:e.target.value})}/></label><label>Quantité BTC achetée<input type="number" min="0.00000001" step="0.00000001" required value={form.quantity} onChange={e => setForm({...form,quantity:e.target.value})}/></label><label>Frais (€)<input type="number" min="0" step="0.01" value={form.fees} onChange={e => setForm({...form,fees:e.target.value})}/></label><p className="muted">Le débit est enregistré sur Kraken, compte attribué à Pierre.</p><div className="modal-actions"><button type="button" className="secondary-action" onClick={() => setOpen(false)}>Annuler</button><button className="primary-action" disabled={busy}>{busy?'Enregistrement…':'Enregistrer l’achat'}</button></div></form></div>}
  </div>
}
