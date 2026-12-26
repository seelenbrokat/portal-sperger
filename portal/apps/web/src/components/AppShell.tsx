'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ReactNode, useEffect, useMemo, useState } from 'react';
import { BrandLogo } from '@/components/BrandLogo';
import { api, clearSession, getToken, getUser, SessionUser, setSession } from '@/lib/api';

const ROLE_LABEL: Record<string, string> = {
  ORG_ADMIN: 'Administrator',
  MANDANT_DISPATCHER: 'Disposition',
  CUSTOMER_USER: 'Kunde',
  PARTNER: 'Partner',
};

type NavItem = {
  href: string;
  label: string;
  roles: string[];
  children?: Array<{ href: string; label: string }>;
  requireWarehouseCustomer?: boolean;
};

type NavSection = {
  label: string;
  items: NavItem[];
};

type ImpersonationCustomer = {
  id: string;
  name: string;
  customerNumber: string | null;
  matchcode: string | null;
};

/** Kompakte, gruppierte Navigation – leichter zu scannen als flache WOG-Liste. */
const NAV_SECTIONS: NavSection[] = [
  {
    label: 'Aufträge',
    items: [
      { href: '/dashboard', label: 'Übersicht', roles: ['*'] },
      { href: '/shipments', label: 'Sendungen', roles: ['*'] },
      {
        href: '/shipments/new',
        label: 'Neuer Auftrag',
        roles: ['ORG_ADMIN', 'MANDANT_DISPATCHER', 'CUSTOMER_USER'],
      },
      {
        href: '/customs',
        label: 'Zoll',
        roles: ['ORG_ADMIN', 'MANDANT_DISPATCHER', 'CUSTOMER_USER'],
        children: [
          { href: '/customs', label: 'Verzollungsauftrag' },
          { href: '/customs/beladung', label: 'Beladung' },
        ],
      },
      { href: '/track', label: 'Track & Trace', roles: ['*'] },
    ],
  },
  {
    label: 'Disposition',
    items: [
      { href: '/tours/dashboard', label: 'Dispo-Dashboard', roles: ['ORG_ADMIN', 'MANDANT_DISPATCHER'] },
      { href: '/tours', label: 'Touren', roles: ['ORG_ADMIN', 'MANDANT_DISPATCHER'] },
      { href: '/tours/map', label: 'Kartenmonitor', roles: ['ORG_ADMIN', 'MANDANT_DISPATCHER'] },
      { href: '/fahrer', label: 'Fahrer-App', roles: ['ORG_ADMIN', 'MANDANT_DISPATCHER'] },
      { href: '/tours/lademittel', label: 'Lademittel', roles: ['ORG_ADMIN', 'MANDANT_DISPATCHER'] },
      { href: '/partner/tours', label: 'Meine Touren', roles: ['PARTNER'] },
      { href: '/partner/lademittelscheine', label: 'Lademittel', roles: ['PARTNER'] },
    ],
  },
  {
    label: 'Lager & Scan',
    items: [
      {
        href: '/lager',
        label: 'Lager',
        roles: ['ORG_ADMIN', 'MANDANT_DISPATCHER'],
        children: [
          { href: '/lager/uebersicht', label: 'Übersicht' },
          { href: '/lager/artikel', label: 'Artikel' },
          { href: '/lager/einlagern', label: 'Einlagern' },
          { href: '/lager/bestand', label: 'Bestand' },
          { href: '/lager/plaetze', label: 'Plätze' },
          { href: '/lager/preise', label: 'Preise' },
          { href: '/lager/abrechnung', label: 'Abrechnung' },
          { href: '/lager/lademittelscheine', label: 'Lademittelscheine' },
        ],
      },
      {
        href: '/lager',
        label: 'Mein Lager',
        roles: ['CUSTOMER_USER'],
        requireWarehouseCustomer: true,
        children: [
          { href: '/lager/bestand', label: 'Bestand' },
          { href: '/lager/abrechnung', label: 'Abrechnung' },
        ],
      },
      {
        href: '/scanning',
        label: 'Scanning',
        roles: ['ORG_ADMIN', 'MANDANT_DISPATCHER'],
        children: [
          { href: '/scanning', label: 'Übersicht' },
          { href: '/scanning/we-tc57', label: 'WE TC57' },
          { href: '/scanning/entladeberichte', label: 'Entladeberichte' },
        ],
      },
    ],
  },
  {
    label: 'Stammdaten',
    items: [
      {
        href: '/addresses',
        label: 'Adressbuch',
        roles: ['ORG_ADMIN', 'MANDANT_DISPATCHER', 'CUSTOMER_USER'],
      },
      { href: '/customers', label: 'Kunden', roles: ['ORG_ADMIN', 'MANDANT_DISPATCHER'] },
      { href: '/partners', label: 'Partner', roles: ['ORG_ADMIN', 'MANDANT_DISPATCHER'] },
      { href: '/mandanten', label: 'Mandanten', roles: ['ORG_ADMIN', 'MANDANT_DISPATCHER'] },
    ],
  },
  {
    label: 'System',
    items: [
      { href: '/integrations', label: 'EZOLL-Hub', roles: ['ORG_ADMIN', 'MANDANT_DISPATCHER'] },
      {
        href: '/ftp-upload',
        label: 'FTP Dateien',
        roles: ['ORG_ADMIN', 'MANDANT_DISPATCHER'],
      },
      {
        href: '/sms',
        label: 'SMS',
        roles: ['ORG_ADMIN', 'MANDANT_DISPATCHER'],
      },
      { href: '/users', label: 'Benutzer', roles: ['ORG_ADMIN'] },
      { href: '/audit', label: 'Protokoll', roles: ['ORG_ADMIN'] },
      { href: '/settings', label: 'Einstellungen', roles: ['*'] },
      { href: '/change-password', label: 'Passwort ändern', roles: ['*'] },
    ],
  },
];

