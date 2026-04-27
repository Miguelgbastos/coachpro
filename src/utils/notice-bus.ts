/**
 * Canal imperativo para modais de aviso/erro sem acoplar hooks em utilitários.
 */

export type NoticePayload = {
  title?: string;
  message: string;
};

type NoticeHandler = (payload: NoticePayload) => void;

let handler: NoticeHandler | null = null;

export const subscribeNotice = (fn: NoticeHandler): (() => void) => {
  handler = fn;
  return () => {
    handler = null;
  };
};

export const publishNotice = (payload: NoticePayload): void => {
  handler?.(payload);
};
