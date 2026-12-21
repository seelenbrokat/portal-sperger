import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  readFileSync,
  ReadStream,
} from 'fs';
import { basename, join, resolve } from 'path';
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { AuthUser } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';

const MAX_BYTES = 20 * 1024 * 1024 * 1024; // 20 GB
const CHUNK_SIZE = 8 * 1024 * 1024; // 8 MB
const MAX_NAME_LEN = 180;
const DOWNLOAD_PURPOSE = 'public-dl';
const DOWNLOAD_TTL_SEC = 10 * 60;

export type PublicFolder = 'inbound' | 'outbound';

export type ListedPublicFile = {
  folder: PublicFolder;
  fileName: string;
  sizeBytes: number;
  modifiedAt: string;
};

type UploadMeta = {
  id: string;
  fileName: string;
  safeName: string;
  size: number;
  chunkSize: number;
  totalChunks: number;
  contentType?: string;
  createdBy: string;
  organizationId: string;
  createdAt: string;
  received: number[];
};

@Injectable()
export class PublicFilesService {
  private readonly publicBaseDir: string;
  private readonly inboundDir: string;
  private readonly outboundDir: string;
  private readonly stagingDir: string;

  constructor(
    private config: ConfigService,
    private audit: AuditService,
  ) {
    const sftpBase =
      this.config.get('SFTP_OUTBOUND_DIR')?.replace(/\/outbound\/?$/, '') ||
      this.config.get('SFTP_INBOUND_DIR')?.replace(/\/inbound\/?$/, '') ||
      join(process.cwd(), '../../data/sftp');
    this.publicBaseDir = join(sftpBase, 'public');
    this.inboundDir = join(this.publicBaseDir, 'inbound');
    this.outboundDir = join(this.publicBaseDir, 'outbound');
    // Staging außerhalb des sppublic-Jails, damit Chunks nicht per SFTP sichtbar sind
    this.stagingDir = join(sftpBase, 'state', 'public-uploads');
    for (const dir of [
      this.publicBaseDir,
      this.inboundDir,
      this.outboundDir,
      this.stagingDir,
    ]) {
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    }
  }

  limits() {
    return {
      maxBytes: MAX_BYTES,
      maxGb: 20,
      chunkSize: CHUNK_SIZE,
      target: 'inbound/',
    };
  }

  listInbound() {
    return this.listFolder('inbound');
  }

  listAll(): ListedPublicFile[] {
    return [...this.listFolder('outbound'), ...this.listFolder('inbound')].sort((a, b) =>
      String(b.modifiedAt).localeCompare(String(a.modifiedAt)),
    );
  }

  listFolder(folder: PublicFolder): ListedPublicFile[] {
    const dir = this.folderDir(folder);
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((name) => !name.startsWith('.') && name !== 'processed')
      .map((name) => {
        const full = join(dir, name);
        const st = statSync(full);
        if (!st.isFile()) return null;
        return {
          folder,
          fileName: name,
          sizeBytes: st.size,
          modifiedAt: st.mtime.toISOString(),
        } satisfies ListedPublicFile;
      })
      .filter((row): row is ListedPublicFile => Boolean(row))
      .sort((a, b) => String(b.modifiedAt).localeCompare(String(a.modifiedAt)));
  }

  createDownloadLink(user: AuthUser, folder: string, fileName: string) {
    const resolvedFolder = this.assertFolder(folder);
    const safeName = this.assertSafeName(fileName);
    const full = this.resolveInFolder(resolvedFolder, safeName);
    if (!existsSync(full) || !statSync(full).isFile()) {
      throw new NotFoundException('Datei nicht gefunden');
    }
    const token = this.signDownloadToken(resolvedFolder, safeName);
    const path = `/public-files/${resolvedFolder}/${encodeURIComponent(safeName)}/download?t=${encodeURIComponent(token)}`;
    void this.audit.log(user.id, 'public_files.download_link', 'PublicFile', safeName, {
      folder: resolvedFolder,
      fileName: safeName,
    });
    return { path, expiresInSec: DOWNLOAD_TTL_SEC, folder: resolvedFolder, fileName: safeName };
  }

  openDownload(
    user: AuthUser | null,
    folder: string,
    fileName: string,
    token?: string,
  ): { fileName: string; sizeBytes: number; stream: ReadStream; folder: PublicFolder } {
    const resolvedFolder = this.assertFolder(folder);
    const safeName = this.assertSafeName(fileName);

    if (token?.trim()) {
      const verified = this.verifyDownloadToken(token.trim());
      if (!verified || verified.folder !== resolvedFolder || verified.fileName !== safeName) {
        throw new BadRequestException('Download-Link ungültig oder abgelaufen');
      }
    } else if (!user) {
      throw new BadRequestException('Nicht angemeldet');
    }

    const full = this.resolveInFolder(resolvedFolder, safeName);
    if (!existsSync(full)) throw new NotFoundException('Datei nicht gefunden');
    const st = statSync(full);
    if (!st.isFile()) throw new NotFoundException('Datei nicht gefunden');

    if (user) {
      void this.audit.log(user.id, 'public_files.download', 'PublicFile', safeName, {
        folder: resolvedFolder,
        fileName: safeName,
        sizeBytes: st.size,
      });
    }

    return {
      folder: resolvedFolder,
      fileName: safeName,
      sizeBytes: st.size,
      stream: createReadStream(full),
    };
  }