function isActive(pathname: string, href: string) {
  if (pathname === href) return true;
  if (href === '/shipments' && /^\/shipments\/[^/]+$/.test(pathname)) return true;
  if (
    href === '/tours' &&
    (pathname === '/tours' || /^\/tours\/(?!map$|dashboard$|lademittel$)[^/]+$/.test(pathname))
  ) {
    return true;
  }
  if (href === '/tours/dashboard' && pathname.startsWith('/tours/dashboard')) return true;
  if (href === '/tours/lademittel' && pathname.startsWith('/tours/lademittel')) return true;
  if (href === '/tours/map' && pathname.startsWith('/tours/map')) return true;
  if (href === '/partner/tours' && pathname === '/partner/tours') return true;
  if (href === '/partner/lademittelscheine' && pathname.startsWith('/partner/lademittelscheine'))
    return true;
  if (href === '/lager' && pathname.startsWith('/lager')) return true;
  if (href === '/scanning' && pathname.startsWith('/scanning')) return true;
  if (href === '/audit' && pathname.startsWith('/audit')) return true;
  if (href === '/ftp-upload' && pathname.startsWith('/ftp-upload')) return true;
  if (href === '/sms' && pathname.startsWith('/sms')) return true;
  if (href === '/customs/beladung' && pathname.startsWith('/customs/beladung')) return true;
  if (href === '/customs' && pathname.startsWith('/customs') && !pathname.startsWith('/customs/beladung'))
    return true;
  return false;
}

function canUseCustomerView(user: SessionUser | null) {
  if (!user) return false;
  return user.realRole === 'ORG_ADMIN' || user.role === 'ORG_ADMIN' || Boolean(user.impersonating);
}

