export type ListNoticesInput = {
  limit: number;
  offset: number;
  search?: string | undefined;
};

export type CreateNoticeInput = {
  label: string;
  text: string;
  priority: number;
  createdByActorId: string;
};

export type NoticePatch = {
  label?: string | undefined;
  text?: string | undefined;
  priority?: number | undefined;
};

export type SendAlertInput = {
  text: string;
  createdByActorId: string;
};
