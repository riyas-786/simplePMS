import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { Subject, catchError, debounceTime, distinctUntilChanged, filter, of, switchMap, tap } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { messageFrom } from '../../core/errors';
import { formatDate } from '../../core/format';
import { User } from '../../core/models';
import { confirm } from '../../shared/confirm-dialog';
import { PasswordDialog, PasswordDialogData } from './password-dialog';
import { UserDialog, UserDialogData } from './user-dialog';
import { ROLE_FILTERS, STATUS_FILTERS, canSwitchOff, canSwitchOn, isSelf, roleLabel } from './users-form';
import { UsersService } from './users.service';

@Component({
  selector: 'app-users',
  imports: [
    ReactiveFormsModule,
    MatTableModule,
    MatPaginatorModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatProgressBarModule,
  ],
  templateUrl: './users.html',
  styleUrl: './users.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Users {
  private readonly api = inject(UsersService);
  private readonly auth = inject(AuthService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly columns = ['who', 'role', 'phone', 'status', 'actions'];
  protected readonly roles = ROLE_FILTERS;
  protected readonly statuses = STATUS_FILTERS;
  protected readonly roleLabel = roleLabel;
  protected readonly formatDate = formatDate;
  protected readonly isMe = (u: User): boolean => isSelf(u, this.auth.user());
  protected readonly canSwitchOff = (u: User): boolean => canSwitchOff(u, this.auth.user());
  protected readonly canSwitchOn = canSwitchOn;

  protected readonly search = new FormControl('', { nonNullable: true });
  private readonly searchText = signal('');
  protected readonly role = signal('');
  protected readonly status = signal('true');
  protected readonly pageIndex = signal(0);
  protected readonly pageSize = signal(10);

  protected readonly rows = signal<User[]>([]);
  protected readonly total = signal(0);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  // A password that was just set, shown once so it can be passed on.
  protected readonly newPassword = signal<{ name: string; password: string } | null>(null);

  protected readonly hasFilters = computed(
    () => this.role() !== '' || this.status() !== 'true' || this.searchText() !== '',
  );

  private readonly refresh$ = new Subject<void>();

  constructor() {
    // switchMap drops the answer to an older request if a newer one was made meanwhile.
    this.refresh$
      .pipe(
        tap(() => {
          this.loading.set(true);
          this.error.set(null);
        }),
        switchMap(() =>
          this.api
            .list({
              page: this.pageIndex() + 1,
              limit: this.pageSize(),
              search: this.searchText(),
              role: this.role(),
              isActive: this.status(),
            })
            .pipe(
              catchError((err: unknown) => {
                this.error.set(messageFrom(err));
                return of(null);
              }),
            ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((res) => {
        if (!res) {
          this.loading.set(false);
          return;
        }
        if (res.data.length === 0 && res.meta.total > 0 && this.pageIndex() > 0) {
          this.pageIndex.set(Math.max(0, Math.ceil(res.meta.total / this.pageSize()) - 1));
          this.refresh$.next();
          return;
        }
        this.rows.set(res.data);
        this.total.set(res.meta.total);
        this.loading.set(false);
      });

    this.search.valueChanges
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((text) => {
        this.searchText.set(text.trim());
        this.pageIndex.set(0);
        this.reload();
      });

    this.reload();
  }

  protected reload(): void {
    this.refresh$.next();
  }

  protected onRole(value: string): void {
    this.role.set(value);
    this.pageIndex.set(0);
    this.reload();
  }

  protected onStatus(value: string): void {
    this.status.set(value);
    this.pageIndex.set(0);
    this.reload();
  }

  protected onPage(event: PageEvent): void {
    this.pageIndex.set(event.pageIndex);
    this.pageSize.set(event.pageSize);
    this.reload();
  }

  protected clearFilters(): void {
    this.search.setValue('', { emitEvent: false });
    this.searchText.set('');
    this.role.set('');
    this.status.set('true');
    this.pageIndex.set(0);
    this.reload();
  }

  private openForm(user: User | null) {
    return this.dialog
      .open<UserDialog, UserDialogData, User>(UserDialog, {
        data: { user, meId: this.auth.user()?.id ?? null },
        width: '640px',
        maxWidth: '95vw',
        autoFocus: 'first-tabbable',
      })
      .afterClosed()
      .pipe(filter((u): u is User => !!u), takeUntilDestroyed(this.destroyRef));
  }

  protected add(): void {
    this.openForm(null).subscribe((u) => {
      this.snack.open(`Login created for ${u.name}.`, 'OK', { duration: 5000 });
      this.reload();
    });
  }

  protected edit(user: User): void {
    this.openForm(user).subscribe(() => {
      this.snack.open('Saved.', 'OK', { duration: 4000 });
      this.reload();
    });
  }

  protected resetPassword(user: User): void {
    this.dialog
      .open<PasswordDialog, PasswordDialogData, string>(PasswordDialog, {
        data: { user },
        width: '560px',
        maxWidth: '95vw',
        autoFocus: 'first-tabbable',
      })
      .afterClosed()
      .pipe(filter((p): p is string => !!p), takeUntilDestroyed(this.destroyRef))
      .subscribe((password) => this.newPassword.set({ name: user.name, password }));
  }

  protected switchOff(user: User): void {
    confirm(this.dialog, {
      title: `Switch off ${user.name}'s login?`,
      message:
        'They will be signed out everywhere and will not be able to sign in again until you switch the login back on. ' +
        'Everything they did stays in the records.',
      confirmLabel: 'Switch off',
      danger: true,
    })
      .pipe(
        filter(Boolean),
        switchMap(() => this.api.switchOff(user.id)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.snack.open(`${user.name}'s login is switched off.`, 'OK', { duration: 5000 });
          this.reload();
        },
        error: (err: unknown) => this.snack.open(messageFrom(err), 'OK', { duration: 8000 }),
      });
  }

  protected switchOn(user: User): void {
    this.api
      .switchOn(user.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.snack.open(`${user.name} can sign in again.`, 'OK', { duration: 5000 });
          this.reload();
        },
        error: (err: unknown) => this.snack.open(messageFrom(err), 'OK', { duration: 8000 }),
      });
  }

  protected dismissPassword(): void {
    this.newPassword.set(null);
  }
}
