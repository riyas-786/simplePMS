import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { User, UserCreateInput, UserUpdateInput } from '../../core/models';
import { Page, cleanParams } from '../../core/paging';

export type UserListParams = {
  page: number;
  limit: number;
  search?: string;
  role?: string;
  isActive?: string; // 'true' | 'false' | '' (everyone)
};

@Injectable({ providedIn: 'root' })
export class UsersService {
  private readonly http = inject(HttpClient);

  list(params: UserListParams): Observable<Page<User>> {
    return this.http.get<Page<User>>('/api/users', { params: cleanParams(params) });
  }

  create(input: UserCreateInput): Observable<User> {
    return this.http.post<User>('/api/users', input);
  }

  update(id: string, patch: UserUpdateInput): Observable<User> {
    return this.http.patch<User>(`/api/users/${id}`, patch);
  }

  // Switching a login off signs that person out everywhere. They keep their history.
  switchOff(id: string): Observable<User> {
    return this.update(id, { isActive: false });
  }

  switchOn(id: string): Observable<User> {
    return this.update(id, { isActive: true });
  }

  // Sets a new password; the server signs the person out of every device.
  setPassword(id: string, password: string): Observable<User> {
    return this.update(id, { password });
  }
}
