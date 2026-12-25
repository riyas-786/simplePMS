import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '../../core/auth.service';
import { homeFor } from '../../core/nav';

// Stands in for sections whose screens are not built yet. `heading` arrives from the route's data.
@Component({
  selector: 'app-placeholder',
  imports: [RouterLink, MatCardModule, MatIconModule, MatButtonModule],
  template: `
    <mat-card appearance="outlined" class="box">
      <mat-card-content>
        <mat-icon class="icon">construction</mat-icon>
        <h1>{{ heading() }}</h1>
        <p>This screen hasn't been built yet. The API for it is ready.</p>
        <a mat-stroked-button [routerLink]="home()">Back to start</a>
      </mat-card-content>
    </mat-card>
  `,
  styles: `
    .box {
      max-width: 480px;
      margin: 48px auto;
      text-align: center;
    }
    .icon {
      font-size: 40px;
      width: 40px;
      height: 40px;
      color: var(--mat-sys-on-surface-variant, rgba(0, 0, 0, 0.6));
    }
    h1 {
      margin: 12px 0 4px;
    }
    p {
      margin: 0 0 20px;
      color: var(--mat-sys-on-surface-variant, rgba(0, 0, 0, 0.6));
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Placeholder {
  private readonly auth = inject(AuthService);
  readonly heading = input('This section');
  protected readonly home = computed(() => homeFor(this.auth.role()));
}
