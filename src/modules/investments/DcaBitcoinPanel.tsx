import { useCallback, useEffect, useMemo, useState } from 'react'
import { Plus, RefreshCw, Bitcoin, TrendingUp, Trash2 } from 'lucide-react'
import { supabase } from '../../../supabase'

type Asset = { id: string; nom: string; compte_id: string }
type Movement = { id: string; date_mouvement: string; quantite_delta: number; prix_unitaire: number | null; frais: number | null; libelle: string | null; transaction_id: string | null }
type Account = { id: string; nom: string; typeCode?: string }
const eur = (n: number) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 }).format(n)
const today = () => new Date().toISOString().slice(0, 10)

export default function DcaBitcoinPanel({ foyerId, userId, accounts, onTabChange }: { foyerId: string; userId: string; accounts: Account[]; onTabChange: (tab:string)=>void }) {
  const [asset, setAsset] = useState<Asset | null>(null)
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [rows, setRows] = useState<Movement[]>([])
  const [marketPrice,setMarketPrice]=useState<number|null>(null)
  const [showHistory,setShowHistory]=useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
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
    const {data:valuation,error:ve}=await supabase.from('valorisations').select('valeur_totale,prix_unitaire,quantite').eq('foyer_id',foyerId).eq('actif_id',btc.id).eq('est_courante',true).order('date_valorisation',{ascending:false}).limit(1).maybeSingle()
    if(ve)setError(ve.message);else setMarketPrice(valuation?(Number(valuation.prix_unitaire)||((Number(valuation.quantite)>0)?Number(valuation.valeur_totale)/Number(valuation.quantite):null)):null)
  }, [foyerId, accounts])
  useEffect(() => { void load() }, [load])
  const stats = useMemo(() => rows.reduce((s, r) => ({ quantity: s.quantity + Number(r.quantite_delta || 0), invested: s.invested + Number(r.prix_unitaire || 0) * Number(r.quantite_delta || 0) + Number(r.frais || 0) }), { quantity: 0, invested: 0 }), [rows])
  const purchasePrices=useMemo(()=>[...rows].filter(r=>Number(r.quantite_delta)>0&&Number(r.prix_unitaire)>0).sort((a,b)=>a.date_mouvement.localeCompare(b.date_mouvement)).map(r=>({date:r.date_mouvement,price:Number(r.prix_unitaire)})),[rows])
  const dcaTheoreticalValue=marketPrice===null?null:marketPrice*stats.quantity
  const pnl=dcaTheoreticalValue===null?null:dcaTheoreticalValue-stats.invested
  async function removePurchase(row: Movement) {
    if (!supabase) return
    const dateLabel = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' }).format(new Date(row.date_mouvement + 'T12:00:00'))
    if (!window.confirm(`Supprimer l'achat DCA du ${dateLabel} ? Le mouvement BTC sera retiré et le débit associé sera archivé.`)) return
    setDeletingId(row.id); setError('')
    try {
      // Archive the cash transaction first, then remove the linked BTC movement.
      if (row.transaction_id) {
        const { error: transactionError } = await supabase.from('transactions').update({ archived_at: new Date().toISOString() }).eq('foyer_id', foyerId).eq('id', row.transaction_id)
        if (transactionError) throw new Error(`Impossible d'archiver le débit associé : ${transactionError.message}`)
      }
      const { error: movementError } = await supabase.from('mouvements_actifs').delete().eq('foyer_id', foyerId).eq('id', row.id)
      if (movementError) {
        if (row.transaction_id) {
          const { error: restoreError } = await supabase.from('transactions').update({ archived_at: null }).eq('foyer_id', foyerId).eq('id', row.transaction_id)
          if (restoreError) throw new Error(`Suppression du mouvement impossible : ${movementError.message}. La réactivation du débit a également échoué : ${restoreError.message}`)
        }
        throw movementError
      }
      await load()
    } catch (e) {
      const detail = e && typeof e === 'object' ? e as { message?: string; code?: string } : null
      setError(`Échec de la suppression de l'achat : ${detail?.message || (e instanceof Error ? e.message : String(e))}${detail?.code ? ` (${detail.code})` : ''}`)
    } finally {
      setDeletingId(null)
    }
  }
  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!supabase || !asset) return
    const amount = Number(form.amount), quantity = Number(form.quantity), fees = Number(form.fees || 0)
    if (!(amount > 0 && quantity > 0 && fees >= 0)) { setError('Saisis un montant et une quantité positifs.'); return }
    setBusy(true); setError('')
    let saveStage = 'création du débit sur le compte Pierre'
    try {
      const account = accounts.find(a => a.nom.trim().toLocaleLowerCase('fr') === 'pierre')
      if (!account) throw new Error('Compte courant Pierre introuvable.')
      if (!categoryId) throw new Error('Catégorie DCA-Crypto introuvable.')
      const { data: tx, error: te } = await supabase.from('transactions').insert({ foyer_id: foyerId, compte_id: account.id, categorie_id: categoryId, date_operation: form.date, libelle: 'Achat DCA-Crypto BTC', montant: -(amount + fees), origine: 'manuel', created_by: userId }).select('id').single()
      if (te) throw te
      saveStage = 'enregistrement de la quantité de BTC achetée'
      const { error: me } = await supabase.from('mouvements_actifs').insert({ foyer_id: foyerId, actif_id: asset.id, date_mouvement: form.date, type_mouvement: 'achat', quantite_delta: quantity, prix_unitaire: amount / quantity, frais: fees, transaction_id: tx.id, libelle: 'Achat DCA Bitcoin', created_by: userId })
      if (me) {
        await supabase.from('transactions').update({ archived_at: new Date().toISOString() }).eq('id', tx.id)
        throw me
      }
      setOpen(false); setForm({ date: today(), amount: '30', quantity: '', fees: '0' }); await load()
    } catch (e) {
      const detail = e && typeof e === 'object' ? e as { message?: string; details?: string; hint?: string; code?: string } : null
      const message = detail?.message || (e instanceof Error ? e.message : String(e || 'Erreur inconnue'))
      const extra = [detail?.code, detail?.details, detail?.hint].filter(Boolean).join(' · ')
      setError(`Échec de ${saveStage} : ${message}${extra ? ` (${extra})` : ''}`)
    }
    finally { setBusy(false) }
  }
  return <div className="module-page">
    <div className="page-heading"><div><span className="eyebrow">ÉPARGNE & INVESTISSEMENTS</span><h1>DCA Bitcoin</h1><p className="muted">Achats BTC, valorisation au cours de marché et plus ou moins-value.</p></div></div><div className="tab-strip">{['placements','dca','crypto','av-pierre','av-marion','pea-pierre','pea-marion','analyse','import-av'].map(t=><button key={t} className={t==='dca'?'selected':''} onClick={()=>onTabChange(t)}>{t==='dca'?'DCA':t==='crypto'?'Crypto':t==='analyse'?'Analyse':t==='import-av'?'Import AV':t==='av-pierre'?'AV Pierre':t==='av-marion'?'AV Marion':t==='pea-pierre'?'PEA Pierre':t==='pea-marion'?'PEA Marion':'Placements'}</button>)}</div>
    {error && <div className="error-box">{error}</div>}
    <section className="metrics-grid"><article className="metric-card"><div className="metric-icon orange"><Bitcoin size={18}/></div><span className="metric-label">BTC achetés via DCA</span><strong className="metric-value">{stats.quantity.toFixed(8)} BTC</strong></article><article className="metric-card"><div className="metric-icon blue"><RefreshCw size={18}/></div><span className="metric-label">Capital investi en DCA</span><strong className="metric-value">{eur(stats.invested)}</strong></article><article className="metric-card"><div className="metric-icon violet"><TrendingUp size={18}/></div><span className="metric-label">P/L théorique des achats DCA</span><strong className={'metric-value '+(pnl!==null&&pnl>=0?'positive':'negative')}>{pnl===null||!rows.length?'Historique manquant':(pnl>=0?'+':'')+eur(pnl)}</strong></article></section>
    <p className="muted">BTC achetés via DCA = somme des quantités des achats enregistrés sur Kraken. BTC détenus = somme des quantités valorisées actuellement sur Kraken et Ledger. La valeur actuelle du portefeuille est la somme des dernières valorisations des deux sources. Le P/L DCA est indicatif : quantité achetée cumulée × dernier cours BTC/EUR Kraken, moins le capital DCA ; il ne tient pas compte des transferts ou ventes non enregistrés comme mouvements.</p><section className="surface"><div className="surface-heading"><div><h3>Prix d’achat du Bitcoin</h3><p>Prix unitaire en euros payé à chaque achat, frais exclus.</p></div></div>{purchasePrices.length>1?<div className="dca-line-chart wealth-axis-chart"><div className="wealth-y-axis">{[0,1,2,3,4].map(t=>{const prices=purchasePrices.map(p=>p.price),min=Math.min(0,...prices),max=Math.max(...prices);return <span key={t}>{eur(max-(max-min)*t/4)}</span>})}</div><div className="wealth-plot"><svg viewBox="0 0 640 210" role="img" aria-label="Évolution du prix d'achat du Bitcoin" preserveAspectRatio="none">{[0,1,2,3,4].map(t=><line key={t} x1="0" x2="640" y1={12+t*43} y2={12+t*43} stroke="currentColor" opacity=".18" strokeDasharray="3 4"/>)}<polyline fill="none" stroke="#4779bd" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" points={purchasePrices.map((p,i)=>{const prices=purchasePrices.map(x=>x.price),min=Math.min(0,...prices),max=Math.max(...prices);return (i*640/(purchasePrices.length-1))+','+(12+(max-p.price)/(max-min||1)*172)}).join(' ')}/></svg><div className="wealth-x-axis"><span>{purchasePrices[0].date}</span>{purchasePrices.length>2&&<span>{purchasePrices[Math.floor((purchasePrices.length-1)/2)].date}</span>}<span>{purchasePrices[purchasePrices.length-1].date}</span></div></div></div>:<div className="empty-state">Ajoute plusieurs achats pour afficher la courbe.</div>}</section>
    <section className="surface"><div className="surface-heading"><div><h3>Historique des achats</h3><p>Les achats DCA sont distincts du portefeuille total. La valeur de portefeuille provient des valorisations courantes Kraken et Ledger.</p></div><div className="row"><button className="primary-action" onClick={() => setOpen(true)} disabled={!asset}><Plus size={16}/> Ajouter un achat</button><button className="secondary-action" onClick={()=>setShowHistory(v=>!v)}>{showHistory?'Masquer':'Afficher'} l’historique</button><button className="icon-btn" onClick={() => void load()} aria-label="Actualiser"><RefreshCw size={16}/></button></div></div>{showHistory&&(rows.length ? <div className="operation-list">{rows.map(r => <article className="operation-row" key={r.id}><div className="operation-date">{new Intl.DateTimeFormat('fr-FR',{day:'2-digit',month:'short',year:'numeric'}).format(new Date(r.date_mouvement+'T12:00:00'))}</div><div className="operation-main"><b>{r.libelle || 'Achat BTC'}</b><small>{Number(r.quantite_delta).toLocaleString('fr-FR',{minimumFractionDigits:8,maximumFractionDigits:11})} BTC · {r.prix_unitaire ? eur(Number(r.prix_unitaire))+'/BTC' : 'Prix non renseigné'}</small></div><strong className="negative">{eur(Number(r.prix_unitaire || 0)*Number(r.quantite_delta || 0)+Number(r.frais || 0))}</strong><button type="button" className="icon-btn" onClick={() => void removePurchase(r)} disabled={busy || deletingId !== null} aria-label="Supprimer cet achat" title="Supprimer cet achat">{deletingId === r.id ? <RefreshCw size={16} className="spin"/> : <Trash2 size={16}/>}</button></article>)}</div> : <div className="empty-state">Aucun achat DCA enregistré.</div>)}</section>
    {open && <div className="modal-backdrop" onClick={() => setOpen(false)}><form className="modal-card" onClick={e => e.stopPropagation()} onSubmit={save}><h3>Nouvel achat Bitcoin</h3><label>Date d’achat<input type="date" required value={form.date} onChange={e => setForm({...form,date:e.target.value})}/></label><label>Montant investi (€)<input type="number" min="0.01" step="0.01" required value={form.amount} onChange={e => setForm({...form,amount:e.target.value})}/></label><label>Quantité BTC achetée<input type="number" min="0.00000001" step="0.00000001" required value={form.quantity} onChange={e => setForm({...form,quantity:e.target.value})}/></label><label>Frais (€)<input type="number" min="0" step="0.01" value={form.fees} onChange={e => setForm({...form,fees:e.target.value})}/></label><p className="muted">Le débit est enregistré sur Kraken, compte attribué à Pierre.</p><div className="modal-actions"><button type="button" className="secondary-action" onClick={() => setOpen(false)}>Annuler</button><button className="primary-action" disabled={busy}>{busy?'Enregistrement…':'Enregistrer l’achat'}</button></div></form></div>}
  </div>
}
