import type { CatalogLabel, LabelDraft } from '../domain/label';

export abstract class LabelReader {
  abstract labels(): Promise<CatalogLabel[]>;
}

export abstract class LabelWriter {
  abstract createLabel(data: LabelDraft): Promise<{ id: string }>;
  abstract updateLabel(id: string, data: LabelDraft): Promise<void>;
}
