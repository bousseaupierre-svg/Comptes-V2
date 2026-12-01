export type ModuleId = 'dashboard' | 'accounts' | 'analysis' | 'operations' | 'loans' | 'taxes' | 'real-estate' | 'investments' | 'wealth'
export type ModuleDefinition = { id: ModuleId; label: string; enabled: boolean; order: number }
export const MODULES: ModuleDefinition[] = [
 { id: 'dashboard', label: 'Tableau de bord', enabled: true, order: 0 },
 { id: 'accounts', label: 'Comptes', enabled: true, order: 1 },
 { id: 'operations', label: 'Opérations', enabled: true, order: 2 },
 { id: 'analysis', label: 'Analyse', enabled: true, order: 8 },
 { id: 'loans', label: 'Prêts', enabled: true, order: 3 },
 { id: 'taxes', label: 'Impôts', enabled: true, order: 4 },
 { id: 'real-estate', label: 'Immobilier', enabled: true, order: 5 },
 { id: 'investments', label: 'Placements', enabled: true, order: 6 },
 { id: 'wealth', label: 'Patrimoine', enabled: true, order: 7 },
]