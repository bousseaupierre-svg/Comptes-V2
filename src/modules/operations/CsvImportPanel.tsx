import { useMemo, useState } from 'react'
import * as XLSX from 'xlsx'
import { FileUp, CheckCircle2 } from 'lucide-react'
import { supabase } from '../../../supabase'

type Account = { id: string; nom: string; numero?: string | null }
type Parsed = { date: string; label: string; amount: number; raw: Record<string,string>; lineId?: string; accountId: string; duplicateId?: string; duplicateDate?: string }
type BalanceSnapshot = { accountId:string; date:string; balance:number }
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

function excelDate(value: unknown): string {
 if (value instanceof Date && !Number.isNaN(value.getTime())) return [value.getFullYear(),String(value.getMonth()+1).padStart(2,'0'),String(value.getDate()).padStart(2,'0')].join('-')
 if (typeof value === 'number' && Number.isFinite(value)) { const d=XLSX.SSF.parse_date_code(value); if(d) return [d.y,String(d.m).padStart(2,'0'),String(d.d).padStart(2,'0')].join('-') }
 return dateValue(String(value??''))
}
function excelAmount(value: unknown): number { if (value === null || value === undefined || String(value).trim() === '') return 0; if (typeof value === 'number' && Number.isFinite(value)) return value; const raw=String(value).trim().replace(/[€\s\u00a0\u202f]/g,'').replace(/\.(?=\d{3}(?:\D|$))/g,'').replace(',','.'); return /^[+-]?\d+(?:\.\d+)?$/.test(raw)?Number(raw):Number.NaN }
function accountNumber(value: unknown): string { const digits=String(value??'').replace(/[^0-9]/g,''); return digits.length>=16 ? digits.slice(-16,-11)+' '+digits.slice(-11) : '' }
// Compare calendar days in UTC to avoid daylight-saving changes creating fractional day gaps.
const dayDistance = (a: string, b: string) => Math.round(Math.abs(Date.parse(a+'T00:00:00Z')-Date.parse(b+'T00:00:00Z'))/86400000)
function parseXlsx(buffer: ArrayBuffer, accounts: Account[]) {
 const wb=XLSX.read(buffer,{type:'array',cellDates:true})
 const summaryName=wb.SheetNames.find(x=>x.trim().toLocaleLowerCase('fr')==='vos comptes')
 if(!summaryName) throw new Error('Onglet « Vos comptes » introuvable. Utilise le classeur bancaire complet de la V1.')
 const summary=XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[summaryName],{header:1,raw:true,defval:null})
 const headerIndex=summary.findIndex(row=>String(row?.[0]??'').trim().toLocaleLowerCase('fr')==='compte' && String(row?.[1]??'').replace(/[^a-z]/gi,'').toLocaleLowerCase('fr').includes('rib'))
 if(headerIndex<0) throw new Error('La liste des comptes est introuvable dans « Vos comptes ».')
 const accountByNumber=new Map<string,Account>()
 for(const a of accounts){const n=accountNumber(a.numero);if(n)accountByNumber.set(n,a)}
 const parsed:Parsed[]=[],balances:BalanceSnapshot[]=[],unmatched:string[]=[],missingSheets:string[]=[],matchedAccounts=new Set<string>()
 const title=String(summary[0]?.[0]??''),dateMatch=title.match(/(\d{2})\/(\d{2})\/(\d{4})/)
 const statementDate=dateMatch?dateMatch[3]+'-'+dateMatch[2]+'-'+dateMatch[1]:''
 for(const row of summary.slice(headerIndex+1)){
  const number=accountNumber(row?.[1]);if(!number)continue
  const account=accountByNumber.get(number);if(!account){unmatched.push(number);continue}
  if(statementDate&&row?.[2]!==null&&row?.[2]!==undefined&&String(row[2]).trim()!=='')balances.push({accountId:account.id,date:statementDate,balance:excelAmount(row[2])})
  const sheetName='Cpt '+number,ws=wb.Sheets[sheetName]
  if(!ws){missingSheets.push(account.nom+' ('+number+')');continue}
  matchedAccounts.add(account.id)
  const data=XLSX.utils.sheet_to_json<unknown[]>(ws,{header:1,raw:true,defval:null})
  const hi=data.findIndex(r=>String(r?.[0]??'').trim().toLocaleLowerCase('fr')==='date')
  if(hi<0)throw new Error('Colonne « Date » introuvable dans « '+sheetName+' ».')
  const headers=(data[hi]??[]).map(x=>String(x??'').trim())
  const find=(pattern:RegExp)=>headers.findIndex(h=>pattern.test(h.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('fr')))
  const di=find(/^date$/),li=find(/^libelle$/),de=find(/^debit$/),cr=find(/^credit$/)
  if(di<0||li<0||(de<0&&cr<0))throw new Error('Colonnes Date, Libellé, Débit/Crédit non reconnues dans « '+sheetName+' ».')
  for(const cells of data.slice(hi+1)){
   const date=excelDate(cells?.[di]),label=String(cells?.[li]??'').trim()
   const amount=Math.round((excelAmount(de<0?0:cells?.[de])+excelAmount(cr<0?0:cells?.[cr]))*100)/100
   if(!date||!label||!Number.isFinite(amount)||amount===0)continue
   const raw:Record<string,string>={};headers.forEach((h,j)=>{raw[h||('colonne_'+j)]=String(cells?.[j]??'')})
   parsed.push({date,label,amount,raw,accountId:account.id})
  }
 }
 if(!parsed.length)throw new Error('Aucune opération trouvée dans les onglets des comptes reconnus. Comptes reconnus : '+matchedAccounts.size+'.')
 return {parsed,balances,unmatched:[...new Set(unmatched)],missingSheets,matchedCount:matchedAccounts.size}
}

