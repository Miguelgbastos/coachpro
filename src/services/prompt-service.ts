import { supabase } from '../lib/supabase';
import { CriteriaConfig } from '../../types';

export interface PromptRecord {
  id?: string;
  /** Compatível com código legado; corresponde a `workspace_id` na tabela `analysis_playbooks`. */
  user_id: string;
  estrutura: string;
  /** Texto do framework na UI (CriteriaConfig.spiced). Guardado em `prompt_context.prompt_framework`. */
  spiced: string;
  solucao: string;
  objecoes: string;
  rapport: string;
  generated_prompt?: string;
  /** Primeiro elemento de `framework_ids` quando existir. */
  framework_id?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface PromptServiceError {
  message: string;
  code?: string;
}

export interface PromptResponse {
  data: PromptRecord | null;
  error: PromptServiceError | null;
}

export type SaveCriteriaOptions = {
  /**
   * UUID do framework (`frameworks_infos.id`). Define `framework_ids` no playbook.
   * `null` = playbook sem framework específico (array vazio).
   * `undefined` = não altera lógica de seleção ao procurar linha existente (usa a mais recente).
   */
  frameworkId?: string | null;
};

const NOT_CONFIGURED: PromptResponse = {
  data: null,
  error: { message: 'Supabase não configurado' },
};

type PromptContextPayload = Record<string, unknown>;

const GLOBAL_INSTANCE_ID = '';

const parsePromptContext = (raw: unknown): PromptContextPayload => {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as PromptContextPayload;
  return {};
};

const rowToPromptRecord = (row: Record<string, unknown>): PromptRecord => {
  const workspaceId = typeof row.workspace_id === 'string' ? row.workspace_id : '';
  const pc = parsePromptContext(row.prompt_context);
  const fwText =
    (typeof pc.prompt_framework === 'string' && pc.prompt_framework) ||
    (typeof pc.spiced === 'string' && pc.spiced) ||
    '';
  const fwIds = row.framework_ids as string[] | null | undefined;
  const firstFw = Array.isArray(fwIds) && fwIds.length > 0 ? fwIds[0] : null;
  return {
    ...(row as unknown as PromptRecord),
    user_id: workspaceId,
    spiced: fwText,
    estrutura: typeof pc.estrutura === 'string' ? pc.estrutura : typeof row.estrutura === 'string' ? row.estrutura : '',
    solucao: typeof pc.solucao === 'string' ? pc.solucao : typeof row.solucao === 'string' ? row.solucao : '',
    objecoes:
      typeof pc.objecoes === 'string'
        ? pc.objecoes
        : typeof (row as { objecoes?: string }).objecoes === 'string'
          ? (row as { objecoes: string }).objecoes
          : '',
    rapport: typeof pc.rapport === 'string' ? pc.rapport : typeof row.rapport === 'string' ? row.rapport : '',
    generated_prompt:
      typeof row.compiled_prompt === 'string'
        ? row.compiled_prompt
        : typeof row.generated_prompt === 'string'
          ? row.generated_prompt
          : undefined,
    framework_id: typeof firstFw === 'string' ? firstFw : firstFw === null ? null : undefined,
  };
};

const pickPlaybookRow = (
  rows: Record<string, unknown>[],
  frameworkId?: string | null,
): Record<string, unknown> | undefined => {
  if (!rows.length) return undefined;
  if (frameworkId === undefined) {
    return rows[0];
  }
  if (frameworkId === null) {
    const legacy = rows.find((r) => {
      const ids = r.framework_ids as string[] | undefined | null;
      return !ids || ids.length === 0;
    });
    return legacy ?? rows[0];
  }
  const hit = rows.find((r) => {
    const ids = r.framework_ids as string[] | undefined | null;
    return Array.isArray(ids) && ids.includes(frameworkId);
  });
  return hit ?? rows[0];
};

class PromptService {
  /**
   * Busca playbook de análise (`analysis_playbooks`) do utilizador.
   * - `frameworkId` string: playbook cujo `framework_ids` contém esse id.
   * - `frameworkId` null: playbook sem frameworks (array vazio).
   * - `undefined`: playbook mais recente (activo).
   */
  async getCriteria(userId: string, frameworkId?: string | null): Promise<PromptResponse> {
    if (!supabase) return NOT_CONFIGURED;
    try {
      const { data, error } = await supabase
        .from('analysis_playbooks')
        .select('*')
        .eq('workspace_id', userId)
        .eq('instance_id', GLOBAL_INSTANCE_ID)
        .eq('is_active', true)
        .order('updated_at', { ascending: false });

      if (error) {
        return {
          data: null,
          error: { message: error.message, code: error.code },
        };
      }

      const rows = (data ?? []) as Record<string, unknown>[];
      const row = pickPlaybookRow(rows, frameworkId);
      if (!row) {
        return { data: null, error: null };
      }

      return { data: rowToPromptRecord(row), error: null };
    } catch (err) {
      return {
        data: null,
        error: { message: err instanceof Error ? err.message : 'Erro ao buscar critérios' },
      };
    }
  }

