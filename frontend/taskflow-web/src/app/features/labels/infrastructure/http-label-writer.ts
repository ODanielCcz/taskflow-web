import { inject, Injectable } from '@angular/core';
import { ApiClient } from '@core/http/api-client';
import type { LabelWriter } from '../application/labels';
import type { LabelDraft } from '../domain/label';

@Injectable()
export class HttpLabelWriter implements LabelWriter {
  private readonly api = inject(ApiClient);

  createLabel(data: LabelDraft) {
    return this.api.request<{ id: string }>('POST', 'tags', data);
  }
  updateLabel(id: string, data: LabelDraft) {
    return this.api.request('PUT', 'tags/' + id, data);
  }
}
