'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { api, getUser } from '@/lib/api';

type Contact = { id: string; name: string; phone: string; note?: string | null };
type Template = { id: string; name: string; body: string };
type Message = {
  id: string;
  toPhone: string;
  body: string;
  status: string;
  source: string;
  createdAt: string;
  error?: string | null;
};
type Status = { enabled: boolean; configured: boolean };
type WebhookInfo = { urlPath: string; header: string; configured: boolean; secret: string | null };

export default function SmsPage() {
  const user = getUser();
  const isAdmin = user?.role === 'ORG_ADMIN' || user?.realRole === 'ORG_ADMIN';
  const [status, setStatus] = useState<Status | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [webhook, setWebhook] = useState<WebhookInfo | null>(null);
  const [contactId, setContactId] = useState('');
  const [phone, setPhone] = useState('');
  const [text, setText] = useState('');
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [tplName, setTplName] = useState('');
  const [tplBody, setTplBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const [st, c, t, m] = await Promise.all([
      api<Status>('/sms/status'),
      api<Contact[]>('/sms/contacts'),
      api<Template[]>('/sms/templates'),
      api<Message[]>('/sms/messages'),
    ]);
    setStatus(st);
    setContacts(c);
    setTemplates(t);
    setMessages(m);
    if (isAdmin) {
      api<WebhookInfo>('/sms/webhook-info')
        .then(setWebhook)
        .catch(() => setWebhook(null));
    }
  }, [isAdmin]);

  useEffect(() => {
    refresh().catch((err) => setError(err?.message || String(err)));
  }, [refresh]);

  const chars = text.length;
  const selected = useMemo(() => contacts.find((c) => c.id === contactId) || null, [contacts, contactId]);

  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const res = await api<{ phone: string }>('/sms/send', {
        method: 'POST',
        body: JSON.stringify({
          contactId: contactId || undefined,
          phone: contactId ? undefined : phone,
          text,
        }),
      });
      setOk(`SMS gesendet an ${res.phone}`);
      setText('');
      await refresh();
    } catch (err: any) {
      setError(err?.message || String(err));
    } finally {
      setBusy(false);
    }
  }

  async function addContact(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api('/sms/contacts', {
        method: 'POST',
        body: JSON.stringify({ name: newName, phone: newPhone }),
      });
      setNewName('');
      setNewPhone('');
      await refresh();
    } catch (err: any) {
      setError(err?.message || String(err));
    }
  }

  async function addTemplate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api('/sms/templates', {
        method: 'POST',
        body: JSON.stringify({ name: tplName, body: tplBody }),
      });
      setTplName('');
      setTplBody('');
      await refresh();
    } catch (err: any) {
      setError(err?.message || String(err));
    }
  }

  return (
    <AppShell title="SMS">
      <p className="muted" style={{ marginTop: 0 }}>
        Versand über Link Mobility. Verfügbar für Mitarbeiter und Administratoren.
        {status && !status.configured ? ' Token fehlt noch auf dem Server.' : ''}
      </p>
      {error && <p style={{ color: '#b00020' }}>{error}</p>}
      {ok && <p style={{ color: '#0b6e4f' }}>{ok}</p>}

      <div className="panel" style={{ marginBottom: '1.25rem' }}>
        <strong className="panel-title">SMS senden</strong>
        <form onSubmit={send} style={{ marginTop: '0.75rem', display: 'grid', gap: '0.75rem' }}>
          <label>
            Telefonbuch
            <select
              value={contactId}
              onChange={(e) => {
                setContactId(e.target.value);
                const c = contacts.find((x) => x.id === e.target.value);
                if (c) setPhone(c.phone);
              }}
              style={{ display: 'block', width: '100%', marginTop: 4 }}
            >
              <option value="">Nummer manuell eingeben</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.phone}
                </option>
              ))}
            </select>
          </label>
          {!contactId && (
            <label>
              Mobilnummer
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+43…"
                style={{ display: 'block', width: '100%', marginTop: 4 }}
              />
            </label>
          )}
          {selected && (
            <p className="muted" style={{ margin: 0 }}>
              Empfänger: {selected.name} ({selected.phone})
            </p>
          )}
          <label>
            Vorlage
            <select
              defaultValue=""
              onChange={(e) => {
                const t = templates.find((x) => x.id === e.target.value);
                if (t) setText(t.body);
              }}
              style={{ display: 'block', width: '100%', marginTop: 4 }}
            >
              <option value="">Vorlage wählen…</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Text ({chars}/612)
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={4}
              maxLength={612}
              style={{ display: 'block', width: '100%', marginTop: 4 }}
            />
          </label>
          <button className="btn btn-primary" type="submit" disabled={busy || !text.trim()}>
            {busy ? 'Sende…' : 'SMS senden'}
          </button>
        </form>
      </div>

      <div className="panel" style={{ marginBottom: '1.25rem' }}>
        <strong className="panel-title">Telefonbuch</strong>
        <form onSubmit={addContact} className="row" style={{ gap: '0.5rem', flexWrap: 'wrap', margin: '0.75rem 0' }}>
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Name" required />
          <input value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="+43…" required />
          <button className="btn" type="submit">
            Speichern
          </button>
        </form>
        {contacts.length === 0 ? (
          <p className="muted">Noch keine Kontakte.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Nummer</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {contacts.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td>{c.phone}</td>
                  <td style={{ textAlign: 'right' }}>
                    <button
                      className="btn"
                      type="button"
                      onClick={() => {
                        setContactId(c.id);
                        setPhone(c.phone);
                      }}
                    >
                      Verwenden
                    </button>{' '}
                    <button
                      className="btn"
                      type="button"
                      onClick={() =>
                        api(`/sms/contacts/${c.id}`, { method: 'DELETE' })
                          .then(refresh)
                          .catch((err) => setError(err?.message || String(err)))
                      }
                    >
                      Löschen
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel" style={{ marginBottom: '1.25rem' }}>
        <strong className="panel-title">Vorlagen</strong>
        <form onSubmit={addTemplate} style={{ margin: '0.75rem 0', display: 'grid', gap: '0.5rem' }}>
          <input value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder="Name der Vorlage" required />
          <textarea
            value={tplBody}
            onChange={(e) => setTplBody(e.target.value)}
            placeholder="Text"
            rows={2}
            required
          />
          <button className="btn" type="submit">
            Vorlage speichern
          </button>
        </form>
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Text</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {templates.map((t) => (
              <tr key={t.id}>
                <td>{t.name}</td>
                <td>{t.body}</td>
                <td style={{ textAlign: 'right' }}>
                  <button className="btn" type="button" onClick={() => setText(t.body)}>
                    Übernehmen
                  </button>{' '}
                  <button
                    className="btn"
                    type="button"
                    onClick={() =>
                      api(`/sms/templates/${t.id}`, { method: 'DELETE' })
                        .then(refresh)
                        .catch((err) => setError(err?.message || String(err)))
                    }
                  >
                    Löschen
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {isAdmin && webhook && (
        <div className="panel" style={{ marginBottom: '1.25rem' }}>
          <strong className="panel-title">Webhook</strong>
          <p className="muted">
            Andere Systeme können SMS auslösen mit{' '}
            <code>POST https://sperger.logistikberater.at{webhook.urlPath}</code>
          </p>
          <p>
            Header: <code>{webhook.header}</code>
          </p>
          <p>
            Secret: <code>{webhook.secret || 'nicht gesetzt'}</code>
          </p>
          <pre style={{ whiteSpace: 'pre-wrap' }}>{`{
  "to": "+43664…",
  "text": "Nachricht"
}`}</pre>
        </div>
      )}

      <div className="panel">
        <strong className="panel-title">Letzte SMS</strong>
        {messages.length === 0 ? (
          <p className="muted">Noch kein Versand.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Zeit</th>
                <th>An</th>
                <th>Text</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {messages.map((m) => (
                <tr key={m.id}>
                  <td>{new Date(m.createdAt).toLocaleString('de-AT')}</td>
                  <td>{m.toPhone}</td>
                  <td>{m.body}</td>
                  <td>
                    {m.status}
                    {m.source === 'webhook' ? ' · Webhook' : ''}
                    {m.error ? ` (${m.error})` : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </AppShell>
  );
}
