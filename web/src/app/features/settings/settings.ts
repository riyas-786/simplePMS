import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, NonNullableFormBuilder, ReactiveFormsModule, ValidationErrors, ValidatorFn, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSnackBar } from '@angular/material/snack-bar';
import { messageFrom } from '../../core/errors';
import { currencyFormatter } from '../../core/format';
import { AppSettings, MailStatus } from '../../core/models';
import { SettingsService } from '../../core/settings.service';
import {
  GRACE_DAYS_MAX,
  COUNTRY_CODE_RE,
  NOTE_MAX,
  REMIND_DAYS_MAX,
  LEAD_DAYS_MAX,
  SettingsFormValue,
  currencyOptions,
  formFrom,
  hasAtMostTwoDecimals,
  hasChanges,
  isWholeNumber,
  lateFeeSummary,
  lateFeeTooHigh,
  patchFrom,
  reminderSummary,
} from './settings-form';
import { Backups } from './backups';
import { RemindersApi } from './reminders.service';
import { AppSettingsApi } from './settings.service';

const whole: ValidatorFn = (c) => (typeof c.value === 'number' && !isWholeNumber(c.value) ? { whole: true } : null);
const cents: ValidatorFn = (c) => (typeof c.value === 'number' && !hasAtMostTwoDecimals(c.value) ? { decimals: true } : null);

// A percentage late fee cannot be above 100. Checked on the whole group because it depends on two boxes.
const percentLimit: ValidatorFn = (group: AbstractControl): ValidationErrors | null => {
  const mode = group.get('lateFeeMode')?.value;
  const value = group.get('lateFeeValue')?.value;
  const enabled = group.get('lateFeeEnabled')?.value;
  return enabled && lateFeeTooHigh(mode, typeof value === 'number' ? value : null) ? { percentTooHigh: true } : null;
};

