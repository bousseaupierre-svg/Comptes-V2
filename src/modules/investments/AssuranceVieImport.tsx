import { useMemo, useState } from 'react'
import { supabase } from '../../../supabase'

type Account = { id: string; nom: string; typeCode?: string }
type Holding = { label: string; isin: string; weight: number; invested: number; quantity: number; value: number; cost: number; pnlPct: number; pnl: number }
type Asset = { id: string; nom: string; code_isin: string | null; archived_at?: string | null }
type Valuation = { id: string; actif_id: string; version: number }

function parseNumber(value: string) {
  const cleaned = value.trim().replace(/\u00a0/g, '').replace(/\s/g, '').replace(/[€%]/g, '').replace(',', '.')
  const n = Number(cleaned)
  if (!Number.isFinite(n)) throw new Error('Valeur numérique invalide : ' + value)
  return n
}
function parseCsv(text: string): Holding[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(x => x.trim())
  if (lines.length < 2) throw new Error('Le fichier ne contient aucune ligne de support.')
  const candidates = ['\t', ';', ',']
  const sep = candidates.sort((a, b) => (lines[0].split(b).length - 1) - (lines[0].split(a).length - 1))[0]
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
  const normalize = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()
  const headers = split(lines[0]).map(normalize)
  const col = (patterns: string[]) => headers.findIndex(h => patterns.some(p => h === p || h.includes(p)))
  const ix = { label: col(['libelle support']), isin: col(['isin']), weight: col(['poids']), invested: col(['encours (€)', 'encours']), quantity: col(['nb de parts', 'nombre de parts']), value: col(['val. actuelle', 'val actuelle', 'valeur actuelle']), cost: col(['prix de revient']), pnlPct: col(['+/- value (%)', 'value (%)']), pnl: col(['+/- value (€)', 'value (€)']) }
  if ([ix.label, ix.isin, ix.quantity, ix.invested].some(i => i < 0)) throw new Error('Format non reconnu. Colonnes attendues : Libellé Support, ISIN, Poids, Encours (€), NB de parts, Val. actuelle (€), Prix de revient, +/- value (%), +/- value (€).')
  const parsed = lines.slice(1).map((line, index) => {
    const c = split(line)
    const get = (i: number) => i < 0 ? '' : (c[i] ?? '')
    const h: Holding = {
      label: get(ix.label), isin: get(ix.isin).toUpperCase(), weight: ix.weight < 0 ? 0 : parseNumber(get(ix.weight)),
      invested: ix.invested < 0 ? 0 : parseNumber(get(ix.invested)), quantity: parseNumber(get(ix.quantity)),
      value: parseNumber(get(ix.invested)), cost: ix.cost < 0 ? 0 : parseNumber(get(ix.cost)),
      pnlPct: ix.pnlPct < 0 ? 0 : parseNumber(get(ix.pnlPct)), pnl: ix.pnl < 0 ? 0 : parseNumber(get(ix.pnl))
    }
    if (!h.label || !h.isin) throw new Error('Ligne ' + (index + 2) + ' : libellé et ISIN obligatoires.')
    if (h.isin.length !== 12) throw new Error('Ligne ' + (index + 2) + ' : code ISIN invalide (' + h.isin + ').')
    if (h.quantity < 0 || h.value < 0 || h.invested < 0) throw new Error('Ligne ' + (index + 2) + ' : quantité et montants doivent être positifs ou nuls.')
    return h
  })
  const seen = new Set<string>()
  for (const h of parsed) {
    if (seen.has(h.isin)) throw new Error('Le fichier contient plusieurs lignes pour le même ISIN : ' + h.isin)
    seen.add(h.isin)
  }
  if (!parsed.length) throw new Error('Aucun support valide trouvé dans le fichier.')
  return parsed
}

