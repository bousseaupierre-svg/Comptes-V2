import { useMemo, useState } from 'react'
import * as XLSX from 'xlsx'
import { FileUp, CheckCircle2 } from 'lucide-react'
import { supabase } from '../../../supabase'

type Account = { id: string; nom: string; numero?: string | null }
type Parsed = { date: string; valueDate?: string; label: string; amount: number; raw: Record<string,string>; lineId?: string; accountId: string; duplicateId?: string; duplicateDate?: string }
type BalanceSnapshot = { accountId:string; date:string; balance:number }
const normalize = (s: string) => s.normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,80)
const dateValue = (s: string) => { const v=s.trim(); const m=v.match(/^(\\d{1,2})[\\/.-](\\d{1,2})[\\/.-](\\d{2,4})$/); if(m){let y=Number(m[3]);if(y<100)y+=2000;return y+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0')} if(/^\\d{4}-\\d{2}-\\d{2}$/.test(v))return v;return '' }
const amountValue = (s: string) => { const v=s.replace(/[€\\s]/g,'').replace(/\\.(?=\\d{3}(?:\\D|$))/g,'').replace(',','.').replace(/[^0-9.-]/g,'');return Number(v) }
function parseCsv(text: string, accounts: Account[]) {
 const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/).filter(x=>x.trim())
 if(lines.length<2)throw new Error('Le fichier doit contenir une ligne d’en-tête et au moins une opération.')
 const candidates=['\t',';',',']; const sep=candidates.sort((a,b)=>(lines[0].split(b).length-1)-(lines[0].split(a).length-1))[0]
 const split=(line:string)=>{const out:string[]=[];let cell='',quoted=false;for(let i=0;i<line.length;i++){const ch=line[i];if(ch==='"'&&quoted&&line[i+1]==='"'){cell+='"';i++}else if(ch==='"')quoted=!quoted;else if(ch===sep&&!quoted){out.push(cell.trim());cell=''}else cell+=ch}out.push(cell.trim());return out}
 const norm=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'')
 const headers=split(lines[0]).map(norm), col=(name:string)=>headers.findIndex(h=>h===norm(name))
 const bourso=col('Date Opération')>=0&&col('Date Valeur')>=0&&col('Libellé')>=0&&headers.filter(h=>h==='solde').length>=2
 const parsed:Parsed[]=[],balances:BalanceSnapshot[]=[]
 const digits=(s:string)=>s.replace(/\D/g,'')
 const accountByNumber=new Map(accounts.map(a=>[digits(a.numero??''),a]).filter(([n])=>Boolean(n)) as [string,Account][])
 const dateCol=bourso?col('Date Opération'):headers.findIndex(h=>h.startsWith('date'))
 const valueDateCol=bourso?col('Date Valeur'):-1
 const labelCol=bourso?col('Libellé'):headers.findIndex(h=>['libelle','description','intitule','label'].some(x=>h.includes(x)))
 const amountCol=bourso?headers.indexOf('solde'):headers.findIndex(h=>['montant','amount','debit','credit'].some(x=>h===x||h.includes(x)))
 const balanceCol=bourso?headers.indexOf('solde',amountCol+1):-1
 const accountNumberCol=bourso?col('Numéro Compte'):-1
 const accountLabelCol=bourso?col('Libellé Compte'):-1
 if(dateCol<0||labelCol<0||amountCol<0)throw new Error(bourso?'Colonnes Boursorama non reconnues : Date Opération, Libellé et premier Solde sont requis.':'Colonnes non reconnues. Le CSV doit contenir Date, Libellé et Montant.')
 for(let i=1;i<lines.length;i++){
  const cells=split(lines[i]),date=dateValue(cells[dateCol]??''),valueDate=bourso?dateValue(cells[valueDateCol]??''):undefined
  const label=(cells[labelCol]??'').trim(),amount=amountValue(cells[amountCol]??'')
  if(!date||!label||!Number.isFinite(amount)||amount===0)continue
  let account=accounts[0]
  if(bourso){
   const number=digits(cells[accountNumberCol]??'')
   const matched=accountByNumber.get(number)??accounts.find(a=>a.nom.toLowerCase()===(cells[accountLabelCol]??'').trim().toLowerCase())
   if(matched)account=matched
   const balance=amountValue(cells[balanceCol]??'')
   // Boursorama exports are ordered newest first: keep the first (latest) end-of-operation balance for each account/day.
   if(matched&&Number.isFinite(balance)&&String(cells[balanceCol]??'').trim()!==''&&!balances.some(x=>x.accountId===matched.id&&x.date===date))balances.push({accountId:matched.id,date,balance})
  }
  const raw:Record<string,string>={}
  headers.forEach((h,j)=>{const key=h||'colonne_'+j;raw[headers.slice(0,j).filter(x=>x===h).length?key+'_'+j:key]=cells[j]??''})
  parsed.push({date,label,amount,raw,accountId:account?.id??'',...(valueDate?{valueDate}:{})})
 }
 if(!parsed.length)throw new Error('Aucune opération exploitable dans ce fichier.')
 return {parsed,balances}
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
   if(previousImport&&previousImport.statut!=='prepare')throw new Error('Ce fichier a déjà été intégré (import '+previousImport.id+'). Aucun changement effectué.')
   let parsed:Parsed[]=[]
   if(isXlsx){const result=parseXlsx(fileBytes,accounts);parsed=result.parsed;setBalanceSnapshots(result.balances);const notes:string[]=[];if(result.unmatched.length)notes.push(result.unmatched.length+' compte(s) du classeur non reconnu(s) et ignoré(s) : '+result.unmatched.join(', '));if(result.missingSheets.length)notes.push('Onglet(s) de compte manquant(s) : '+result.missingSheets.join(', '));notes.push(result.matchedCount+' compte(s) reconnu(s) automatiquement.');setWarnings(notes)}
   else {const result=parseCsv(new TextDecoder().decode(fileBytes),accounts);parsed=result.parsed;setBalanceSnapshots(result.balances)}
   if(!parsed.length)throw new Error('Aucune opération exploitable dans ce fichier.')
   if(previousImport){
     const savedLines:{id:string;numero_ligne:number;statut:string;compte_id:string|null}[]=[]
     for(let from=0;;from+=1000){
       const {data:page,error:savedError}=await supabase.from('imports_lignes').select('id,numero_ligne,statut,compte_id').eq('foyer_id',foyerId).eq('import_id',previousImport.id).order('numero_ligne',{ascending:true}).range(from,from+999)
       if(savedError)throw savedError
       savedLines.push(...(page??[]))
       if((page??[]).length<1000)break
     }
     if((savedLines??[]).length!==parsed.length)throw new Error('Un import préparé existe déjà, mais ses lignes sources sont incomplètes ('+(savedLines??[]).length+'/'+parsed.length+'). Aucune opération n’a été intégrée.')
     if((savedLines??[]).some(x=>x.statut!=='a_verifier'))throw new Error('Cet import préparé contient des lignes déjà traitées. Recharge la page et vérifie son état avant de continuer.')
     setRows(parsed.map((p,i)=>({...p,accountId:savedLines![i].compte_id||p.accountId,lineId:savedLines![i].id})))
     setImportId(previousImport.id);setStage('preview');return
   }
   const dates=parsed.map(x=>x.date).sort()
   const {data:imp,error:ie}=await supabase.from('imports').insert({foyer_id:foyerId,compte_id:null,nom_fichier:file.name,empreinte_fichier:fileFingerprint,format:isXlsx?'xlsx':'csv',statut:'prepare',date_debut:dates[0],date_fin:dates[dates.length-1],nombre_lignes:parsed.length,nombre_ignorees:0,nombre_anomalies:0,created_by:userId}).select('id').single()
   if(ie)throw ie
   const payload=parsed.map((p,i)=>({foyer_id:foyerId,import_id:imp.id,numero_ligne:i+1,compte_id:p.accountId||null,donnees_brutes:p.raw,donnees_normalisees:{date_operation:p.date,date_valeur:p.valueDate??p.date,libelle:p.label,montant:p.amount,compte_id:p.accountId},date_operation:p.date,date_valeur:p.valueDate??p.date,libelle_original:p.label,libelle_normalise:normalize(p.label),montant:p.amount,empreinte_ligne:normalize(p.label)+'|'+p.date+'|'+p.amount,statut:'a_verifier'}))
   const lines:{id:string;numero_ligne:number}[]=[]
   for(let i=0;i<payload.length;i+=100){const chunk=payload.slice(i,i+100);const {data:batch,error:le}=await supabase.from('imports_lignes').insert(chunk).select('id,numero_ligne');if(le)throw le;if((batch??[]).length!==chunk.length)throw new Error('Enregistrement incomplet des lignes '+(i+1)+' à '+(i+chunk.length)+'.');lines.push(...(batch??[]))}
   if(lines.length!==payload.length)throw new Error('Toutes les lignes préparées n’ont pas reçu leur identifiant. Relance la préparation du fichier.')
   setRows(parsed.map((p,i)=>({...p,lineId:lines.find(x=>x.numero_ligne===i+1)?.id})));setImportId(imp.id);setStage('preview')
 }catch(e){const err=e as {message?:string;details?:string;hint?:string;code?:string};const detail=[err?.message,err?.details,err?.hint,err?.code?`Code ${err.code}`:''].filter(Boolean).join(' — ');setError(detail|| (typeof e==='string'?e:'Erreur de lecture ou de préparation du fichier'))}finally{setBusy(false)}}
 async function integrate(){
   if(!supabase||!importId)return
   if(rows.some(x=>!x.accountId)){setError('Sélectionne un compte pour chaque opération.');return}
   if(rows.some(x=>!x.lineId)){setError('Certaines lignes sources sont incomplètes. Recharge l’import avant de continuer.');return}
   setBusy(true);setError('')
   let prepared:Parsed[]=[]
   let phase='préparation des rapprochements'
   try{
     for(const accountId of [...new Set(rows.map(x=>x.accountId))]){
       const group=rows.filter(x=>x.accountId===accountId)
       const existing:{id:string;date_operation:string;libelle:string;montant:number}[]=[]
       for(let from=0;;from+=1000){
         const {data:page,error:ee}=await supabase.from('transactions').select('id,date_operation,libelle,montant').eq('foyer_id',foyerId).eq('compte_id',accountId).is('archived_at',null).order('date_operation',{ascending:true}).order('id').range(from,from+999)
         if(ee)throw ee
         existing.push(...(page??[]))
         if((page??[]).length<1000)break
       }
       const usedExisting=new Set<string>()
       for(const p of group){
         const dup=existing.find(t=>!usedExisting.has(t.id)&&Math.abs(Number(t.montant)-p.amount)<0.011&&normalize(t.libelle)===normalize(p.label)&&t.date_operation===p.date)
         if(dup)usedExisting.add(dup.id)
         prepared.push({...p,duplicateId:dup?.id,duplicateDate:dup?.date_operation})
       }
     }
     const matches=prepared.filter(x=>x.duplicateId&&x.lineId).map(x=>({
       import_ligne_id:x.lineId,
       transaction_candidate_id:x.duplicateId,
       ecart_jours:dayDistance(x.date,x.duplicateDate??x.date),
       ecart_montant:0,
       score:1,
       motifs:['compte_identique','libelle_identique','montant_identique','date_operation_identique']
     }))
     phase='intégration atomique dans la base'
     const {data:result,error:rpcError}=await supabase.rpc('integrer_import_atomique',{
       p_import_id:importId,
       p_matches:matches,
       p_assignments:rows.map(x=>({import_ligne_id:x.lineId,compte_id:x.accountId})),
       p_balances:balanceSnapshots.map(x=>({compte_id:x.accountId,date_solde:x.date,solde:x.balance}))
     })
     if(rpcError)throw rpcError
     const integrated=Number(result?.nombre_integrees??(prepared.length-matches.length))
     const duplicates=Number(result?.nombre_ignorees??matches.length)
     setRows(prepared);setStage('done')
     setError('')
     onImported()
     if(result?.deja_integre)setWarnings(['Cet import avait déjà été intégré : aucune seconde écriture n’a été effectuée.'])
     else setWarnings(['Import sécurisé : '+integrated+' opération(s) intégrée(s), '+duplicates+' doublon(s) ignoré(s).'])
   }catch(e){
     const err=e as {message?:string;details?:string;hint?:string;code?:string}
     const detail=[err?.message,err?.details,err?.hint,err?.code?`Code ${err.code}`:''].filter(Boolean).join(' — ')
     // Si la réponse réseau a été perdue après le commit, le statut final permet de reconnaître le succès.
     const {data:state}=await supabase.from('imports').select('statut,nombre_integrees,nombre_ignorees').eq('id',importId).maybeSingle()
     if(state?.statut==='valide'){
       setRows(prepared.length?prepared:rows);setStage('done')
       setWarnings(['Import terminé côté serveur malgré la perte de réponse : '+state.nombre_integrees+' opération(s) intégrée(s), '+state.nombre_ignorees+' doublon(s) ignoré(s).'])
       setError('');onImported()
     }else{
       setError(`Échec pendant ${phase}${detail?` : ${detail}`:''}. L’intégration est atomique : aucune intégration partielle n’est conservée. Tu peux relancer l’action ; le serveur vérifiera l’état et ne créera pas de doublons.`)
     }
   }finally{setBusy(false)}
 }
 return <div className="surface module-form"><div className="surface-heading"><div><h2>Importer des opérations Excel ou CSV</h2><p>Les classeurs bancaires V1 sont reconnus automatiquement grâce à « Vos comptes » et aux onglets « Cpt [numéro] ». Les CSV restent acceptés. Les doublons sont rapprochés automatiquement sans fenêtre temporelle fixe : compte, date, libellé et montant doivent correspondre. Les lignes d’un même fichier restent toujours distinctes.</p></div><button className="secondary-action" type="button" onClick={onClose}>Fermer</button></div>{error&&<div className="error-box">{error}</div>}
 {stage==='select'&&<><label>Fichier Excel ou CSV<input type="file" onChange={e=>setFile(e.target.files?.[0]??null)}/></label><div className="modal-actions"><button className="primary-action" type="button" disabled={!file||busy} onClick={()=>void prepare()}><FileUp size={15}/> {busy?'Analyse…':'Charger et analyser le fichier'}</button></div></>}
 {stage==='preview'&&<>{warnings.length>0&&<div className="notice-box">{warnings.map((w,i)=><p key={i}>{w}</p>)}</div>}<div className="modal-actions"><button className="secondary-action" type="button" onClick={onClose}>Annuler</button><button className="primary-action" type="button" disabled={busy||!rows.length||rows.some(x=>!x.accountId)} onClick={()=>void integrate()}><CheckCircle2 size={15}/> Répartir et intégrer {rows.length} opération(s)</button></div><div className="metrics-grid"><article className="metric-card"><span className="metric-label">Lignes détectées</span><strong className="metric-value">{rows.length}</strong></article><article className="metric-card"><span className="metric-label">Comptes utilisés</span><strong className="metric-value">{new Set(rows.map(x=>x.accountId).filter(Boolean)).size}</strong></article><article className="metric-card"><span className="metric-label">Soldes du relevé</span><strong className="metric-value">{balanceSnapshots.length}</strong></article></div><div className="operation-list">{ordered.map((r,i)=><article className="operation-row" key={r.lineId??i}><div className="operation-date">{r.date}</div><div className="operation-main"><b>{r.label}</b><small>{r.duplicateId?'Doublon confirmé et ignoré · transaction du '+r.duplicateDate:(accounts.find(a=>a.id===r.accountId)?.nom??'Compte à affecter')}</small><select aria-label={'Compte pour '+r.label} value={r.accountId} onChange={e=>setRows(old=>old.map(x=>x.lineId===r.lineId?{...x,accountId:e.target.value}:x))}><option value="">Choisir un compte</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.nom}</option>)}</select></div><strong>{new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(r.amount)}</strong></article>)}</div></>}
 {stage==='done'&&<div className="empty-state">Import terminé : {rows.filter(x=>!x.duplicateId).length} opération(s) intégrée(s), {rows.filter(x=>x.duplicateId).length} doublon(s) confirmé(s) ignoré(s).</div>}
 </div>
}
