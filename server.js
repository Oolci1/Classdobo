import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const app = express();
const port = Number(process.env.PORT) || 3000;
const publicDirectory = path.dirname(fileURLToPath(import.meta.url));
const supabaseUrl = process.env.SUPABASE_URL || '';
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const supabase = supabaseUrl && supabaseServiceRoleKey
  ? createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    })
  : null;

app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.get('/health', (_request, response) => {
  response.status(200).json({ status: 'ok' });
});

function requireSupabase(response) {
  if (supabase) return true;
  response.status(503).json({ error: 'Supabase is not configured on the server.' });
  return false;
}

app.get('/api/profiles', async (_request, response) => {
  if (!requireSupabase(response)) return;
  try {
    const { data, error } = await supabase.from('profiles').select('id, name').order('name');
    if (error) throw error;
    response.json(data);
  } catch (error) {
    response.status(500).json({ error: error.message });
  }
});

app.get('/api/profiles/:profileId/data', async (request, response) => {
  if (!requireSupabase(response)) return;
  try {
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('id')
      .eq('id', request.params.profileId)
      .maybeSingle();
    if (profileError) throw profileError;
    if (!profile) return response.status(404).json({ error: 'Profile not found.' });

    const { data, error } = await supabase
      .from('classdobo_profiles')
      .select('data')
      .eq('profile_id', request.params.profileId)
      .maybeSingle();
    if (error) throw error;
    response.json({ data: data?.data ?? {} });
  } catch (error) {
    response.status(500).json({ error: error.message });
  }
});

app.put('/api/profiles/:profileId/data', async (request, response) => {
  if (!requireSupabase(response)) return;
  const profileData = request.body?.data;
  if (!profileData || typeof profileData !== 'object' || Array.isArray(profileData)) {
    return response.status(400).json({ error: 'Profile data must be a JSON object.' });
  }

  try {
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('id')
      .eq('id', request.params.profileId)
      .maybeSingle();
    if (profileError) throw profileError;
    if (!profile) return response.status(404).json({ error: 'Profile not found.' });

    const { data: existing, error: lookupError } = await supabase
      .from('classdobo_profiles')
      .select('profile_id')
      .eq('profile_id', request.params.profileId)
      .maybeSingle();
    if (lookupError) throw lookupError;

    const query = existing
      ? supabase.from('classdobo_profiles')
          .update({ data: profileData, updated_at: new Date().toISOString() })
          .eq('profile_id', request.params.profileId)
      : supabase.from('classdobo_profiles')
          .insert({
            profile_id: request.params.profileId,
            data: profileData,
            updated_at: new Date().toISOString()
          });
    const { error } = await query;
    if (error) throw error;
    response.json({ ok: true });
  } catch (error) {
    response.status(500).json({ error: error.message });
  }
});

app.use(express.static(publicDirectory));

app.listen(port, '0.0.0.0', () => {
  console.log(`ClassDobo is listening on port ${port}`);
});
