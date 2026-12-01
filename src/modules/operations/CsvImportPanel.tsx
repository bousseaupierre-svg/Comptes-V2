import { useMemo, useState } from 'react'
import { FileUp, CheckCircle2 } from 'lucide-react'
import { supabase } from '../../../supabase'

type Account = { id: string; nom: string }
type Parsed = { date: string; label: string; amount: number; raw: Record<string,string>; lineId?: string; accountId: string; duplicateId?: string; duplicateDate?: string }
const normalize = (s: string) => s.normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,80)
const dateValue = (s: string) => { const v=s.trim(); const m=v.match(/^(\\d{1,2})[\\/.-](\\d{1,2})[\\/.-](\\d{2,4})$/); if(m){let y=Number(m[3]);if(y<100)y+=2000;return y+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0')} if(/^\\d{4}-\\d{2}-\\d{2}$/.test(v))return v;return '' }
const amountValue = (s: string) => { const v=s.replace(/[€\\s]/g,'').replace(/\\.(?=\\d{3}(?:\\D|$))/g,'').replace(',','.').replace(/[^0-9.-]/g,'');return Number(v) }
function parseCsv(text: string) {
 const first=text.split(/\\r?\\n/,1)[0]??''; const sep=(first.match(/;/g)||[]).length>(first.match(/,/g)||[]).length?';':','
 const rows:string[][]=[];let row:string[]=[],cell='',quoted=false
 for(let i=0;i<text.length;i++){const ch=text[i];if(ch==='"'&&quoted&&text[i+1]==='"'){cell+='"';i++}else if(ch==='"')quoted=!quoted;else if(ch===sep&&!quoted){row.push(cell);cell=''}else if((ch==='\\n'||ch==='\\r')&&!quoted){if(ch==='\\r'&&text[i+1]==='\\n')i++;row.push(cell);if(row.some(x=>x.trim()))rows.push(row);row=[];cell=''}else cell+=ch}
 row.push(cell);if(row.some(x=>x.trim()))rows.push(row)
 if(rows.length<2)throw new Error('Le fichier doit contenir une ligne d’en-tête et au moins une opération.')
 const headers=rows[0].map(x=>x.trim().toLocaleLowerCase('fr'))
 const find=(patterns:RegExp[])=>headers.findIndex(h=>patterns.some(p=>p.test(h)))
 const di=find([/^date/,/date.*operation/,/operation.*date/]),li=find([/libelle/,/description/,/intitule/,/label/]),ai=find([/^montant/,/^amount/,/debit/,/credit/])
 if(di<0||li<0||ai<0)throw new Error('Colonnes non reconnues. Le CSV doit contenir Date, Libellé et Montant.')
 return rows.slice(1).map(r=>({date:dateValue(r[di]??''),label:(r[li]??'').trim(),amount:amountValue(r[ai]??''),raw:Object.fromEntries(headers.map((h,j)=>[h,r[j]??'']))})).filter(x=>x.date&&x.label&&Number.isFinite(x.amount)&&x.amount!==0)
}
export default function CsvImportPanel({foyerId,userId,accounts,onClose,onImported}:{foyerId:string;userId:string;accounts:Account[];onClose:()=>void;onImported:()=>void}) {
 const [file,setFile]=useState<File|null>(null),[rows,setRows]=useState<Parsed[]>([]),[importId,setImportId]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[stage,setStage]=useState<'select'|'preview'|'done'>('select')
 const ordered=useMemo(()=>[...rows].sort((a,b)=>b.date.localeCompare(a.date)||a.label.localeCompare(b.label)),[rows])
 async function prepare(){if(!supabase||!file)return;setBusy(true);setError('');try{
   const parsed=parseCsv(await file.text());if(!parsed.length)throw new Error('Aucune opération exploitable dans ce fichier.')
   const dates=parsed.map(x=>x.date).sort()
   const {data:imp,error:ie}=await supabase.from('imports').insert({foyer_id:foyerId,compte_id:null,nom_fichier:file.name,empreinte_fichier:file.name+'|'+file.size+'|'+file.lastModified,format:'csv',statut:'prepare',date_debut:dates[0],date_fin:dates[dates.length-1],nombre_lignes:parsed.length,nombre_ignorees:0,nombre_anomalies:0,created_by:userId}).select('id').single()
   if(ie)throw ie
   const payload=parsed.map((p,i)=>({foyer_id:foyerId,import_id:imp.id,numero_ligne:i+2,donnees_brutes:p.raw,donnees_normalisees:{date_operation:p.date,libelle:p.label,montant:p.amount},date_operation:p.date,libelle_original:p.label,libelle_normalise:normalize(p.label),montant:p.amount,empreinte_ligne:normalize(p.label)+'|'+p.date+'|'+p.amount,statut:'a_verifier'}))
   const {data:lines,error:le}=await supabase.from('imports_lignes').insert(payload).select('id,numero_ligne')
   if(le)throw le
   setRows(parsed.map((p,i)=>({...p,lineId:lines?.find(x=>x.numero_ligne===i+2)?.id,accountId:accounts[0]?.id??''})));setImportId(imp.id);setStage('preview')
 }catch(e){setError(e instanceof Error?e.message:'Erreur de lecture ou de préparation du CSV')}finally{setBusy(false)}}
 async function integrate(){if(!supabase||!importId)return;if(rows.some(x=>!x.accountId)){setError('Sélectionne un compte pour chaque opération.');return}setBusy(true);setError('');try{
   let integrated=0,duplicates=0
   const prepared:Parsed[]=[]
   for(const accountId of [...new Set(rows.map(x=>x.accountId))]){
     const group=rows.filter(x=>x.accountId===accountId)
     const dates=group.map(x=>x.date).sort();const start=new Date(dates[0]+'T12:00:00');start.setDate(start.getDate()-17);const end=new Date(dates[dates.length-1]+'T12:00:00');end.setDate(end.getDate()+17)
     const {data:existing,error:ee}=await supabase.from('transactions').select('id,date_operation,libelle,montant').eq('foyer_id',foyerId).eq('compte_id',accountId).is('archived_at',null).gte('date_operation',start.toISOString().slice(0,10)).lte('date_operation',end.toISOString().slice(0,10))
     if(ee)throw ee
     for(const p of group){const dup=(existing??[]).find(t=>Math.abs(Number(t.montant)-p.amount)<0.011&&normalize(t.libelle)===normalize(p.label)&&Math.abs((new Date(t.date_operation+'T12:00:00').getTime()-new Date(p.date+'T12:00:00').getTime())/86400000)<=17);prepared.push({...p,duplicateId:dup?.id,duplicateDate:dup?.date_operation})}
   }
   const matches=prepared.filter(x=>x.duplicateId&&x.lineId).map(x=>({foyer_id:foyerId,import_ligne_id:x.lineId,transaction_candidate_id:x.duplicateId,ecart_jours:Math.abs((new Date(x.date+'T12:00:00').getTime()-new Date((x.duplicateDate??x.date)+'T12:00:00').getTime())/86400000),ecart_montant:0,score:1,motifs:['libelle_identique','montant_identique','date_dans_17_jours'],statut:'a_verifier'}))
   if(matches.length){const {error:de}=await supabase.from('rapprochements_doublons').insert(matches);if(de)throw de}
   const duplicateIds=prepared.filter(x=>x.duplicateId).map(x=>x.lineId).filter(Boolean) as string[]
   if(duplicateIds.length){const {error:le}=await supabase.from('imports_lignes').update({statut:'doublon',anomalie:'Correspondance possible à moins de 17 jours'}).in('id',duplicateIds);if(le)throw le}
   const selected=prepared.filter(x=>!x.duplicateId&&x.lineId)
   for(const accountId of [...new Set(selected.map(x=>x.accountId))]){const accountRows=selected.filter(x=>x.accountId===accountId);for(let i=0;i<accountRows.length;i+=100){const batch=accountRows.slice(i,i+100);const {error:te}=await supabase.from('transactions').insert(batch.map(x=>({foyer_id:foyerId,compte_id:x.accountId,import_ligne_id:x.lineId,date_operation:x.date,libelle:x.label,montant:x.amount,origine:'import',created_by:userId})));if(te)throw te;const ids=batch.map(x=>x.lineId);const {error:le}=await supabase.from('imports_lignes').update({statut:'integre',compte_id:accountId}).in('id',ids);if(le)throw le;integrated+=batch.length}}
   for(const x of prepared.filter(x=>x.duplicateId&&x.lineId)){const {error:le}=await supabase.from('imports_lignes').update({compte_id:x.accountId}).eq('id',x.lineId);if(le)throw le}
   duplicates=prepared.length-integrated
   const {error:ue}=await supabase.from('imports').update({statut:'integre',nombre_integrees:integrated,nombre_ignorees:duplicates,valide_par:userId,valide_at:new Date().toISOString()}).eq('id',importId);if(ue)throw ue
   setRows(prepared);setStage('done');onImported()
 }catch(e){setError(e instanceof Error?e.message:'Erreur lors de l’intégration')}finally{setBusy(false)}}
 return <div className="surface module-form"><div className="surface-heading"><div><h2>Importer des opérations CSV</h2><p>Charge un fichier une seule fois, puis répartis ses opérations entre plusieurs comptes. Détection des doublons à 17 jours.</p></div><button className="secondary-action" type="button" onClick={onClose}>Fermer</button></div>{error&&<div className="error-box">{error}</div>}
 {stage==='select'&&<><label>Fichier CSV<input type="file" accept=".csv,text/csv" onChange={e=>setFile(e.target.files?.[0]??null)}/></label><div className="modal-actions"><button className="primary-action" type="button" disabled={!file||busy} onClick={()=>void prepare()}><FileUp size={15}/> {busy?'Analyse…':'Charger et analyser le fichier'}</button></div></>}
 {stage==='preview'&&<><div className="metrics-grid"><article className="metric-card"><span className="metric-label">Lignes détectées</span><strong className="metric-value">{rows.length}</strong></article><article className="metric-card"><span className="metric-label">Comptes utilisés</span><strong className="metric-value">{new Set(rows.map(x=>x.accountId).filter(Boolean)).size}</strong></article></div><div className="operation-list">{ordered.map((r,i)=><article className="operation-row" key={r.lineId??i}><div className="operation-date">{r.date}</div><div className="operation-main"><b>{r.label}</b><small>{r.duplicateId?'Doublon possible · transaction du '+r.duplicateDate:'Compte à affecter'}</small><select aria-label={'Compte pour '+r.label} value={r.accountId} onChange={e=>setRows(old=>old.map(x=>x.lineId===r.lineId?{...x,accountId:e.target.value}:x))}><option value="">Choisir un compte</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.nom}</option>)}</select></div><strong>{new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(r.amount)}</strong></article>)}</div><div className="modal-actions"><button className="secondary-action" type="button" onClick={onClose}>Annuler</button><button className="primary-action" type="button" disabled={busy||!rows.length||rows.some(x=>!x.accountId)} onClick={()=>void integrate()}><CheckCircle2 size={15}/> Répartir et intégrer {rows.length} opération(s)</button></div></>}
 {stage==='done'&&<div className="empty-state">Import terminé : {rows.filter(x=>!x.duplicateId).length} opération(s) intégrée(s), {rows.filter(x=>x.duplicateId).length} doublon(s) potentiel(s) ignoré(s).</div>}
 </div>
}
