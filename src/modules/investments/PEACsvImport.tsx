import { useMemo, useState } from 'react'
import { supabase } from '../../../supabase'

type Account = { id: string; nom: string }
type Holding = {
  label: string; isin: string; assetType: string; subtype: string; nationality: string; sector: string
  quantity: number; price: number; cost: number; value: number; pnl: number; pnlPct: number
}
type Asset = { id: string; nom: string; code_isin: string | null; archived_at: string | null }
type Valuation = { id: string; actif_id: string; version: number }

const money = (n: number) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(n)
const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
function numberValue(value: string) {
  const cleaned = value.trim().replace(/[\s\u00a0\u202f€%]/g, '').replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.')
  const n = Number(cleaned)
  if (!Number.isFinite(n)) throw new Error('Valeur numérique invalide : ' + value)
  return n
}
function parseHoldings(text: string): Holding[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(x => x.trim())
  if (lines.length < 2) throw new Error('Le fichier ne contient aucune position.')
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
  const headers = split(lines[0]).map(normalize)
  const col = (name: string) => headers.findIndex(h => h === normalize(name))
  const ix = {
    label: col('Valeur'), isin: col('Code Isin'), assetType: col("Type d'actif"), subtype: col("Sous-type d'actif"),
    nationality: col('Nationalité'), sector: col('Secteur économique'), quantity: col('Quantité'),
    price: col('Cours'), cost: col('Prix de revient en EUR'), value: col('Valorisation en EUR'),
    pnl: col('+/- Value latente en EUR'), pnlPct: col('+/- Value latente en %')
  }
  if ([ix.label, ix.isin, ix.quantity, ix.price, ix.cost, ix.value].some(i => i < 0))
    throw new Error('Format PEA non reconnu. Colonnes attendues : Valeur, Code Isin, Quantité, Cours, Prix de revient en EUR et Valorisation en EUR.')
  const parsed = lines.slice(1).map((line, index) => {
    const cells = split(line), get = (i: number) => i < 0 ? '' : (cells[i] ?? '')
    const h: Holding = {
      label: get(ix.label), isin: get(ix.isin).toUpperCase(), assetType: get(ix.assetType), subtype: get(ix.subtype),
      nationality: get(ix.nationality), sector: get(ix.sector), quantity: numberValue(get(ix.quantity)),
      price: numberValue(get(ix.price)), cost: numberValue(get(ix.cost)), value: numberValue(get(ix.value)),
      pnl: ix.pnl < 0 || !get(ix.pnl) ? 0 : numberValue(get(ix.pnl)),
      pnlPct: ix.pnlPct < 0 || !get(ix.pnlPct) ? 0 : numberValue(get(ix.pnlPct))
    }
    if (!h.label || !/^[A-Z]{2}[A-Z0-9]{10}$/.test(h.isin)) throw new Error('Ligne ' + (index + 2) + ' : libellé ou code ISIN invalide.')
    if (h.quantity < 0 || h.price < 0 || h.cost < 0 || h.value < 0) throw new Error('Ligne ' + (index + 2) + ' : quantité et montants doivent être positifs ou nuls.')
    return h
  })
  const seen = new Set<string>()
  for (const h of parsed) { if (seen.has(h.isin)) throw new Error('Le fichier contient plusieurs lignes pour le même ISIN : ' + h.isin); seen.add(h.isin) }
  if (!parsed.length) throw new Error('Aucune position valide trouvée.')
  return parsed
}

