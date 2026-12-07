import { Component, EventEmitter, Input, OnChanges, Output } from '@angular/core';
import { applyDiscount, formatBrl } from '../core/domain/money';

@Component({
  selector: 'app-price-tag',
  template: `
    <p>{{ label }}</p>
    <button type="button" (click)="picked.emit(finalCents)">Escolher</button>
  `,
})
export class PriceTag implements OnChanges {
  @Input({ required: true }) cents!: number;
  @Input() discountPercent = 0;
  @Output() picked = new EventEmitter<number>();

  finalCents = 0;
  label = '';

  ngOnChanges(): void {
    this.finalCents = applyDiscount(this.cents, this.discountPercent);
    this.label = formatBrl(this.finalCents);
  }
}
