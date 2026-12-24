import { inject, Injectable } from '@angular/core';
import { ApiClient } from '@core/http/api-client';
import type { LabelReader } from '../application/labels';
import type { CatalogLabel } from '../domain/label';

@Injectable()
export class HttpLabelReader implements LabelReader {
  private readonly api = inject(ApiClient);

  labels() {
    return this.api.request<CatalogLabel[]>('GET', 'tags');
  }
}
