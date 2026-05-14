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

export type KommoLeadNote = {
  id: string;
  createdAt: string | null;
  text: string;
  requestId: string | null;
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

export const listKommoLeadNotes = async ({
  leadId,
  limit = 50,
  overrideConfig,
}: {
  leadId: number;
  limit?: number;
  overrideConfig?: {
    baseUrl: string;
    bearerToken: string;
  } | null;
}): Promise<KommoCallResult & { notes?: KommoLeadNote[] }> => {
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

  const safeLimit = Math.max(1, Math.min(Number(limit) || 50, 250));
  const url =
    `${config.baseUrl}/api/v4/leads/${leadId}/notes` +
    `?limit=${safeLimit}&order[created_at]=desc`;

  const response = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${config.bearerToken}`,
      Accept: "application/hal+json, application/json",
    },
  });

  const parsed = await parseResponse(response);
  if (!parsed.ok) {
    return parsed;
  }

  const root =
    parsed.data && typeof parsed.data === "object"
      ? (parsed.data as Record<string, unknown>)
      : {};
  const embedded =
    root._embedded && typeof root._embedded === "object"
      ? (root._embedded as Record<string, unknown>)
      : {};
  const rows = Array.isArray(embedded.notes)
    ? (embedded.notes as Array<Record<string, unknown>>)
    : [];

  const notes: KommoLeadNote[] = rows.map((row) => {
    const params =
      row.params && typeof row.params === "object"
        ? (row.params as Record<string, unknown>)
        : {};
    return {
      id: String(row.id || ""),
      createdAt: row.created_at ? new Date(Number(row.created_at) * 1000).toISOString() : null,
      text: String(params.text || ""),
      requestId: row.request_id ? String(row.request_id) : null,
    };
  });

  return {
    ...parsed,
    notes,
  };
};
