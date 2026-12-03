import { useMemo, useState } from 'react'
import { supabase } from '../../../supabase'

type Account = { id: string; nom: string; typeCode?: string; owners?: { nom: string; quote_part: number }[] }
type Holding = { label: string; isin: string; weight: number; invested: number; quantity: number; value: number; cost: number; pnlPct: number; pnl: number }
type Props = { foyerId: string; userId: string; accounts: Account[] }

function parseNumber(value: string) {
  const cleaned = value.trim().replace(/\s/g, '').replace(/[€%]/g, '').replace(',', '.')
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : 0
}
function parseCsv(text: string): Holding[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(x => x.trim())
  if (lines.length < 2) throw new Error('Le fichier ne contient aucune ligne de support.')
  const sep = (lines[0].match(/;/g) || []).length >= (lines[0].match(/,/g) || []).length ? ';' : ','
  const split = (line: string) => {
    const out: string[] = []; let cell = ''; let quoted = false
    for (let i = 0; i < line.length; i++) {
      const c = line[i]
      if (c === '"') { if (quoted && line[i + 1] === '"') { cell += '"'; i++ } else quoted = !quoted }
      else if (c === sep && !quoted) { out.push(cell.trim()); cell = '' }
      else cell += c
    }
    out.push(cell.trim()); return out
  }
  const headers = split(lines[0]).map(x => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim())
  const col = (patterns: string[]) => headers.findIndex(h => patterns.some(p => h === p || h.includes(p)))
  const ix = { label: col(['libelle support', 'libelle']), isin: col(['isin']), weight: col(['poids']), invested: col(['encours']), quantity: col(['nb de parts', 'nombre de parts']), value: col(['val. actuelle', 'val actuelle', 'valeur actuelle']), cost: col(['prix de revient']), pnlPct: col(['+/- value (%)', 'value (%)']), pnl: col(['+/- value (€)', 'value (€)']) }
  if ([ix.label, ix.isin, ix.quantity, ix.value].some(i => i < 0)) throw new Error('Format non reconnu : colonnes Libellé Support, ISIN, NB de parts et Val. actuelle requises.')
  return lines.slice(1).map(line => split(line)).filter(c => c[ix.label] && c[ix.value] !== undefined).map(c => ({
    label: c[ix.label], isin: c[ix.isin], weight: ix.weight < 0 ? 0 : parseNumber(c[ix.weight]),
    invested: ix.invested < 0 ? 0 : parseNumber(c[ix.invested]), quantity: parseNumber(c[ix.quantity]),
    value: parseNumber(c[ix.value]), cost: ix.cost < 0 ? 0 : parseNumber(c[ix.cost]),
    pnlPct: ix.pnlPct < 0 ? 0 : parseNumber(c[ix.pnlPct]), pnl: ix.pnl < 0 ? 0 : parseNumber(c[ix.pnl])
  })).filter(x => x.isin || x.label)
}