export default function PEACsvImport({ foyerId, userId, account, onImported }: {
  foyerId: string; userId: string; account: Account; onImported: () => void
}) {
  const [fileName, setFileName] = useState('')
  const [holdings, setHoldings] = useState<Holding[]>([])
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const total = useMemo(() => holdings.reduce((s, h) => s + h.value, 0), [holdings])

  async function onFile(file?: File) {
    if (!file) return
    setError(''); setMessage(''); setFileName(file.name)
    try {
      const buffer = await file.arrayBuffer()
      let text: string
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(buffer) }
      catch { text = new TextDecoder('windows-1252').decode(buffer) }
      setHoldings(parseHoldings(text))
      setMessage('Fichier lu. Vérifie les positions et la date avant de lancer l’import.')
    } catch (e) { setHoldings([]); setError(e instanceof Error ? e.message : 'Lecture du fichier impossible.') }
  }

  async function importSnapshot() {
    if (!supabase || !holdings.length || !date) return
    setBusy(true); setError(''); setMessage('')
    try {
      const { data: existingData, error: assetError } = await supabase.from('actifs')
        .select('id,nom,code_isin,archived_at')
        .eq('foyer_id', foyerId).eq('compte_id', account.id)
      if (assetError) throw assetError
      const assets = (existingData ?? []) as Asset[]
      const byIsin = new Map(assets.filter(a => a.code_isin).map(a => [a.code_isin!.toUpperCase(), a]))
      const dateLabel = new Date(date + 'T12:00:00').toLocaleDateString('fr-FR')
      const assetIds = assets.map(a => a.id)
      let sameDateRows: Valuation[] = []
      if (assetIds.length) {
        const { data, error } = await supabase.from('valorisations').select('id,actif_id,version')
          .eq('foyer_id', foyerId).eq('date_valorisation', date).eq('est_courante', true).in('actif_id', assetIds)
        if (error) throw error
        sameDateRows = (data ?? []) as Valuation[]
      }
      const currentByAsset = new Map<string, Valuation>()
      for (const row of sameDateRows) {
        if (currentByAsset.has(row.actif_id)) throw new Error('Plusieurs valorisations courantes existent pour un même titre à cette date. Import interrompu.')
        currentByAsset.set(row.actif_id, row)
      }
      const confirmation = currentByAsset.size
        ? 'Il existe déjà ' + currentByAsset.size + ' valorisation(s) pour ce PEA au ' + dateLabel + '. Confirmer le remplacement de cette photographie ? Les autres dates et l’historique seront conservés.'
        : 'Confirmer l’import de ' + holdings.length + ' titres pour le ' + dateLabel + ' ?'
      if (!confirm(confirmation)) return

      for (const h of holdings) {
        if (!byIsin.has(h.isin)) {
          const { data, error } = await supabase.from('actifs').insert({
            foyer_id: foyerId, compte_id: account.id, nom: h.label, type_actif: 'action',
            code_isin: h.isin, unite_quantite: 'unite', est_cotable: true, secteur: h.sector || null,
            zone_geographique: h.nationality || null, created_by: userId
          }).select('id,nom,code_isin,archived_at').single()
          if (error) throw error
          const created = data as Asset
          assets.push(created); byIsin.set(h.isin, created)
        } else {
          const existing = byIsin.get(h.isin)!
          const { error } = await supabase.from('actifs').update({
            nom: h.label, secteur: h.sector || null, zone_geographique: h.nationality || null,
            archived_at: null, est_actif: true
          }).eq('id', existing.id)
          if (error) throw error
          existing.nom = h.label; existing.archived_at = null
        }
      }
      const holdingByIsin = new Map(holdings.map(h => [h.isin, h]))
      const snapshot = assets.filter(a => a.code_isin).map(asset => ({
        asset, holding: asset.code_isin ? holdingByIsin.get(asset.code_isin.toUpperCase()) : undefined
      }))
      for (const { asset, holding } of snapshot) {
        const previous = currentByAsset.get(asset.id)
        const h = holding
        const quantity = h?.quantity ?? 0
        const value = h?.value ?? 0
        const unitPrice = h?.price ?? (quantity > 0 ? value / quantity : null)
        const comment = h
          ? 'Import PEA · ' + h.label + ' · ISIN ' + h.isin + ' · type ' + h.assetType + ' / ' + h.subtype +
            ' · nationalité ' + h.nationality + ' · secteur ' + h.sector + ' · PRU ' + h.cost.toFixed(6) +
            ' € · +/- value latente ' + h.pnl.toFixed(2) + ' € (' + h.pnlPct.toFixed(4) + '%)'
          : 'Import PEA · titre absent du relevé : position clôturée à cette date.'
        // Retire d'abord l'ancienne version courante de cette date pour éviter
        // deux valorisations courantes lors d'un remplacement ou d'une reprise après import partiel.
        if (previous) {
          const { error: archiveError } = await supabase.from('valorisations')
            .update({ est_courante: false }).eq('id', previous.id).eq('foyer_id', foyerId)
          if (archiveError) throw archiveError
        }
        const { error } = await supabase.from('valorisations').insert({
          foyer_id: foyerId, actif_id: asset.id, date_valorisation: date, quantite: quantity, prix_unitaire: unitPrice,
          valeur_totale: value, origine: 'import', version: previous ? previous.version + 1 : 1,
          est_courante: true, valorisation_precedente_id: previous?.id ?? null,
          commentaire: comment, created_by: userId
        })
        if (error) throw error
      }
      setMessage('Import terminé : ' + holdings.length + ' titre(s) présents, ' +
        Math.max(0, snapshot.length - holdings.length) + ' titre(s) absent(s) valorisé(s) à zéro pour cette date. Total du PEA : ' + money(total) + '.')
      setHoldings([]); setFileName(''); onImported()
    } catch (e) {
      setError((e instanceof Error ? e.message : 'Échec de l’import.') +
        ' Si certaines lignes ont déjà été enregistrées, relance l’import à la même date après vérification : les versions précédentes restent historisées.')
    } finally { setBusy(false) }
  }

  return <section className="surface">
    <div className="surface-heading"><div><h2>Importer le portefeuille PEA</h2><p>Import CSV de l’export PEA (ISIN, quantité, cours, prix de revient et valorisation). Aucune opération bancaire n’est créée ; chaque import constitue une photographie datée.</p></div></div>
    <div className="module-form-grid">
      <label>Fichier CSV<input type="file" accept=".csv,text/csv,.txt,text/plain" onChange={e => void onFile(e.target.files?.[0])}/></label>
      <label>Date de valorisation<input type="date" value={date} onChange={e => setDate(e.target.value)} required/></label>
    </div>
    {fileName && <p className="muted">Fichier : {fileName}</p>}
    {error && <div className="error-box">{error}</div>}
    {message && <p className="muted">{message}</p>}
    {holdings.length > 0 && <>
      <div className="surface-heading"><div><h3>Aperçu · {holdings.length} titres</h3><p>Total valorisé : <b>{money(total)}</b></p></div></div>
      <div className="operation-list">{holdings.map(h => <div className="data-card" key={h.isin}>
        <div><b>{h.label}</b><small>{h.isin} · {h.quantity.toLocaleString('fr-FR')} titres · cours {money(h.price)} · PRU {money(h.cost)}</small></div>
        <strong>{money(h.value)}</strong>
      </div>)}</div>
      <button className="primary-action" disabled={busy || !date} onClick={() => void importSnapshot()}>{busy ? 'Import en cours…' : 'Importer / remplacer cette date'}</button>
    </>}
  </section>
}