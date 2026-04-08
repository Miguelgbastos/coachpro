-- Create dashboard_shares table for embed links
CREATE TABLE IF NOT EXISTS public.dashboard_shares (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  embed_token VARCHAR(32) NOT NULL UNIQUE,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT (NOW() + INTERVAL '90 days'),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

-- Create indexes
CREATE INDEX IF NOT EXISTS idx_dashboard_shares_user_id ON public.dashboard_shares(user_id);
CREATE INDEX IF NOT EXISTS idx_dashboard_shares_token ON public.dashboard_shares(embed_token);
CREATE INDEX IF NOT EXISTS idx_dashboard_shares_enabled ON public.dashboard_shares(is_enabled);

-- Enable RLS
ALTER TABLE public.dashboard_shares ENABLE ROW LEVEL SECURITY;

-- Drop existing policies if they exist
DROP POLICY IF EXISTS "Users can view their own dashboard shares" ON public.dashboard_shares;
DROP POLICY IF EXISTS "Users can create their own dashboard shares" ON public.dashboard_shares;
DROP POLICY IF EXISTS "Users can update their own dashboard shares" ON public.dashboard_shares;
DROP POLICY IF EXISTS "Users can delete their own dashboard shares" ON public.dashboard_shares;

-- RLS Policy: Users can only view their own dashboard shares
CREATE POLICY "Users can view their own dashboard shares"
ON public.dashboard_shares FOR SELECT
USING (auth.uid() = user_id);

-- RLS Policy: Users can create dashboard shares
CREATE POLICY "Users can create their own dashboard shares"
ON public.dashboard_shares FOR INSERT
WITH CHECK (auth.uid() = user_id);

-- RLS Policy: Users can update their own dashboard shares
CREATE POLICY "Users can update their own dashboard shares"
ON public.dashboard_shares FOR UPDATE
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- RLS Policy: Users can delete their own dashboard shares
CREATE POLICY "Users can delete their own dashboard shares"
ON public.dashboard_shares FOR DELETE
USING (auth.uid() = user_id);
