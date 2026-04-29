type KommoNotePayload = {
  entity_id: number;
  note_type: "common";
  params: {
    text: string;
  };
};

const normalizeBearerToken = (raw: string | undefined): string | null => {
  const value = (raw || "").trim();
  if (!value) return null;
  return value.replace(/^Bearer\s+/i, "").trim() || null;
};

export const getKommoConfig = (): {
  baseUrl: string;
  bearerToken: string;
} | null => {
  const bearerToken = normalizeBearerToken(process.env.KOMMO_BEARER_TOKEN);
  if (!bearerToken) return null;

  const baseFromEnv = (process.env.KOMMO_BASE_URL || "").trim();
  if (baseFromEnv) {
    return {
      baseUrl: baseFromEnv.replace(/\/+$/, ""),
      bearerToken,
    };
  }

  const subdomain = (process.env.KOMMO_SUBDOMAIN || "").trim();
  if (!subdomain) return null;

  return {
    baseUrl: `https://${subdomain}.kommo.com`,
    bearerToken,
  };
};

export const createKommoLeadNote = async ({
  leadId,
  noteText,
}: {
  leadId: number;
  noteText: string;
}): Promise<{
  ok: boolean;
  status: number;
  data: unknown;
}> => {
  const config = getKommoConfig();
  if (!config) {
    return {
      ok: false,
      status: 503,
      data: {
        error:
          "Kommo nao configurado. Defina KOMMO_BEARER_TOKEN e KOMMO_SUBDOMAIN (ou KOMMO_BASE_URL).",
      },
    };
  }

  const body: KommoNotePayload[] = [
    {
      entity_id: leadId,
      note_type: "common",
      params: { text: noteText },
    },
  ];

  const response = await fetch(`${config.baseUrl}/api/v4/leads/notes`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.bearerToken}`,
      "Content-Type": "application/json",
      Accept: "application/hal+json, application/json",
    },
    body: JSON.stringify(body),
  });

  const raw = await response.text();
  let data: unknown = raw;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = raw;
  }

  return {
    ok: response.ok,
    status: response.status,
    data,
  };
};
