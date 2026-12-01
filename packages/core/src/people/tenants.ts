/** Shared between the "Aziende" page and /api/tenants (multi-tenant apps only). */
export interface TenantDTO {
  id: string;
  name: string;
  plan: string;
  created_at: string;
  /** Number of user records in the tenant. */
  users: number;
  /** Clicks on features not built yet (smoke tests, app_data collection `_interest`). */
  interest?: { id: string; label: string; count: number; roles?: Record<string, number>; last?: string }[];
}

/** A user of a tenant as listed in the Spark panel (`GET /api/tenants?users=<id>`). */
export interface TenantUserDTO {
  /** Id of the users record (impersonation). */
  id: string;
  name: string;
  email: string;
  /** Access level name (built-in or the company's own). */
  level: string;
  active: boolean;
  /** "registrato": account created; "invitato": invite sent, not registered yet; "senza invito". */
  account: "registrato" | "invitato" | "senza invito";
  invitedAt?: string;
  registeredAt?: string;
  /** Version of the terms accepted at registration, if any. */
  terms?: string;
}

/** Messages for errors returned by /api/tenants. */
export const TENANT_ERRORS: Record<string, string> = {
  config: "Aziende non disponibili: esegui su Supabase le migrazioni multi-tenant.",
  email_config: "Invio email non configurato: imposta SENDGRID_API_KEY e SENDGRID_FROM.",
  unauthenticated: "Accedi con password e codice.",
  forbidden: "Solo lo staff Spark gestisce le aziende.",
  name: "Inserisci il nome dell'azienda.",
  person: "Inserisci nome e cognome dell'amministratore.",
  email: "Indirizzo email non valido.",
  taken: "Questa email è già usata da un'altra azienda.",
  missing: "Azienda non trovata.",
  send: "Azienda creata, ma l'email di invito non è partita: reinviala dalla Lista Utenti.",
  send_failed: "L'email di invito non è partita: riprova.",
  registered: "Questo utente si è già registrato.",
};