@Component({
  selector: 'app-settings',
  imports: [
    ReactiveFormsModule,
    MatCardModule,
    Backups,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSlideToggleModule,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    MatProgressSpinnerModule,
  ],
  templateUrl: './settings.html',
  styleUrl: './settings.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Settings {
  private readonly api = inject(AppSettingsApi);
  private readonly shared = inject(SettingsService);
  private readonly snack = inject(MatSnackBar);
  private readonly reminders = inject(RemindersApi);

  protected readonly leadMax = LEAD_DAYS_MAX;
  protected readonly graceMax = GRACE_DAYS_MAX;
  protected readonly remindMax = REMIND_DAYS_MAX;
  protected readonly noteMax = NOTE_MAX;

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly saveError = signal<string | null>(null);
  protected readonly currencies = signal<{ code: string; label: string }[]>([]);
  private readonly saved = signal<AppSettings | null>(null);
  protected readonly updatedAt = computed(() => this.saved()?.updatedAt ?? null);

  protected readonly form = inject(NonNullableFormBuilder).group(
    {
      companyName: ['', [Validators.required, Validators.maxLength(150)]],
      currency: ['', [Validators.required, Validators.pattern(/^[A-Za-z]{3}$/)]],
      invoiceLeadDays: [15 as number | null, [Validators.required, Validators.min(0), Validators.max(LEAD_DAYS_MAX), whole]],
      lateFeeEnabled: [false],
      lateFeeMode: ['flat' as 'flat' | 'percent'],
      lateFeeValue: [0 as number | null, [Validators.required, Validators.min(0), cents]],
      lateFeeGraceDays: [5 as number | null, [Validators.required, Validators.min(0), Validators.max(GRACE_DAYS_MAX), whole]],
      remindersEnabled: [false],
      remindersDaysBefore: [3 as number | null, [Validators.required, Validators.min(0), Validators.max(REMIND_DAYS_MAX), whole]],
      remindersOverdue: [true],
      remindersEveryDays: [7 as number | null, [Validators.required, Validators.min(1), Validators.max(REMIND_DAYS_MAX), whole]],
      paymentNote: ['', Validators.maxLength(NOTE_MAX)],
      whatsappCountryCode: ['', Validators.pattern(COUNTRY_CODE_RE)],
    },
    { validators: percentLimit },
  );

  private readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });
  protected readonly lateFeeOn = computed(() => this.value().lateFeeEnabled === true);
  protected readonly percent = computed(() => this.value().lateFeeMode === 'percent');
  protected readonly remindersOn = computed(() => this.value().remindersEnabled === true);
  protected readonly overdueOn = computed(() => this.value().remindersOverdue === true);

  private readonly money = computed(() => currencyFormatter(this.shared.currency(), { maxDecimals: 2 }));
  protected readonly summary = computed(() => {
    const v = this.value();
    const form: SettingsFormValue = {
      companyName: v.companyName ?? '',
      currency: v.currency ?? '',
      invoiceLeadDays: v.invoiceLeadDays ?? null,
      lateFeeEnabled: v.lateFeeEnabled ?? false,
      lateFeeMode: v.lateFeeMode ?? 'flat',
      lateFeeValue: v.lateFeeValue ?? null,
      lateFeeGraceDays: v.lateFeeGraceDays ?? null,
      remindersEnabled: v.remindersEnabled ?? false,
      remindersDaysBefore: v.remindersDaysBefore ?? null,
      remindersOverdue: v.remindersOverdue ?? true,
      remindersEveryDays: v.remindersEveryDays ?? null,
      paymentNote: v.paymentNote ?? '',
      whatsappCountryCode: v.whatsappCountryCode ?? '',
    };
    return lateFeeSummary(form, (n) => this.money()(n));
  });
  protected readonly reminderText = computed(() => {
    const v = this.value();
    return reminderSummary({
      companyName: '',
      currency: '',
      invoiceLeadDays: null,
      lateFeeEnabled: false,
      lateFeeMode: 'flat',
      lateFeeValue: null,
      lateFeeGraceDays: null,
      remindersEnabled: v.remindersEnabled ?? false,
      remindersDaysBefore: v.remindersDaysBefore ?? null,
      remindersOverdue: v.remindersOverdue ?? true,
      remindersEveryDays: v.remindersEveryDays ?? null,
      paymentNote: '',
      whatsappCountryCode: '',
    });
  });

  // Email: is this computer set up to send it, and buttons to try it.
  protected readonly mail = signal<MailStatus | null>(null);
  protected readonly mailBusy = signal<'test' | 'run' | null>(null);
  protected readonly mailMessage = signal<{ ok: boolean; text: string } | null>(null);

  protected readonly changed = computed(() => {
    const before = this.saved();
    if (!before) return false;
    this.value(); // recompute on every edit
    return hasChanges(patchFrom(before, this.form.getRawValue()));
  });

  constructor() {
    this.shared.load();
    this.load();
    this.loadMail();
  }

  private loadMail(): void {
    this.reminders.status().subscribe({ next: (m) => this.mail.set(m), error: () => this.mail.set(null) });
  }

  protected sendTest(): void {
    if (this.mailBusy()) return;
    this.mailBusy.set('test');
    this.mailMessage.set(null);
    this.reminders.test().subscribe({
      next: (r) => {
        this.mailBusy.set(null);
        this.mailMessage.set({ ok: true, text: `A test email was sent to ${r.to}. Check that inbox (and the spam folder).` });
      },
      error: (err: unknown) => {
        this.mailBusy.set(null);
        this.mailMessage.set({ ok: false, text: messageFrom(err) });
      },
    });
  }

  protected sendNow(): void {
    if (this.mailBusy()) return;
    this.mailBusy.set('run');
    this.mailMessage.set(null);
    this.reminders.run().subscribe({
      next: (r) => {
        this.mailBusy.set(null);
        const parts = [`${r.sent} sent`];
        if (r.skippedNoEmail) parts.push(`${r.skippedNoEmail} skipped because the tenant has no email address`);
        if (r.failed) parts.push(`${r.failed} failed${r.errors[0] ? ` (${r.errors[0]})` : ''}`);
        const text = r.off ? 'Nothing was sent: reminders are switched off, or email is not set up on this computer.' : `Reminders checked: ${parts.join(', ')}.`;
        this.mailMessage.set({ ok: !r.off && r.failed === 0, text });
      },
      error: (err: unknown) => {
        this.mailBusy.set(null);
        this.mailMessage.set({ ok: false, text: messageFrom(err) });
      },
    });
  }

  protected load(): void {
    this.loading.set(true);
    this.loadError.set(null);
    this.api.get().subscribe({
      next: (s) => {
        this.fill(s);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.loadError.set(messageFrom(err));
        this.loading.set(false);
      },
    });
  }

  private fill(s: AppSettings): void {
    this.saved.set(s);
    this.currencies.set(currencyOptions(s.currency));
    this.form.reset(formFrom(s));
  }

  protected discard(): void {
    const s = this.saved();
    if (s) this.form.reset(formFrom(s));
    this.saveError.set(null);
  }

  protected save(): void {
    const before = this.saved();
    if (this.saving() || !before) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const patch = patchFrom(before, this.form.getRawValue());
    if (!hasChanges(patch)) return;

    this.saving.set(true);
    this.saveError.set(null);
    this.api.save(patch).subscribe({
      next: (s) => {
        this.fill(s);
        this.shared.apply({ companyName: s.companyName, currency: s.currency }); // other screens update at once
        this.loadMail();
        this.snack.open('Settings saved.', 'OK', { duration: 4000 });
        this.saving.set(false);
      },
      error: (err: unknown) => {
        this.saveError.set(messageFrom(err));
        this.saving.set(false);
      },
    });
  }
}