export function AppShell({
  title,
  eyebrow = 'Sperger Portal',
  children,
}: {
  title: string;
  eyebrow?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [customers, setCustomers] = useState<ImpersonationCustomer[]>([]);
  const [customerFilter, setCustomerFilter] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!getToken()) {
      router.replace('/');
      return;
    }
    const session = getUser();
    if (session?.mustChangePassword && pathname !== '/change-password') {
      router.replace('/change-password');
      return;
    }
    setUser(session);
  }, [router, pathname]);

  useEffect(() => {
    if (!canUseCustomerView(user)) return;
    api<ImpersonationCustomer[]>('/auth/impersonate/customers')
      .then(setCustomers)
      .catch(() => setCustomers([]));
  }, [user?.id, user?.realRole, user?.role, user?.impersonating]);

  const filteredCustomers = useMemo(() => {
    const q = customerFilter.trim().toLowerCase();
    const matches = !q
      ? customers
      : customers.filter((c) => {
          const hay = `${c.name} ${c.customerNumber || ''} ${c.matchcode || ''}`.toLowerCase();
          return hay.includes(q);
        });
    const currentId = user?.impersonating ? user.customerId : null;
    const withCurrent =
      currentId && !matches.some((c) => c.id === currentId)
        ? [...matches, ...customers.filter((c) => c.id === currentId)]
        : matches;
    return withCurrent.slice(0, 100);
  }, [customers, customerFilter, user?.impersonating, user?.customerId]);

  async function applySession(res: { accessToken: string; user: SessionUser }) {
    setSession(res.accessToken, res.user);
    setUser(res.user);
    router.replace('/dashboard');
    router.refresh();
  }

  async function startViewAs(customerId: string) {
    if (!customerId || busy) return;
    setBusy(true);
    try {
      const res = await api<{ accessToken: string; user: SessionUser }>('/auth/impersonate', {
        method: 'POST',
        body: JSON.stringify({ customerId }),
      });
      await applySession(res);
    } catch (e) {
      console.error(e);
      alert(e instanceof Error ? e.message : 'Kundenansicht konnte nicht gestartet werden');
    } finally {
      setBusy(false);
    }
  }

  async function stopViewAs() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await api<{ accessToken: string; user: SessionUser }>('/auth/impersonate/stop', {
        method: 'POST',
      });
      await applySession(res);
    } catch (e) {
      console.error(e);
      alert(e instanceof Error ? e.message : 'Kundenansicht konnte nicht beendet werden');
    } finally {
      setBusy(false);
    }
  }

  if (!user) {
    return (
      <div className="main">
        <p className="muted">Portal wird geladen…</p>
      </div>
    );
  }

  const sections = NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((n) => {
      if (!(n.roles.includes('*') || n.roles.includes(user.role))) return false;
      if (n.requireWarehouseCustomer && !user.warehouseCustomer) return false;
      return true;
    }),
  })).filter((s) => s.items.length > 0);

  const showCustomerSwitcher = canUseCustomerView(user);
  const viewName = user.impersonatingCustomerName || user.customerName || 'Kunde';

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link href="/dashboard" className="logo" aria-label="Zur Übersicht" title="Zur Übersicht">
          <BrandLogo variant="mark" />
        </Link>
        <div>
          <nav>
            {sections.map((section) => (
              <div key={section.label} className="nav-section">
                <p className="sidebar-label">{section.label}</p>
                {section.items.map((l) => {
                  const active = isActive(pathname, l.href);
                  return (
                    <div key={`${section.label}-${l.href}-${l.label}`} className="nav-block">
                      <Link href={l.href} className={active ? 'active' : undefined}>
                        {l.label}
                      </Link>
                      {l.children?.length ? (
                        <div className="nav-children">
                          {l.children.map((c) => (
                            <Link
                              key={c.href}
                              href={c.href}
                              className={isActive(pathname, c.href) ? 'active' : undefined}
                            >
                              {c.label}
                            </Link>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ))}
          </nav>
        </div>
        {showCustomerSwitcher && (
          <div className="sidebar-impersonate">
            <p className="sidebar-label">Kundenansicht</p>
            <input
              type="search"
              placeholder="Kunde suchen…"
              value={customerFilter}
              onChange={(e) => setCustomerFilter(e.target.value)}
              disabled={busy}
              aria-label="Kunde für Ansicht suchen"
            />
            <select
              value={user.impersonating ? user.customerId || '' : ''}
              onChange={(e) => {
                const id = e.target.value;
                if (!id) {
                  stopViewAs();
                  return;
                }
                startViewAs(id);
              }}
              disabled={busy}
              aria-label="Als Kunde anzeigen"
            >
              <option value="">Admin-Ansicht</option>
              {filteredCustomers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.customerNumber ? ` (${c.customerNumber})` : ''}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="sidebar-user">
          <div className="name">
            {user.firstName} {user.lastName}
          </div>
          <div className="role">
            {user.impersonating ? `Ansicht: ${viewName}` : ROLE_LABEL[user.role] || user.role}
          </div>
          <button
            className="btn btn-ghost"
            type="button"
            onClick={() => {
              clearSession();
              router.push('/');
            }}
          >
            Abmelden
          </button>
        </div>
      </aside>
      <main className="main">
        {user.impersonating && (
          <div className="impersonation-banner" role="status">
            <span>
              Kundenansicht aktiv: <strong>{viewName}</strong>
            </span>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={stopViewAs}>
              Beenden
            </button>
          </div>
        )}
        <div className="topbar">
          <div>
            <p className="eyebrow">{eyebrow}</p>
            <h1>{title}</h1>
          </div>
        </div>
        {children}
      </main>
    </div>
  );
}
