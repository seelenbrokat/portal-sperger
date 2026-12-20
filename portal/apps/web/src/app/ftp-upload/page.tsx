'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { api, getToken } from '@/lib/api';

type Limits = { maxBytes: number; maxGb: number; chunkSize: number; target: string };
type ListedFile = { fileName: string; sizeBytes: number; modifiedAt: string };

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

  const refresh = useCallback(() => {
    api<ListedFile[]>('/public-files')
      .then(setFiles)
      .catch(() => setFiles([]));
  }, []);

  useEffect(() => {
    api<Limits>('/public-files/limits')
      .then(setLimits)
      .catch(() => setLimits({ maxBytes: 20 * 1024 ** 3, maxGb: 20, chunkSize: 8 * 1024 ** 2, target: 'inbound/' }));
    refresh();
  }, [refresh]);

  const maxLabel = useMemo(() => (limits ? `${limits.maxGb} GB` : '20 GB'), [limits]);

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

  return (
    <AppShell title="FTP Upload">
      <div className="panel" style={{ marginBottom: '1.25rem' }}>
        <strong className="panel-title">Dateien hochladen</strong>
        <p className="muted" style={{ marginTop: 4 }}>
          Bis {maxLabel} direkt hier hochladen. Die Dateien landen unter dem Public-SFTP-Ordner{' '}
          <code>inbound/</code> (Zugang <code>sppublic</code>).
        </p>
        <div className="row" style={{ gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center', marginTop: '1rem' }}>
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

      <div className="panel">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: '0.75rem' }}>
          <strong className="panel-title">Bereits im Inbound</strong>
          <button className="btn" type="button" onClick={refresh} disabled={busy}>
            Aktualisieren
          </button>
        </div>
        {files.length === 0 ? (
          <p className="muted">Noch keine Dateien.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Datei</th>
                <th>Größe</th>
                <th>Geändert</th>
              </tr>
            </thead>
            <tbody>
              {files.map((f) => (
                <tr key={f.fileName}>
                  <td>{f.fileName}</td>
                  <td>{formatBytes(f.sizeBytes)}</td>
                  <td>{new Date(f.modifiedAt).toLocaleString('de-AT')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </AppShell>
  );
}
