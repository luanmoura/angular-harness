import { Component, computed, input, output } from '@angular/core';
import { applyDiscount, formatBrl } from '../core/domain/money';

@Component({
  selector: 'app-price-tag',
  template: `
    <p>{{ label() }}</p>
    <button type="button" (click)="picked.emit(finalCents())">Escolher</button>
  `,
})
export class PriceTag {
  readonly cents = input.required<number>();
  readonly discountPercent = input(0);
  readonly picked = output<number>();

  protected readonly finalCents = computed(() =>
    applyDiscount(this.cents(), this.discountPercent()),
  );
  protected readonly label = computed(() => formatBrl(this.finalCents()));
}
