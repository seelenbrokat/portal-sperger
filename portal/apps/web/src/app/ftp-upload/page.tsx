'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { api, getToken } from '@/lib/api';

type Limits = { maxBytes: number; maxGb: number; chunkSize: number; target: string };
type ListedFile = {
  folder: 'inbound' | 'outbound';
  fileName: string;
  sizeBytes: number;
  modifiedAt: string;
};

const API_URL = process.env.NEXT_PUBLIC_API_URL || '/api';

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export default function FtpUploadPage() {
  const [limits, setLimits] = useState<Limits | null>(null);
  const [files, setFiles] = useState<ListedFile[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);

  const refresh = useCallback(() => {
    api<ListedFile[]>('/public-files')
      .then(setFiles)
      .catch(() => setFiles([]));
  }, []);

  useEffect(() => {
    api<Limits>('/public-files/limits')
      .then(setLimits)
      .catch(() =>
        setLimits({
          maxBytes: 20 * 1024 ** 3,
          maxGb: 20,
          chunkSize: 8 * 1024 ** 2,
          target: 'inbound/',
        }),
      );
    refresh();
  }, [refresh]);

  const maxLabel = useMemo(() => (limits ? `${limits.maxGb} GB` : '20 GB'), [limits]);
  const outboundFiles = useMemo(() => files.filter((f) => f.folder === 'outbound'), [files]);
  const inboundFiles = useMemo(() => files.filter((f) => f.folder === 'inbound'), [files]);

  async function downloadFile(folder: ListedFile['folder'], fileName: string) {
    const key = `${folder}/${fileName}`;
    setError(null);
    setDownloading(key);
    try {
      // Kurzlebiger Token → nativer Browser-Download (ohne Blob im Speicher, wichtig für GB-Dateien)
      const link = await api<{ path: string }>(
        `/public-files/${folder}/${encodeURIComponent(fileName)}/download-link`,
        { method: 'POST' },
      );
      const a = document.createElement('a');
      a.href = `${API_URL}${link.path.startsWith('/') ? link.path : `/${link.path}`}`;
      a.rel = 'noopener';
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err: any) {
      setError(err?.message || String(err));
    } finally {
      setDownloading(null);
    }
  }

  async function upload() {
    if (!file || !limits) return;
    setError(null);
    setStatus(null);
    if (file.size > limits.maxBytes) {
      setError(`Datei zu groß (max. ${maxLabel})`);
      return;
    }
    setBusy(true);
    setProgress(0);
    try {
      const init = await api<{
        uploadId: string;
        chunkSize: number;
        totalChunks: number;
      }>('/public-files/uploads', {
        method: 'POST',
        body: JSON.stringify({
          fileName: file.name,
          size: file.size,
          contentType: file.type || undefined,
        }),
      });

      const token = getToken();
      for (let i = 0; i < init.totalChunks; i++) {
        const start = i * init.chunkSize;
        const end = Math.min(file.size, start + init.chunkSize);
        const blob = file.slice(start, end);
        const fd = new FormData();
        fd.append('chunk', blob, `${file.name}.part${i}`);
        const res = await fetch(`${API_URL}/public-files/uploads/${init.uploadId}/chunks/${i}`, {
          method: 'POST',
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          body: fd,
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body?.message || `Chunk ${i + 1}/${init.totalChunks} fehlgeschlagen`);
        }
        setProgress(Math.round(((i + 1) / init.totalChunks) * 100));
      }

      const done = await api<{ fileName: string; sizeBytes: number; path: string }>(
        `/public-files/uploads/${init.uploadId}/complete`,
        { method: 'POST' },
      );
      setStatus(`Hochgeladen: ${done.fileName} (${formatBytes(done.sizeBytes)}) → ${done.path}`);
      setFile(null);
      refresh();
    } catch (err: any) {
      setError(err?.message || String(err));
    } finally {
      setBusy(false);
    }
  }

  function renderTable(rows: ListedFile[], emptyLabel: string) {
    if (rows.length === 0) {
      return <p className="muted">{emptyLabel}</p>;
    }
    return (
      <table className="table">
        <thead>
          <tr>
            <th>Datei</th>
            <th>Größe</th>
            <th>Geändert</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((f) => {
            const key = `${f.folder}/${f.fileName}`;
            const isDl = downloading === key;
            return (
              <tr key={key}>
                <td>{f.fileName}</td>
                <td>{formatBytes(f.sizeBytes)}</td>
                <td>{new Date(f.modifiedAt).toLocaleString('de-AT')}</td>
                <td style={{ textAlign: 'right' }}>
                  <button
                    className="btn"
                    type="button"
                    disabled={busy || Boolean(downloading)}
                    onClick={() => downloadFile(f.folder, f.fileName)}
                  >
                    {isDl ? 'Lädt…' : 'Download'}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    );
  }

  return (
    <AppShell title="FTP Dateien">
      <div className="panel" style={{ marginBottom: '1.25rem' }}>
        <strong className="panel-title">Dateien hochladen</strong>
        <p className="muted" style={{ marginTop: 4 }}>
          Bis {maxLabel} direkt hier hochladen. Die Dateien landen unter dem Public-SFTP-Ordner{' '}
          <code>inbound/</code> (Zugang <code>sppublic</code>).
        </p>
        <div
          className="row"
          style={{ gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center', marginTop: '1rem' }}
        >
          <input
            type="file"
            disabled={busy}
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            aria-label="Datei auswählen"
          />
          <button className="btn btn-primary" type="button" disabled={!file || busy} onClick={upload}>
            {busy ? `Upload… ${progress}%` : 'Hochladen'}
          </button>
        </div>
        {file && (
          <p className="muted" style={{ marginTop: '0.75rem' }}>
            Ausgewählt: {file.name} ({formatBytes(file.size)})
          </p>
        )}
        {busy && (
          <div
            style={{
              marginTop: '0.75rem',
              height: 8,
              background: '#e8eef2',
              borderRadius: 4,
              overflow: 'hidden',
            }}
          >
            <div style={{ width: `${progress}%`, height: '100%', background: '#0b6e4f' }} />
          </div>
        )}
        {status && <p style={{ marginTop: '0.75rem', color: '#0b6e4f' }}>{status}</p>}
        {error && <p style={{ marginTop: '0.75rem', color: '#b00020' }}>{error}</p>}
      </div>

      <div className="panel" style={{ marginBottom: '1.25rem' }}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: '0.75rem' }}>
          <div>
            <strong className="panel-title">Outbound – Download</strong>
            <p className="muted" style={{ margin: '0.25rem 0 0' }}>
              Dateien aus dem Public-SFTP-Ordner <code>outbound/</code>
            </p>
          </div>
          <button className="btn" type="button" onClick={refresh} disabled={busy || Boolean(downloading)}>
            Aktualisieren
          </button>
        </div>
        {renderTable(outboundFiles, 'Keine Dateien im Outbound.')}
      </div>

      <div className="panel">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: '0.75rem' }}>
          <div>
            <strong className="panel-title">Inbound</strong>
            <p className="muted" style={{ margin: '0.25rem 0 0' }}>
              Hochgeladene Dateien unter <code>inbound/</code>
            </p>
          </div>
        </div>
        {renderTable(inboundFiles, 'Noch keine Dateien im Inbound.')}
      </div>
    </AppShell>
  );
}
