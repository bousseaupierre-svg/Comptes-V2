import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import {
  Activity, ArrowDownLeft, ArrowUpRight, Building2, ChevronDown,
  CreditCard, Home, Landmark, LogOut, Menu, PiggyBank,
  RefreshCw, ShieldCheck, Wallet
} from 'lucide-react'
import { isSupabaseConfigured, supabase } from './supabase'

type Household = { id: string; nom: string; devise: string }
type Account = { id: string; nom: string; type_compte_id: string; compte_parent_id: string | null; est_actif: boolean }
type Transaction = { id: string; date_operation: string; libelle: string; montant: number; compte_id: string }
type Snapshot = { patrimoine_net: number | null; periode: string; statut: string }

const euro = (value: number) => new Intl.NumberFormat('fr-FR', {
  style: 'currency', currency: 'EUR', maximumFractionDigits: 0,
}).format(value)

const shortDate = (value: string) => new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit', month: 'short',
}).format(new Date(`${value}T12:00:00`))

function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [authError, setAuthError] = useState('')
  const [household, setHousehold] = useState<Household | null>(null)
  const [role, setRole] = useState('')
  const [accounts, setAccounts] = useState<Account[]>([])
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [income, setIncome] = useState(0)
  const [expenses, setExpenses] = useState(0)
  const [loading, setLoading] = useState(false)
  const [dataError, setDataError] = useState('')
  const [mobileMenu, setMobileMenu] = useState(false)

  useEffect(() => {
    if (!supabase) { setAuthReady(true); return }
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setAuthReady(true)
    })
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
    })
    return () => listener.subscription.unsubscribe()
  }, [])

  const loadDashboard = useCallback(async () => {
    if (!supabase || !session?.user) return
    setLoading(true)
    setDataError('')
    try {
      const { data: membership, error: memberError } = await supabase
        .from('membres_foyer')
        .select('foyer_id, role, statut')
        .eq('user_id', session.user.id)
        .eq('statut', 'actif')
        .maybeSingle()
      if (memberError) throw memberError
      if (!membership) throw new Error("Votre compte n'est rattaché à aucun foyer actif.")

      const { data: home, error: homeError } = await supabase
        .from('foyers').select('id, nom, devise').eq('id', membership.foyer_id).maybeSingle()
      if (homeError) throw homeError
      if (!home) throw new Error("Le foyer associé à votre compte est introuvable.")
      setHousehold(home)
      setRole(membership.role)

      const now = new Date()
      const start = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10)
      const next = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString().slice(0, 10)

      const [accountResult, txResult, monthResult, snapshotResult] = await Promise.all([
        supabase.from('comptes').select('id, nom, type_compte_id, compte_parent_id, est_actif')
          .eq('foyer_id', home.id).eq('est_actif', true).is('archived_at', null),
        supabase.from('transactions').select('id, date_operation, libelle, montant, compte_id')
          .eq('foyer_id', home.id).is('archived_at', null)
          .order('date_operation', { ascending: false }).limit(8),
        supabase.from('transactions').select('montant')
          .eq('foyer_id', home.id).is('archived_at', null)
          .gte('date_operation', start).lt('date_operation', next),
        supabase.from('situations_mensuelles')
          .select('patrimoine_net, periode, statut').eq('foyer_id', home.id)
          .eq('est_courante', true).eq('statut', 'validee')
          .order('periode', { ascending: false }).limit(1).maybeSingle(),
      ])
      for (const result of [accountResult, txResult, monthResult, snapshotResult]) {
        if (result.error) throw result.error
      }
      setAccounts(accountResult.data ?? [])
      setTransactions(txResult.data ?? [])
      const amounts = monthResult.data ?? []
      setIncome(amounts.reduce((sum, row) => sum + Math.max(Number(row.montant), 0), 0))
      setExpenses(amounts.reduce((sum, row) => sum + Math.max(-Number(row.montant), 0), 0))
      setSnapshot(snapshotResult.data)
    } catch (error) {
      setDataError(error instanceof Error ? error.message : 'Impossible de charger le tableau de bord.')
    } finally {
      setLoading(false)
    }
  }, [session])

  useEffect(() => {
    if (session) void loadDashboard()
    else {
      setHousehold(null); setAccounts([]); setTransactions([]); setSnapshot(null)
    }
  }, [session, loadDashboard])

  const displayName = useMemo(() => {
    const raw = session?.user.email?.split('@')[0] ?? 'Utilisateur'
    return raw.split(/[._-]/).filter(Boolean).map(s => s[0].toUpperCase() + s.slice(1)).join(' ')
  }, [session])

  async function signIn(event: FormEvent) {
    event.preventDefault()
    if (!supabase) return
    setAuthBusy(true); setAuthError('')
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (error) setAuthError('Connexion impossible. Vérifiez votre adresse e-mail et votre mot de passe.')
    setAuthBusy(false)
  }

  async function signOut() {
    if (!supabase) return
    await supabase.auth.signOut()
  }

  if (!isSupabaseConfigured) return <SetupScreen />
  if (!authReady) return <div className="screen-center"><div className="loader" /><span>Vérification de la session…</span></div>
  if (!session) return (
    <main className="login-page">
      <section className="login-aside">
        <div className="brand"><span className="brand-mark"><Wallet size={22} /></span><span>comptes<span className="brand-dot">.</span></span></div>
        <div className="login-message">
          <span className="eyebrow">ESPACE FINANCIER FAMILIAL</span>
          <h1>Votre foyer.<br /><em>Une vision claire.</em></h1>
          <p>Retrouvez vos comptes, vos projets et votre patrimoine dans un espace partagé et sécurisé.</p>
        </div>
        <div className="login-foot"><ShieldCheck size={16} /> Connexion sécurisée · Données privées au foyer</div>
      </section>
      <section className="login-panel">
        <form className="login-card" onSubmit={signIn}>
          <div className="mobile-brand brand"><span className="brand-mark"><Wallet size={20} /></span><span>comptes<span className="brand-dot">.</span></span></div>
          <span className="eyebrow">BON RETOUR</span>
          <h2>Se connecter</h2>
          <p className="muted">Accédez à votre espace financier.</p>
          <label htmlFor="email">Adresse e-mail</label>
          <input id="email" type="email" autoComplete="username" required value={email}
            onChange={e => setEmail(e.target.value)} placeholder="vous@exemple.fr" />
          <label htmlFor="password">Mot de passe</label>
          <input id="password" type="password" autoComplete="current-password" required value={password}
            onChange={e => setPassword(e.target.value)} placeholder="Votre mot de passe" />
          {authError && <div className="error-box" role="alert">{authError}</div>}
          <button className="primary-btn" disabled={authBusy}>{authBusy ? 'Connexion…' : 'Se connecter'}</button>
          <p className="login-help">Mot de passe oublié ? Utilisez le lien de réinitialisation de Supabase ou contactez un administrateur.</p>
        </form>
        <div className="panel-foot">Comptes V2 <span>•</span> Foyer Bousseau</div>
      </section>
    </main>
  )

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileMenu ? 'sidebar-open' : ''}`}>
        <div className="brand"><span className="brand-mark"><Wallet size={21} /></span><span>comptes<span className="brand-dot">.</span></span></div>
        <div className="household-switch"><span className="household-avatar">FB</span><span><b>{household?.nom ?? 'Chargement…'}</b><small>Espace familial</small></span><ChevronDown size={15} /></div>
        <div className="nav-label">VOTRE ESPACE</div>
        <nav>
          <a className="nav-link active" href="#dashboard" onClick={() => setMobileMenu(false)}><Home size={18} /> Tableau de bord</a>
          <span className="nav-link disabled"><Wallet size={18} /> Comptes <small>À venir</small></span>
          <span className="nav-link disabled"><Activity size={18} /> Opérations <small>À venir</small></span>
          <span className="nav-link disabled"><PiggyBank size={18} /> Placements <small>À venir</small></span>
          <span className="nav-link disabled"><Building2 size={18} /> Immobilier <small>À venir</small></span>
          <span className="nav-link disabled"><Landmark size={18} /> Prêts & fiscalité <small>À venir</small></span>
        </nav>
        <div className="sidebar-bottom">
          <div className="security-note"><ShieldCheck size={17} /><span><b>Espace protégé</b><small>Accès réservé aux membres du foyer</small></span></div>
          <button className="logout-btn" onClick={signOut}><LogOut size={17} /> Déconnexion</button>
        </div>
      </aside>

      {mobileMenu && <button className="scrim" aria-label="Fermer le menu" onClick={() => setMobileMenu(false)} />}
      <main className="main-area" id="dashboard">
        <header className="topbar">
          <button className="icon-btn mobile-menu-btn" aria-label="Ouvrir le menu" onClick={() => setMobileMenu(true)}><Menu size={20} /></button>
          <div className="breadcrumb">Espace familial <span>/</span> <b>Tableau de bord</b></div>
          <div className="top-actions"><span className="role-pill">{role === 'admin' ? 'Administrateur' : 'Membre'}</span><button className="icon-btn" title="Actualiser" onClick={() => void loadDashboard()}><RefreshCw size={17} /></button><div className="user-avatar">{displayName.slice(0,1)}</div><span className="user-name">{displayName}</span></div>
        </header>
        <div className="content">
          <div className="page-heading"><div><span className="eyebrow">VOTRE SITUATION FINANCIÈRE</span><h1>Bonjour {displayName.split(' ')[0]} <span className="wave">✦</span></h1><p className="muted">Voici le résumé de votre foyer pour {new Intl.DateTimeFormat('fr-FR',{month:'long',year:'numeric'}).format(new Date())}.</p></div><div className="date-chip">{new Intl.DateTimeFormat('fr-FR',{day:'numeric',month:'long',year:'numeric'}).format(new Date())}</div></div>
          {dataError && <div className="error-box dashboard-error">{dataError}</div>}
          <section className="metrics-grid">
            <Metric icon={<Wallet size={19}/>} label="Comptes actifs" value={String(accounts.length)} foot="Comptes rattachés au foyer" tone="blue" />
            <Metric icon={<ArrowDownLeft size={19}/>} label="Entrées du mois" value={euro(income)} foot="Flux positifs enregistrés" tone="green" />
            <Metric icon={<ArrowUpRight size={19}/>} label="Sorties du mois" value={euro(expenses)} foot="Flux négatifs enregistrés" tone="orange" />
            <Metric icon={<CreditCard size={19}/>} label="Patrimoine net" value={snapshot?.patrimoine_net == null ? 'À établir' : euro(Number(snapshot.patrimoine_net))} foot={snapshot ? `Situation validée · ${shortDate(snapshot.periode)}` : 'Première situation non encore validée'} tone="violet" />
          </section>
          <section className="dashboard-grid">
            <div className="surface recent-panel">
              <div className="surface-heading"><div><h2>Dernières opérations</h2><p>Les mouvements récents du foyer</p></div><span className="soft-tag">{transactions.length} affichée{transactions.length > 1 ? 's' : ''}</span></div>
              {loading ? <div className="empty-state"><div className="loader"/><span>Chargement des données…</span></div> :
                transactions.length ? <div className="transaction-list">{transactions.map(tx => <div className="transaction-row" key={tx.id}><span className={`tx-icon ${Number(tx.montant) >= 0 ? 'positive' : 'negative'}`}>{Number(tx.montant) >= 0 ? <ArrowDownLeft size={17}/> : <ArrowUpRight size={17}/>}</span><span className="tx-main"><b>{tx.libelle}</b><small>{shortDate(tx.date_operation)}</small></span><strong className={Number(tx.montant) >= 0 ? 'amount-positive' : 'amount-negative'}>{Number(tx.montant) > 0 ? '+' : ''}{euro(Number(tx.montant))}</strong></div>)}</div> :
                  <div className="empty-state"><div className="empty-icon"><Activity size={22}/></div><b>Aucune opération pour le moment</b><span>Les opérations importées ou saisies apparaîtront ici.</span></div>}
            </div>
            <div className="surface side-panel">
              <div className="surface-heading"><div><h2>Votre foyer</h2><p>Configuration de l’espace partagé</p></div><span className="status-dot"/></div>
              <div className="household-card"><div className="large-household-avatar">FB</div><div><b>{household?.nom}</b><small>Devise de référence · {household?.devise ?? 'EUR'}</small></div></div>
              <div className="info-line"><span>Membres connectés à l’espace</span><b>2 administrateurs</b></div>
              <div className="info-line"><span>Comptes actifs</span><b>{accounts.length}</b></div>
              <div className="info-line"><span>Propriétaires configurés</span><b>4</b></div>
              <div className="setup-progress"><div className="progress-copy"><b>Premiers pas</b><span>{accounts.length ? 'Base en cours de constitution' : 'Votre espace est prêt à être configuré'}</span></div><div className="progress-track"><span style={{width: accounts.length ? '35%' : '20%'}}/></div></div>
            </div>
          </section>
          <div className="footer-note"><ShieldCheck size={15}/> Vos données sont isolées par foyer et protégées par les règles d’accès Supabase.</div>
        </div>
      </main>
    </div>
  )
}

function Metric({icon,label,value,foot,tone}:{icon:ReactNode;label:string;value:string;foot:string;tone:string}) {
  return <article className="metric-card"><div className={`metric-icon ${tone}`}>{icon}</div><span className="metric-label">{label}</span><strong className="metric-value">{value}</strong><small>{foot}</small></article>
}

function SetupScreen() {
  return <div className="screen-center"><div className="setup-box"><span className="brand"><span className="brand-mark"><Wallet size={21}/></span> comptes<span className="brand-dot">.</span></span><h2>Configuration nécessaire</h2><p>Ajoutez l’URL Supabase et la clé publishable dans le fichier <code>.env</code>, puis relancez l’application.</p><code>VITE_SUPABASE_URL</code><code>VITE_SUPABASE_PUBLISHABLE_KEY</code></div></div>
}

export default App
