import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { MailStatus, ReminderRun } from '../../core/models';

@Injectable({ providedIn: 'root' })
export class RemindersApi {
  private readonly http = inject(HttpClient);

  status(): Observable<MailStatus> {
    return this.http.get<MailStatus>('/api/reminders/status');
  }

  // With no address the server uses the signed-in person's own email.
  test(to?: string): Observable<{ ok: boolean; to: string }> {
    return this.http.post<{ ok: boolean; to: string }>('/api/reminders/test', to ? { to } : {});
  }

  run(): Observable<ReminderRun> {
    return this.http.post<ReminderRun>('/api/reminders/run', {});
  }
}