export default function CsvImportPanel({foyerId,userId,accounts,onClose,onImported}:{foyerId:string;userId:string;accounts:Account[];onClose:()=>void;onImported:()=>void}) {
 const [file,setFile]=useState<File|null>(null),[rows,setRows]=useState<Parsed[]>([]),[importId,setImportId]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[stage,setStage]=useState<'select'|'preview'|'done'>('select'),[warnings,setWarnings]=useState<string[]>([]),[balanceSnapshots,setBalanceSnapshots]=useState<BalanceSnapshot[]>([])
 const ordered=useMemo(()=>[...rows].sort((a,b)=>b.date.localeCompare(a.date)||a.label.localeCompare(b.label)),[rows])
 async function prepare(){if(!supabase||!file)return;setBusy(true);setError('');setWarnings([]);setBalanceSnapshots([]);try{
   const isXlsx=/\.xlsx?$/i.test(file.name)
   const fileBytes=await file.arrayBuffer()
   const digest=await crypto.subtle.digest('SHA-256',fileBytes)
   const fileFingerprint=Array.from(new Uint8Array(digest)).map(x=>x.toString(16).padStart(2,'0')).join('')
   const {data:previousImport,error:previousImportError}=await supabase.from('imports').select('id,statut').eq('foyer_id',foyerId).eq('empreinte_fichier',fileFingerprint).neq('statut','annule').maybeSingle()
   if(previousImportError)throw previousImportError
   if(previousImport)throw new Error('Ce fichier a déjà été importé (import '+previousImport.id+'). Aucun changement effectué.')
   let parsed:Parsed[]=[]
   if(isXlsx){const result=parseXlsx(fileBytes,accounts);parsed=result.parsed;setBalanceSnapshots(result.balances);const notes:string[]=[];if(result.unmatched.length)notes.push(result.unmatched.length+' compte(s) du classeur non reconnu(s) et ignoré(s) : '+result.unmatched.join(', '));if(result.missingSheets.length)notes.push('Onglet(s) de compte manquant(s) : '+result.missingSheets.join(', '));notes.push(result.matchedCount+' compte(s) reconnu(s) automatiquement.');setWarnings(notes)}
   else {parsed=parseCsv(new TextDecoder().decode(fileBytes)).map(p=>({...p,accountId:accounts[0]?.id??''}))}
   if(!parsed.length)throw new Error('Aucune opération exploitable dans ce fichier.')
   const dates=parsed.map(x=>x.date).sort()
   const {data:imp,error:ie}=await supabase.from('imports').insert({foyer_id:foyerId,compte_id:null,nom_fichier:file.name,empreinte_fichier:fileFingerprint,format:isXlsx?'xlsx':'csv',statut:'prepare',date_debut:dates[0],date_fin:dates[dates.length-1],nombre_lignes:parsed.length,nombre_ignorees:0,nombre_anomalies:0,created_by:userId}).select('id').single()
   if(ie)throw ie
   const payload=parsed.map((p,i)=>({foyer_id:foyerId,import_id:imp.id,numero_ligne:i+1,compte_id:p.accountId||null,donnees_brutes:p.raw,donnees_normalisees:{date_operation:p.date,libelle:p.label,montant:p.amount,compte_id:p.accountId},date_operation:p.date,libelle_original:p.label,libelle_normalise:normalize(p.label),montant:p.amount,empreinte_ligne:normalize(p.label)+'|'+p.date+'|'+p.amount,statut:'a_verifier'}))
   const lines:{id:string;numero_ligne:number}[]=[]
   for(let i=0;i<payload.length;i+=100){const chunk=payload.slice(i,i+100);const {data:batch,error:le}=await supabase.from('imports_lignes').insert(chunk).select('id,numero_ligne');if(le)throw le;if((batch??[]).length!==chunk.length)throw new Error('Enregistrement incomplet des lignes '+(i+1)+' à '+(i+chunk.length)+'.');lines.push(...(batch??[]))}
   if(lines.length!==payload.length)throw new Error('Toutes les lignes préparées n’ont pas reçu leur identifiant. Relance la préparation du fichier.')
   setRows(parsed.map((p,i)=>({...p,lineId:lines.find(x=>x.numero_ligne===i+1)?.id})));setImportId(imp.id);setStage('preview')
 }catch(e){const err=e as {message?:string;details?:string;hint?:string;code?:string};const detail=[err?.message,err?.details,err?.hint,err?.code?`Code ${err.code}`:''].filter(Boolean).join(' — ');setError(detail|| (typeof e==='string'?e:'Erreur de lecture ou de préparation du fichier'))}finally{setBusy(false)}}
 async function integrate(){if(!supabase||!importId)return;if(rows.some(x=>!x.accountId)){setError('Sélectionne un compte pour chaque opération.');return}setBusy(true);setError('');let phase='préparation du rapprochement';try{
   let integrated=0,duplicates=0
   const prepared:Parsed[]=[]
   for(const accountId of [...new Set(rows.map(x=>x.accountId))]){
     const group=rows.filter(x=>x.accountId===accountId)
     const existing:{id:string;date_operation:string;libelle:string;montant:number}[]=[]
     for(let from=0;;from+=1000){const {data:page,error:ee}=await supabase.from('transactions').select('id,date_operation,libelle,montant').eq('foyer_id',foyerId).eq('compte_id',accountId).is('archived_at',null).order('date_operation',{ascending:true}).order('id').range(from,from+999);if(ee)throw ee;existing.push(...(page??[]));if((page??[]).length<1000)break}
     const usedExisting=new Set<string>();for(const p of group){const dup=existing.find(t=>!usedExisting.has(t.id)&&Math.abs(Number(t.montant)-p.amount)<0.011&&normalize(t.libelle)===normalize(p.label)&&t.date_operation===p.date);if(dup)usedExisting.add(dup.id);prepared.push({...p,duplicateId:dup?.id,duplicateDate:dup?.date_operation})}
   }
   phase='enregistrement des doublons potentiels';
   const matches=prepared.filter(x=>x.duplicateId&&x.lineId).map(x=>({foyer_id:foyerId,import_ligne_id:x.lineId,transaction_candidate_id:x.duplicateId,ecart_jours:dayDistance(x.date,x.duplicateDate??x.date),ecart_montant:0,score:1,motifs:['compte_identique','libelle_identique','montant_identique','date_operation_identique'],statut:'doublon_confirme'}))
   if(matches.length){for(let i=0;i<matches.length;i+=100){const {error:de}=await supabase.from('rapprochements_doublons').insert(matches.slice(i,i+100));if(de)throw de}}
   const duplicateIds=prepared.filter(x=>x.duplicateId).map(x=>x.lineId).filter(Boolean) as string[]
   if(duplicateIds.length){for(let i=0;i<duplicateIds.length;i+=50){const {error:le}=await supabase.from('imports_lignes').update({statut:'ignoree',anomalie:'Doublon confirmé automatiquement : compte, date, libellé et montant identiques'}).in('id',duplicateIds.slice(i,i+50));if(le)throw le}}
   phase='intégration des opérations dans les transactions';
   const selected=prepared.filter(x=>!x.duplicateId&&x.lineId)
   for(const accountId of [...new Set(selected.map(x=>x.accountId))]){const accountRows=selected.filter(x=>x.accountId===accountId);for(let i=0;i<accountRows.length;i+=100){const batch=accountRows.slice(i,i+100);const {error:te}=await supabase.from('transactions').insert(batch.map(x=>({foyer_id:foyerId,compte_id:x.accountId,import_ligne_id:x.lineId,date_operation:x.date,libelle:x.label,montant:x.amount,origine:'import',created_by:userId})));if(te)throw te;const ids=batch.map(x=>x.lineId);const {error:le}=await supabase.from('imports_lignes').update({statut:'integree',compte_id:accountId}).in('id',ids);if(le)throw le;integrated+=batch.length}}
   phase='enregistrement des soldes des comptes';
   for(const snapshot of balanceSnapshots){const {data:history,error:he}=await supabase.from('soldes_comptes').select('id,date_solde,version,est_courant').eq('foyer_id',foyerId).eq('compte_id',snapshot.accountId).order('date_solde',{ascending:false}).limit(200);if(he)throw he;const rows=history??[];const sameDate=rows.filter(x=>x.date_solde===snapshot.date);const previous=sameDate.find(x=>x.est_courant);if(sameDate.length&&!previous)continue;const version=previous?(Number(previous.version)||1)+1:1;const current=rows.find(x=>x.est_courant);const becomesCurrent=!current||snapshot.date>=current.date_solde;const {data:created,error:ce}=await supabase.from('soldes_comptes').insert({foyer_id:foyerId,compte_id:snapshot.accountId,date_solde:snapshot.date,solde:snapshot.balance,origine:'import',version,solde_precedent_id:previous?.id??null,est_courant:false,created_by:userId,commentaire:'Import du relevé '+(file?.name??'Excel')}).select('id').single();if(ce)throw ce;if(becomesCurrent){if(current&&current.id!==previous?.id){const {error:de}=await supabase.from('soldes_comptes').update({est_courant:false}).eq('id',current.id);if(de)throw de}}else{const {error:ue}=await supabase.from('soldes_comptes').update({est_courant:false}).eq('id',created.id);if(ue)throw ue}}
   phase='finalisation de l’import';
   for(const x of prepared.filter(x=>x.duplicateId&&x.lineId)){const {error:le}=await supabase.from('imports_lignes').update({compte_id:x.accountId}).eq('id',x.lineId);if(le)throw le}
   duplicates=prepared.length-integrated
   const {error:ue}=await supabase.from('imports').update({statut:'valide',nombre_integrees:integrated,nombre_ignorees:duplicates,valide_par:userId,valide_at:new Date().toISOString()}).eq('id',importId);if(ue)throw ue
   setRows(prepared);setStage('done');onImported()
 }catch(e){const err=e as {message?:string;details?:string;hint?:string;code?:string};const detail=[err?.message,err?.details,err?.hint,err?.code?`Code ${err.code}`:''].filter(Boolean).join(' — ');setError(`Échec pendant ${phase}${detail?` : ${detail}`:' (aucun détail technique renvoyé)'}`)}finally{setBusy(false)}}
 return <div className="surface module-form"><div className="surface-heading"><div><h2>Importer des opérations Excel ou CSV</h2><p>Les classeurs bancaires V1 sont reconnus automatiquement grâce à « Vos comptes » et aux onglets « Cpt [numéro] ». Les CSV restent acceptés. Les doublons sont rapprochés automatiquement sans fenêtre temporelle fixe : compte, date, libellé et montant doivent correspondre. Les lignes d’un même fichier restent toujours distinctes.</p></div><button className="secondary-action" type="button" onClick={onClose}>Fermer</button></div>{error&&<div className="error-box">{error}</div>}
 {stage==='select'&&<><label>Fichier Excel ou CSV<input type="file" onChange={e=>setFile(e.target.files?.[0]??null)}/></label><div className="modal-actions"><button className="primary-action" type="button" disabled={!file||busy} onClick={()=>void prepare()}><FileUp size={15}/> {busy?'Analyse…':'Charger et analyser le fichier'}</button></div></>}
 {stage==='preview'&&<>{warnings.length>0&&<div className="notice-box">{warnings.map((w,i)=><p key={i}>{w}</p>)}</div>}<div className="modal-actions"><button className="secondary-action" type="button" onClick={onClose}>Annuler</button><button className="primary-action" type="button" disabled={busy||!rows.length||rows.some(x=>!x.accountId)} onClick={()=>void integrate()}><CheckCircle2 size={15}/> Répartir et intégrer {rows.length} opération(s)</button></div><div className="metrics-grid"><article className="metric-card"><span className="metric-label">Lignes détectées</span><strong className="metric-value">{rows.length}</strong></article><article className="metric-card"><span className="metric-label">Comptes utilisés</span><strong className="metric-value">{new Set(rows.map(x=>x.accountId).filter(Boolean)).size}</strong></article><article className="metric-card"><span className="metric-label">Soldes du relevé</span><strong className="metric-value">{balanceSnapshots.length}</strong></article></div><div className="operation-list">{ordered.map((r,i)=><article className="operation-row" key={r.lineId??i}><div className="operation-date">{r.date}</div><div className="operation-main"><b>{r.label}</b><small>{r.duplicateId?'Doublon confirmé et ignoré · transaction du '+r.duplicateDate:(accounts.find(a=>a.id===r.accountId)?.nom??'Compte à affecter')}</small><select aria-label={'Compte pour '+r.label} value={r.accountId} onChange={e=>setRows(old=>old.map(x=>x.lineId===r.lineId?{...x,accountId:e.target.value}:x))}><option value="">Choisir un compte</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.nom}</option>)}</select></div><strong>{new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(r.amount)}</strong></article>)}</div></>}
 {stage==='done'&&<div className="empty-state">Import terminé : {rows.filter(x=>!x.duplicateId).length} opération(s) intégrée(s), {rows.filter(x=>x.duplicateId).length} doublon(s) confirmé(s) ignoré(s).</div>}
 </div>
}
