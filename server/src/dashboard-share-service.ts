import { createClient } from "@supabase/supabase-js";
import crypto from "crypto";

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const supabaseAdmin = supabaseUrl && supabaseServiceKey 
  ? createClient(supabaseUrl, supabaseServiceKey) 
  : null;

export async function ensureDashboardSharesTable() {
  if (!supabaseAdmin) throw new Error("Supabase não configurado");

  // Check if table exists, if not create it
  const { data: tables } = await supabaseAdmin
    .from("information_schema.tables")
    .select("table_name")
    .eq("table_schema", "public")
    .eq("table_name", "dashboard_shares");

  if (!tables || tables.length === 0) {
    // Create the table using raw SQL
    const { error } = await supabaseAdmin.rpc("exec_sql", {
      sql: `
        CREATE TABLE IF NOT EXISTS public.dashboard_shares (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
          embed_token VARCHAR(32) NOT NULL UNIQUE,
          is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
          expires_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT (NOW() + INTERVAL '90 days'),
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_dashboard_shares_user_id ON public.dashboard_shares(user_id);
        CREATE INDEX IF NOT EXISTS idx_dashboard_shares_token ON public.dashboard_shares(embed_token);
        ALTER TABLE public.dashboard_shares ENABLE ROW LEVEL SECURITY;
      `
    });

    if (error) console.error("Erro ao criar tabela:", error);
  }
}

export async function generateEmbedLink(userId: string) {
  if (!supabaseAdmin) throw new Error("Supabase não configurado");

  const embedToken = crypto.randomBytes(16).toString("hex");
  
  const { data, error } = await supabaseAdmin
    .from("dashboard_shares")
    .insert([
      {
        user_id: userId,
        embed_token: embedToken,
        is_enabled: true,
        expires_at: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(),
      },
    ])
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function getEmbedLink(userId: string) {
  if (!supabaseAdmin) throw new Error("Supabase não configurado");

  const { data, error } = await supabaseAdmin
    .from("dashboard_shares")
    .select("*")
    .eq("user_id", userId)
    .eq("is_enabled", true)
    .gt("expires_at", new Date().toISOString())
    .single();

  if (error && error.code !== "PGRST116") throw error;
  return data || null;
}

export async function revokeEmbedLink(userId: string) {
  if (!supabaseAdmin) throw new Error("Supabase não configurado");

  const { error } = await supabaseAdmin
    .from("dashboard_shares")
    .update({ is_enabled: false, updated_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("is_enabled", true);

  if (error) throw error;
}

export async function validateEmbedToken(token: string) {
  if (!supabaseAdmin) throw new Error("Supabase não configurado");

  const { data, error } = await supabaseAdmin
    .from("dashboard_shares")
    .select("user_id")
    .eq("embed_token", token)
    .eq("is_enabled", true)
    .gt("expires_at", new Date().toISOString())
    .single();

  if (error && error.code !== "PGRST116") throw error;
  return data?.user_id || null;
}