  private jwtSecret() {
    return (
      this.config.get<string>('JWT_SECRET') ||
      this.config.get<string>('AUTH_JWT_SECRET') ||
      'sperger-dev-secret'
    );
  }

  private signDownloadToken(folder: PublicFolder, fileName: string) {
    const payload = {
      p: DOWNLOAD_PURPOSE,
      f: folder,
      n: fileName,
      e: Math.floor(Date.now() / 1000) + DOWNLOAD_TTL_SEC,
    };
    const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = createHmac('sha256', this.jwtSecret()).update(body).digest('base64url');
    return `${body}.${sig}`;
  }

  private verifyDownloadToken(token: string): { folder: PublicFolder; fileName: string } | null {
    const parts = String(token || '').split('.');
    if (parts.length !== 2) return null;
    const [body, sig] = parts;
    if (!body || !sig) return null;
    const expected = createHmac('sha256', this.jwtSecret()).update(body).digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) return null;
    try {
      const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
        p?: string;
        f?: string;
        n?: string;
        e?: number;
      };
      if (payload?.p !== DOWNLOAD_PURPOSE || !payload.f || !payload.n || typeof payload.e !== 'number') {
        return null;
      }
      if (payload.e < Math.floor(Date.now() / 1000)) return null;
      if (payload.f !== 'inbound' && payload.f !== 'outbound') return null;
      return { folder: payload.f, fileName: payload.n };
    } catch {
      return null;
    }
  }

  private folderDir(folder: PublicFolder) {
    return folder === 'outbound' ? this.outboundDir : this.inboundDir;
  }

  private assertFolder(folder: string): PublicFolder {
    if (folder === 'inbound' || folder === 'outbound') return folder;
    throw new BadRequestException('Ungültiger Ordner');
  }

  private assertSafeName(fileName: string) {
    const base = basename(String(fileName || '').trim());
    if (!base || base === '.' || base === '..' || base.includes('\0')) {
      throw new BadRequestException('Ungültiger Dateiname');
    }
    if (base !== fileName.trim()) {
      throw new BadRequestException('Ungültiger Dateiname');
    }
    return base;
  }

  private resolveInFolder(folder: PublicFolder, fileName: string) {
    const dir = this.folderDir(folder);
    const full = resolve(dir, fileName);
    if (!full.startsWith(resolve(dir) + '/') && full !== resolve(dir)) {
      throw new BadRequestException('Ungültiger Pfad');
    }
    return full;
  }

  initUpload(
    user: AuthUser,
    data: { fileName: string; size: number; contentType?: string },
  ) {
    const fileName = String(data.fileName || '').trim();
    const size = Number(data.size);
    if (!fileName) throw new BadRequestException('Dateiname fehlt');
    if (!Number.isFinite(size) || size <= 0) {
      throw new BadRequestException('Ungültige Dateigröße');
    }
    if (size > MAX_BYTES) {
      throw new BadRequestException('Datei zu groß (max. 20 GB)');
    }

    const safeName = this.safeFileName(fileName);
    const id = randomUUID();
    const totalChunks = Math.ceil(size / CHUNK_SIZE);
    const staging = join(this.stagingDir, id);
    mkdirSync(staging, { recursive: true });

    const meta: UploadMeta = {
      id,
      fileName,
      safeName,
      size,
      chunkSize: CHUNK_SIZE,
      totalChunks,
      contentType: data.contentType,
      createdBy: user.id,
      organizationId: user.organizationId,
      createdAt: new Date().toISOString(),
      received: [],
    };
    this.writeMeta(staging, meta);

    return {
      uploadId: id,
      fileName,
      safeName,
      size,
      chunkSize: CHUNK_SIZE,
      totalChunks,
    };
  }

  async saveChunk(
    user: AuthUser,
    uploadId: string,
    index: number,
    file?: Express.Multer.File,
  ) {
    const meta = this.readMeta(uploadId);
    this.assertOwner(meta, user);
    if (!Number.isInteger(index) || index < 0 || index >= meta.totalChunks) {
      throw new BadRequestException('Ungültiger Chunk-Index');
    }
    if (!file?.buffer?.length && !file?.path) {
      throw new BadRequestException('Chunk fehlt');
    }
    if ((file.size || file.buffer?.length || 0) > CHUNK_SIZE + 1024) {
      throw new BadRequestException('Chunk zu groß');
    }

    const staging = join(this.stagingDir, uploadId);
    const partPath = join(staging, `${String(index).padStart(6, '0')}.part`);
    if (file.path && existsSync(file.path)) {
      renameSync(file.path, partPath);
    } else {
      writeFileSync(partPath, file.buffer);
    }

    if (!meta.received.includes(index)) {
      meta.received.push(index);
      meta.received.sort((a, b) => a - b);
      this.writeMeta(staging, meta);
    }

    return {
      uploadId,
      index,
      received: meta.received.length,
      totalChunks: meta.totalChunks,
    };
  }

  async complete(user: AuthUser, uploadId: string) {
    const meta = this.readMeta(uploadId);
    this.assertOwner(meta, user);
    if (meta.received.length !== meta.totalChunks) {
      throw new BadRequestException(
        `Upload unvollständig (${meta.received.length}/${meta.totalChunks} Chunks)`,
      );
    }

    const staging = join(this.stagingDir, uploadId);
    if (!existsSync(this.inboundDir)) mkdirSync(this.inboundDir, { recursive: true });

    const finalName = this.uniqueInboundName(meta.safeName);
    const finalPath = join(this.inboundDir, finalName);
    const tmpPath = join(staging, 'assembled.tmp');

    await new Promise<void>((resolve, reject) => {
      const ws = createWriteStream(tmpPath);
      let i = 0;
      const next = () => {
        if (i >= meta.totalChunks) {
          ws.end();
          return;
        }
        const partPath = join(staging, `${String(i).padStart(6, '0')}.part`);
        if (!existsSync(partPath)) {
          ws.destroy();
          reject(new BadRequestException(`Chunk ${i} fehlt`));
          return;
        }
        const rs = createReadStream(partPath);
        rs.on('error', reject);
        rs.on('end', () => {
          i += 1;
          next();
        });
        rs.pipe(ws, { end: false });
      };
      ws.on('finish', () => resolve());
      ws.on('error', reject);
      next();
    });

    const assembled = statSync(tmpPath).size;
    if (assembled !== meta.size) {
      throw new BadRequestException(
        `Größe stimmt nicht (erwartet ${meta.size}, erhalten ${assembled})`,
      );
    }

    renameSync(tmpPath, finalPath);
    rmSync(staging, { recursive: true, force: true });

    await this.audit.log(user.id, 'public_files.upload', 'PublicFile', finalName, {
      fileName: finalName,
      originalName: meta.fileName,
      sizeBytes: meta.size,
      uploadId,
    });

    return {
      fileName: finalName,
      sizeBytes: meta.size,
      path: `inbound/${finalName}`,
    };
  }

  status(user: AuthUser, uploadId: string) {
    const meta = this.readMeta(uploadId);
    this.assertOwner(meta, user);
    return {
      uploadId,
      fileName: meta.fileName,
      size: meta.size,
      chunkSize: meta.chunkSize,
      totalChunks: meta.totalChunks,
      received: meta.received,
      complete: meta.received.length === meta.totalChunks,
    };
  }

  private assertOwner(meta: UploadMeta, user: AuthUser) {
    if (meta.organizationId !== user.organizationId) {
      throw new NotFoundException('Upload nicht gefunden');
    }
    if (meta.createdBy !== user.id && user.role !== 'ORG_ADMIN') {
      throw new NotFoundException('Upload nicht gefunden');
    }
  }

  private metaPath(uploadId: string) {
    return join(this.stagingDir, uploadId, 'meta.json');
  }

  private readMeta(uploadId: string): UploadMeta {
    const path = this.metaPath(uploadId);
    if (!existsSync(path)) throw new NotFoundException('Upload nicht gefunden');
    return JSON.parse(readFileSync(path, 'utf8')) as UploadMeta;
  }

  private writeMeta(staging: string, meta: UploadMeta) {
    writeFileSync(join(staging, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');
  }

  private safeFileName(name: string) {
    const base = name.split(/[/\\]/).pop() || 'upload.bin';
    const cleaned = base.replace(/[^\w.\-()+ äöüÄÖÜß]+/gi, '_').trim();
    const cut = cleaned.slice(0, MAX_NAME_LEN) || `upload-${Date.now()}.bin`;
    if (cut === '.' || cut === '..') return `upload-${Date.now()}.bin`;
    return cut;
  }

  private uniqueInboundName(safeName: string) {
    let candidate = safeName;
    let i = 1;
    while (existsSync(join(this.inboundDir, candidate))) {
      const dot = safeName.lastIndexOf('.');
      if (dot > 0) {
        candidate = `${safeName.slice(0, dot)}_${i}${safeName.slice(dot)}`;
      } else {
        candidate = `${safeName}_${i}`;
      }
      i += 1;
    }
    return candidate;
  }
}
