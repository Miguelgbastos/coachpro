type KommoNotePayload = {
  entity_id: number;
  note_type: "common";
  params: {
    text: string;
  };
  request_id?: string;
};

type KommoCallResult = {
  ok: boolean;
  status: number;
  data: unknown;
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

  const subdomain = (process.env.KOMMO_SUBDOMAIN || "").trim();
  if (subdomain) {
    return {
      baseUrl: `https://${subdomain}.kommo.com`,
      bearerToken,
    };
  }

  const baseFromEnv = (process.env.KOMMO_BASE_URL || "").trim();
  if (baseFromEnv) {
    return {
      baseUrl: baseFromEnv.replace(/\/+$/, ""),
      bearerToken,
    };
  }
  return null;
};

export const createKommoLeadNote = async ({
  leadId,
  noteText,
  overrideConfig,
}: {
  leadId: number;
  noteText: string;
  overrideConfig?: {
    baseUrl: string;
    bearerToken: string;
  } | null;
}): Promise<KommoCallResult> => {
  const config = overrideConfig || getKommoConfig();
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

  const parseResponse = async (response: Response): Promise<KommoCallResult> => {
    const raw = await response.text();
    let data: unknown = raw || null;
    try {
      data = raw ? JSON.parse(raw) : null;
    } catch {
      data = raw || null;
    }
    if (data === null) {
      data = {
        status: response.status,
        statusText: response.statusText,
      };
    }
    return {
      ok: response.ok,
      status: response.status,
      data,
    };
  };

  // 1) Validar que o lead existe e é acessível para este token.
  const leadResponse = await fetch(`${config.baseUrl}/api/v4/leads/${leadId}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${config.bearerToken}`,
      Accept: "application/json, application/hal+json",
    },
  });
  if (!leadResponse.ok) {
    const parsed = await parseResponse(leadResponse);
    return {
      ok: false,
      status: parsed.status,
      data: {
        step: "fetch_lead",
        lead_id: leadId,
        details: parsed.data,
      },
    };
  }

  const body: KommoNotePayload[] = [
    {
      entity_id: leadId,
      note_type: "common",
      params: { text: noteText },
      request_id: `coachpro-${leadId}-${Date.now()}`,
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

  const parsed = await parseResponse(response);
  if (!parsed.ok) {
    return {
      ok: false,
      status: parsed.status,
      data: {
        step: "create_note",
        lead_id: leadId,
        details: parsed.data,
      },
    };
  }
  return parsed;
};