export default function AssuranceVieImport({ foyerId, userId, accounts }: { foyerId: string; userId: string; accounts: Account[] }) {
  const [fileName, setFileName] = useState('')
  const [holdings, setHoldings] = useState<Holding[]>([])
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [accountId, setAccountId] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const total = useMemo(() => holdings.reduce((s, h) => s + h.value, 0), [holdings])
  const avAccounts = accounts.filter(a => a.typeCode === 'assurance_vie' || a.nom.toLowerCase().includes('assurance vie'))

  async function onFile(file?: File) {
    if (!file) return
    setError(''); setMessage(''); setFileName(file.name)
    try {
      const buffer = await file.arrayBuffer()
      let text: string
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(buffer) }
      catch { text = new TextDecoder('windows-1252').decode(buffer) }
      setHoldings(parseCsv(text))
      setMessage('Fichier lu. Vérifie le compte et la date avant de lancer l’import.')
    } catch (e) { setHoldings([]); setError(e instanceof Error ? e.message : 'Lecture du fichier impossible.') }
  }

  async function importSnapshot() {
    if (!supabase || !accountId || !holdings.length || !date) return
    setBusy(true); setError(''); setMessage('')
    let inserted = 0
    try {
      const { data: existingAssets, error: assetError } = await supabase.from('actifs')
        .select('id,nom,code_isin,archived_at')
        .eq('foyer_id', foyerId).eq('compte_id', accountId).eq('type_actif', 'fonds')
      if (assetError) throw assetError
      const assets = (existingAssets ?? []) as Asset[]
      const existingIds = assets.map(a => a.id)
      let sameDateRows: Valuation[] = []
      if (existingIds.length) {
        const { data, error } = await supabase.from('valorisations').select('id,actif_id,version')
          .eq('foyer_id', foyerId).eq('date_valorisation', date).eq('est_courante', true).in('actif_id', existingIds)
        if (error) throw error
        sameDateRows = (data ?? []) as Valuation[]
      }
      const currentByAsset = new Map<string, Valuation>()
      for (const row of sameDateRows) {
        if (currentByAsset.has(row.actif_id)) throw new Error('Plusieurs versions courantes existent pour un même support à cette date. Import interrompu pour éviter toute perte de données.')
        currentByAsset.set(row.actif_id, row)
      }
      const existingCount = currentByAsset.size
      const dateLabel = new Date(date + 'T12:00:00').toLocaleDateString('fr-FR')
      const confirmation = existingCount
        ? 'Il existe déjà ' + existingCount + ' valorisation(s) pour ce contrat au ' + dateLabel + '. Confirmer le remplacement complet de cette photographie ? Les autres dates et tout l’historique seront conservés.'
        : 'Confirmer l’import de ' + holdings.length + ' supports pour le ' + dateLabel + ' ?'
      if (!confirm(confirmation)) return

      const byIsin = new Map(assets.filter(a => a.code_isin).map(a => [a.code_isin!.toUpperCase(), a]))
      for (const h of holdings) {
        if (!byIsin.has(h.isin)) {
          const { data, error } = await supabase.from('actifs').insert({
            foyer_id: foyerId, compte_id: accountId, nom: h.label, type_actif: 'fonds',
            code_isin: h.isin, unite_quantite: 'part', est_cotable: false, created_by: userId
          }).select('id,nom,code_isin,archived_at').single()
          if (error) throw error
          const created = data as Asset
          assets.push(created); byIsin.set(h.isin, created)
        }
      }
      const holdingByIsin = new Map(holdings.map(h => [h.isin, h]))
      const snapshot = assets.map(asset => ({ asset, holding: asset.code_isin ? holdingByIsin.get(asset.code_isin.toUpperCase()) : undefined }))
      for (const { asset, holding } of snapshot) {
        const previous = currentByAsset.get(asset.id)
        const h = holding
        const quantity = h?.quantity ?? 0
        const value = h?.value ?? 0
        const unitPrice = quantity > 0 ? value / quantity : null
        const comment = h
          ? 'Import assurance-vie · ' + h.label + ' · ISIN ' + h.isin + ' · poids ' + h.weight.toFixed(2) + '% · encours ' + h.invested.toFixed(2) + ' € · prix de revient ' + h.cost.toFixed(4) + ' € · +/- value ' + h.pnl.toFixed(2) + ' € (' + h.pnlPct.toFixed(2) + '%)'
          : 'Import assurance-vie · support absent du relevé : position clôturée à cette date.'
        const { error } = await supabase.from('valorisations').insert({
          foyer_id: foyerId, actif_id: asset.id, date_valorisation: date, quantite: quantity, prix_unitaire: unitPrice,
          valeur_totale: value, origine: 'import', version: previous ? previous.version + 1 : 1,
          valorisation_precedente_id: previous?.id ?? null, commentaire: comment, created_by: userId
        })
        if (error) throw error
        inserted++
        if (asset.archived_at && h) {
          const { error: restoreError } = await supabase.from('actifs').update({ archived_at: null, est_actif: true }).eq('id', asset.id)
          if (restoreError) throw restoreError
        }
      }
      setMessage('Import terminé : ' + holdings.length + ' supports présents, ' + Math.max(0, snapshot.length - holdings.length) + ' support(s) absent(s) masqué(s) pour ce mois, total du portefeuille ' + new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(total) + '.')
      setHoldings([]); setFileName('')
    } catch (e) {
      setError((e instanceof Error ? e.message : 'Échec de l’import.') + (inserted ? ' Attention : ' + inserted + ' ligne(s) ont déjà été enregistrées avant cette erreur. Relance l’import à la même date pour corriger la photographie.' : ''))
    } finally { setBusy(false) }
  }

  return <section className="surface">
    <div className="surface-heading"><div><h2>Importer une assurance-vie</h2><p>Import CSV d’un relevé de supports, sans créer de mouvements bancaires. Une photographie complète est enregistrée à la date choisie.</p></div></div>
    <div className="module-form-grid">
      <label>Fichier CSV<input type="file" accept=".csv,text/csv,.txt,text/plain" onChange={e => void onFile(e.target.files?.[0])}/></label>
      <label>Date de valorisation<input type="date" value={date} onChange={e => setDate(e.target.value)} required/></label>
      <label>Compte assurance-vie<select value={accountId} onChange={e => setAccountId(e.target.value)}><option value="">Sélectionner le contrat</option>{avAccounts.map(a => <option key={a.id} value={a.id}>{a.nom}</option>)}</select></label>
    </div>
    {fileName && <p className="muted">Fichier : {fileName}</p>}
    {error && <div className="error-box">{error}</div>}
    {message && <p className="muted">{message}</p>}
    {holdings.length > 0 && <>
      <div className="surface-heading"><div><h3>Aperçu · {holdings.length} supports</h3><p>Total encours (€) : <b>{new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(total)}</b></p></div></div>
      <div className="operation-list">{holdings.map((h) => <div className="data-card" key={h.isin}><div><b>{h.label}</b><small>{h.isin} · {h.quantity.toLocaleString('fr-FR')} parts · {h.weight.toLocaleString('fr-FR')}% · encours</small></div><strong>{new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(h.value)}</strong></div>)}</div>
      <button className="primary-action" disabled={busy || !accountId || !date} onClick={() => void importSnapshot()}>{busy ? 'Import en cours…' : 'Importer / remplacer cette date'}</button>
    </>}
  </section>
}