  async saveCriteria(
    userId: string,
    criteria: CriteriaConfig,
    generatedPrompt?: string,
    options?: SaveCriteriaOptions,
  ): Promise<PromptResponse> {
    if (!supabase) return NOT_CONFIGURED;
    try {
      const frameworkId = options?.frameworkId;

      const { data: existingList } = await supabase
        .from('analysis_playbooks')
        .select('id, framework_ids, updated_at')
        .eq('workspace_id', userId)
        .eq('instance_id', GLOBAL_INSTANCE_ID)
        .eq('is_active', true)
        .order('updated_at', { ascending: false });

      const existingRows = (existingList ?? []) as Array<{ id: string; framework_ids?: string[] | null }>;
      let existingId: string | undefined;
      if (frameworkId === undefined) {
        existingId = existingRows[0]?.id;
      } else if (frameworkId === null) {
        existingId = existingRows.find((r) => !r.framework_ids?.length)?.id ?? existingRows[0]?.id;
      } else {
        existingId =
          existingRows.find((r) => Array.isArray(r.framework_ids) && r.framework_ids.includes(frameworkId))?.id ??
          existingRows[0]?.id;
      }

      const promptContext: PromptContextPayload = {
        estrutura: criteria.estrutura,
        prompt_framework: criteria.spiced,
        solucao: criteria.solucao,
        objecoes: criteria.objeções,
        rapport: criteria.rapport,
      };

      const existingTarget = existingRows.find((r) => r.id === existingId);
      const previousFwIds = Array.isArray(existingTarget?.framework_ids)
        ? (existingTarget.framework_ids as string[])
        : [];

      const frameworkIds =
        frameworkId === undefined ? previousFwIds : frameworkId === null ? [] : [frameworkId];

      const basePayload: Record<string, unknown> = {
        workspace_id: userId,
        instance_id: GLOBAL_INSTANCE_ID,
        compiled_prompt: generatedPrompt ?? '',
        prompt_context: promptContext,
        framework_ids: frameworkIds,
        updated_at: new Date().toISOString(),
      };

      let result;

      if (existingId) {
        result = await supabase
          .from('analysis_playbooks')
          .update(basePayload)
          .eq('id', existingId)
          .select()
          .single();
      } else {
        const insertPayload: Record<string, unknown> = {
          ...basePayload,
          title: 'Critérios de análise',
          version: 1,
          is_active: true,
          compiled_rules: [],
          created_at: new Date().toISOString(),
        };
        result = await supabase.from('analysis_playbooks').insert(insertPayload).select().single();
      }

      if (result.error) {
        return {
          data: null,
          error: { message: result.error.message, code: result.error.code },
        };
      }

      const raw = result.data as Record<string, unknown>;
      return { data: rowToPromptRecord(raw), error: null };
    } catch (err) {
      return {
        data: null,
        error: { message: err instanceof Error ? err.message : 'Erro ao salvar critérios' },
      };
    }
  }

  async updateGeneratedPrompt(
    userId: string,
    generatedPrompt: string,
    options?: SaveCriteriaOptions,
  ): Promise<PromptResponse> {
    if (!supabase) return NOT_CONFIGURED;
    try {
      const { data: rows } = await supabase
        .from('analysis_playbooks')
        .select('id, framework_ids, updated_at')
        .eq('workspace_id', userId)
        .eq('instance_id', GLOBAL_INSTANCE_ID)
        .eq('is_active', true)
        .order('updated_at', { ascending: false });

      const list = (rows ?? []) as Array<{ id: string; framework_ids?: string[] | null }>;
      let playbookId: string | undefined;
      const fw = options?.frameworkId;
      if (fw === undefined) {
        playbookId = list[0]?.id;
      } else if (fw === null) {
        playbookId = list.find((r) => !r.framework_ids?.length)?.id ?? list[0]?.id;
      } else {
        playbookId =
          list.find((r) => Array.isArray(r.framework_ids) && r.framework_ids.includes(fw))?.id ?? list[0]?.id;
      }

      if (!playbookId) {
        return { data: null, error: { message: 'Nenhum playbook encontrado para este usuário' } };
      }

      const { data, error } = await supabase
        .from('analysis_playbooks')
        .update({
          compiled_prompt: generatedPrompt,
          updated_at: new Date().toISOString(),
        })
        .eq('id', playbookId)
        .select()
        .single();

      if (error) {
        return {
          data: null,
          error: { message: error.message, code: error.code },
        };
      }

      return { data: data ? rowToPromptRecord(data as Record<string, unknown>) : null, error: null };
    } catch (err) {
      return {
        data: null,
        error: { message: err instanceof Error ? err.message : 'Erro ao atualizar prompt' },
      };
    }
  }

  toCriteriaConfig(record: PromptRecord): CriteriaConfig {
    return {
      estrutura: record.estrutura,
      spiced: record.spiced,
      solucao: record.solucao,
      objeções: record.objecoes,
      rapport: record.rapport,
    };
  }
}

export const promptService = new PromptService();
