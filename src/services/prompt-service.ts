import { supabase } from '../lib/supabase';
import { CriteriaConfig } from '../../types';

export interface PromptRecord {
  id?: string;
  user_id: string;
  estrutura: string;
  /** Texto do framework na UI (CriteriaConfig.spiced). Na BD: coluna `prompt_framework`. */
  spiced: string;
  solucao: string;
  objecoes: string;
  rapport: string;
  generated_prompt?: string;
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
   * UUID do framework (frameworks_questions). null = linha “legada” sem framework.
   * undefined = não filtrar por framework ao procurar linha existente (usa a mais recente).
   */
  frameworkId?: string | null;
};

const NOT_CONFIGURED: PromptResponse = {
  data: null,
  error: { message: 'Supabase não configurado' },
};

const rowToPromptRecord = (row: Record<string, unknown>): PromptRecord => {
  const fwText =
    (typeof row.prompt_framework === 'string' && row.prompt_framework) ||
    (typeof row.spiced === 'string' && row.spiced) ||
    '';
  const fid = row.framework_id;
  return {
    ...(row as unknown as PromptRecord),
    spiced: fwText,
    framework_id: typeof fid === 'string' ? fid : fid === null ? null : undefined,
  };
};

class PromptService {
  /**
   * Busca linha de prompts do usuário.
   * - `frameworkId` string: linha daquele framework.
   * - `frameworkId` null: linha legada (framework_id IS NULL).
   * - `undefined`: linha mais recente (qualquer framework_id).
   */
  async getCriteria(userId: string, frameworkId?: string | null): Promise<PromptResponse> {
    if (!supabase) return NOT_CONFIGURED;
    try {
      let q = supabase.from('prompts').select('*').eq('user_id', userId);

      if (frameworkId === undefined) {
        q = q.order('updated_at', { ascending: false }).limit(1);
      } else if (frameworkId === null) {
        q = q.is('framework_id', null).order('updated_at', { ascending: false }).limit(1);
      } else {
        q = q.eq('framework_id', frameworkId).limit(1);
      }

      const { data, error } = await q;

      if (error) {
        return {
          data: null,
          error: { message: error.message, code: error.code },
        };
      }

      const row = data?.[0] as Record<string, unknown> | undefined;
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

      let existingQuery = supabase.from('prompts').select('id').eq('user_id', userId);

      if (frameworkId === undefined) {
        existingQuery = existingQuery.order('updated_at', { ascending: false }).limit(1);
      } else if (frameworkId === null) {
        existingQuery = existingQuery.is('framework_id', null).order('updated_at', { ascending: false }).limit(1);
      } else {
        existingQuery = existingQuery.eq('framework_id', frameworkId).limit(1);
      }

      const { data: existingRows } = await existingQuery;
      const existingId = existingRows?.[0]?.id as string | undefined;

      const basePayload: Record<string, unknown> = {
        user_id: userId,
        estrutura: criteria.estrutura,
        prompt_framework: criteria.spiced,
        solucao: criteria.solucao,
        objecoes: criteria.objeções,
        rapport: criteria.rapport,
        generated_prompt: generatedPrompt,
        updated_at: new Date().toISOString(),
      };

      if (frameworkId !== undefined) {
        basePayload.framework_id = frameworkId;
      }

      let result;

      if (existingId) {
        result = await supabase
          .from('prompts')
          .update(basePayload)
          .eq('id', existingId)
          .select()
          .single();
      } else {
        basePayload.created_at = new Date().toISOString();
        if (frameworkId === undefined) {
          basePayload.framework_id = null;
        }
        result = await supabase.from('prompts').insert(basePayload).select().single();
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
      let q = supabase.from('prompts').select('id').eq('user_id', userId);

      if (options?.frameworkId === undefined) {
        q = q.order('updated_at', { ascending: false }).limit(1);
      } else if (options.frameworkId === null) {
        q = q.is('framework_id', null).order('updated_at', { ascending: false }).limit(1);
      } else {
        q = q.eq('framework_id', options.frameworkId).limit(1);
      }

      const { data: latest } = await q;
      const promptId = latest?.[0]?.id as string | undefined;
      if (!promptId) {
        return { data: null, error: { message: 'Nenhum prompt encontrado para este usuário' } };
      }

      const { data, error } = await supabase
        .from('prompts')
        .update({
          generated_prompt: generatedPrompt,
          updated_at: new Date().toISOString(),
        })
        .eq('id', promptId)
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