export default function AssuranceVieImport({ foyerId, userId, accounts }: Props) {
  const [fileName, setFileName] = useState('')
  const [holdings, setHoldings] = useState<Holding[]>([])
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [contract, setContract] = useState<'Pierre' | 'Marion' | ''>('')
  const [accountId, setAccountId] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const total = useMemo(() => holdings.reduce((s, h) => s + h.value, 0), [holdings])
  const eligible = accounts.filter(a => a.typeCode !== 'bien_immobilier' && a.typeCode !== 'pret_immobilier')
  async function onFile(file?: File) {
    if (!file) return
    setError(''); setMessage(''); setFileName(file.name)
    const name = file.name.toLowerCase()
    const detected = name.includes('4095424') ? 'Pierre' : name.includes('4061672') ? 'Marion' : ''
    setContract(detected)
    setAccountId('')
    try {
      const buffer = await file.arrayBuffer()
      let text: string
      try { text = new TextDecoder('windows-1252').decode(buffer) } catch { text = new TextDecoder().decode(buffer) }
      const parsed = parseCsv(text)
      setHoldings(parsed)
      if (!detected) setError('Le numéro de contrat est absent du nom du fichier. Sélectionne le titulaire avant de poursuivre.')
      else setMessage('Contrat détecté automatiquement : ' + detected + '. Vérifie le compte associé.')
    } catch (e) { setHoldings([]); setError(e instanceof Error ? e.message : 'Lecture du fichier impossible.') }
  }
  async function importSnapshot() {
    if (!supabase || !contract || !accountId || !holdings.length || !date) return
    setBusy(true); setError(''); setMessage('')
    try {
      const { data: existingAssets, error: assetError } = await supabase.from('actifs').select('id,code_isin,nom').eq('foyer_id', foyerId).eq('compte_id', accountId).eq('type_actif', 'assurance_vie')
      if (assetError) throw assetError
      const { data: existingVals, error: valError } = await supabase.from('valorisations').select('actif_id').eq('foyer_id', foyerId).eq('date_valorisation', date).eq('est_courante', true)
      if (valError) throw valError
      const used = new Set((existingVals ?? []).map(v => v.actif_id))
      const byIsin = new Map((existingAssets ?? []).filter(a => a.code_isin).map(a => [a.code_isin, a]))
      const prepared: { assetId: string; h: Holding }[] = []
      for (const h of holdings) {
        let asset = h.isin ? byIsin.get(h.isin) : undefined
        if (!asset) {
          const { data, error } = await supabase.from('actifs').insert({ foyer_id: foyerId, compte_id: accountId, nom: h.label, type_actif: 'assurance_vie', code_isin: h.isin || null, unite_quantite: 'part', est_cotable: false, created_by: userId }).select('id,code_isin,nom').single()
          if (error) throw error
          asset = data
          if (h.isin) byIsin.set(h.isin, asset)
        }
        if (used.has(asset.id)) throw new Error('Une valorisation existe déjà pour au moins un support à cette date (' + date + '). Aucun import n’a été effectué. Choisis une autre date ou vérifie l’historique.')
        prepared.push({ assetId: asset.id, h })
      }
      for (const item of prepared) {
        const { data: previous, error: prevError } = await supabase.from('valorisations').select('id,version').eq('foyer_id', foyerId).eq('actif_id', item.assetId).eq('est_courante', true).order('date_valorisation', { ascending: false }).limit(1).maybeSingle()
        if (prevError) throw prevError
        const h = item.h
        const comment = 'Import assurance-vie ' + contract + ' · ISIN ' + h.isin + ' · encours ' + h.invested.toFixed(2) + ' € · prix de revient ' + h.cost.toFixed(4) + ' · +/- ' + h.pnl.toFixed(2) + ' € (' + h.pnlPct.toFixed(2) + '%)'
        const { error } = await supabase.from('valorisations').insert({ foyer_id: foyerId, actif_id: item.assetId, date_valorisation: date, quantite: h.quantity, prix_unitaire: h.quantity > 0 ? h.value / h.quantity : null, valeur_totale: h.value, origine: 'import', version: (previous?.version ?? 0) + 1, valorisation_precedente_id: previous?.id ?? null, commentaire: comment, created_by: userId })
        if (error) throw error
      }
      setMessage('Import terminé : ' + prepared.length + ' supports valorisés pour un total de ' + new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(total) + '.')
      setHoldings([]); setFileName('')
    } catch (e) { setError(e instanceof Error ? e.message : 'Échec de l’import.') }
    finally { setBusy(false) }
  }
  return <section className="surface">
    <div className="surface-heading"><div><h2>Importer une assurance-vie</h2><p>Import d’un relevé de valorisation CSV, sans créer de mouvements bancaires.</p></div></div>
    <div className="module-form-grid">
      <label>Fichier CSV<input type="file" accept=".csv,text/csv" onChange={e => void onFile(e.target.files?.[0])}/></label>
      <label>Date de valorisation<input type="date" value={date} onChange={e => setDate(e.target.value)} required/></label>
      <label>Titulaire détecté<select value={contract} onChange={e => setContract(e.target.value as 'Pierre' | 'Marion' | '')}><option value="">À confirmer</option><option value="Pierre">Pierre (4095424)</option><option value="Marion">Marion (4061672)</option></select></label>
      <label>Compte assurance-vie<select value={accountId} onChange={e => setAccountId(e.target.value)}><option value="">Sélectionner le contrat</option>{eligible.map(a => <option key={a.id} value={a.id}>{a.nom}</option>)}</select></label>
    </div>
    {fileName && <p className="muted">Fichier : {fileName}</p>}
    {error && <div className="error-box">{error}</div>}
    {message && <p className="muted">{message}</p>}
    {holdings.length > 0 && <><div className="surface-heading"><div><h3>Aperçu · {holdings.length} supports</h3><p>Total valorisé : <b>{new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(total)}</b></p></div></div><div className="operation-list">{holdings.map((h, i) => <div className="data-card" key={h.isin || i}><div><b>{h.label}</b><small>{h.isin || 'Sans ISIN'} · {h.quantity.toLocaleString('fr-FR')} parts</small></div><strong>{new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(h.value)}</strong></div>)}</div><button className="primary-action" disabled={busy || !contract || !accountId || !date} onClick={() => void importSnapshot()}>{busy ? 'Import en cours…' : 'Importer ces valorisations'}</button></>}
  </section>
}
