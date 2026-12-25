import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, firstValueFrom } from 'rxjs';
import { messageFrom } from '../../core/errors';
import { Attachment, AttachmentList, AttachmentOwner } from '../../core/models';

@Injectable({ providedIn: 'root' })
export class AttachmentsService {
  private readonly http = inject(HttpClient);

  list(ownerType: AttachmentOwner, owner: string): Observable<AttachmentList> {
    return this.http.get<AttachmentList>('/api/attachments', { params: { ownerType, owner } });
  }

  // The file travels as the body of the request; its name goes in the address.
  upload(file: File, ownerType: AttachmentOwner, owner: string): Observable<Attachment> {
    return this.http.post<Attachment>('/api/attachments', file, {
      params: { ownerType, owner, name: file.name },
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
    });
  }

  // Pictures and PDFs need the sign-in, so they are fetched as data rather than linked to.
  file(id: string): Observable<Blob> {
    return this.http.get(`/api/attachments/${id}/file`, { responseType: 'blob' });
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(`/api/attachments/${id}`);
  }

  // Sends files one after another (so a slow connection is not flooded). Returns what went wrong, per file.
  async uploadAll(files: readonly File[], ownerType: AttachmentOwner, owner: string): Promise<{ sent: number; problems: string[] }> {
    let sent = 0;
    const problems: string[] = [];
    for (const file of files) {
      try {
        await firstValueFrom(this.upload(file, ownerType, owner));
        sent += 1;
      } catch (err) {
        problems.push(`${file.name}: ${messageFrom(err)}`);
      }
    }
    return { sent, problems };
  }
}
