export interface LabelDraft {
  name: string;
  color: string;
}

export interface CatalogLabel extends LabelDraft {
  id: string;
  ownerId: string;
}

export interface Label extends CatalogLabel {
  mine: boolean;
}
