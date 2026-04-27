import React, { useEffect, useState } from "react";
import { subscribeNotice } from "@/src/utils/notice-bus";
import { AppNoticeModal } from "@/components/ui/AppNoticeModal";

/**
 * Montado em `index.tsx` junto ao App para que `publishNotice` / erros funcionem em qualquer ecrã.
 */
export const NoticeHost: React.FC = () => {
  const [notice, setNotice] = useState<{
    title?: string;
    message: string;
  } | null>(null);

  useEffect(() => subscribeNotice(setNotice), []);

  return (
    <AppNoticeModal
      open={notice !== null}
      title={notice?.title}
      message={notice?.message ?? ""}
      onClose={() => setNotice(null)}
    />
  );
};
