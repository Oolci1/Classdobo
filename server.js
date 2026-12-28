import express from 'express';
import cors from 'cors';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL          = process.env.SUPABASE_URL || '';
const SUPABASE_SERVICE_ROLE = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const PORT                  = process.env.PORT || 3000;

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE, {
  auth: { persistSession: false, autoRefreshToken: false }
});

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

app.get('/api/profiles', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('classdobo_profiles')
      .select('name')
      .order('name');
    if (error) throw error;
    res.json(data.map(x => x.name));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/profiles/:name', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('classdobo_profiles')
      .select('name, data')
      .eq('name', req.params.name)
      .single();
    if (error && error.code !== 'PGRST116') throw error;
    res.json(data || { name: req.params.name, data: {} });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/profiles/:name', async (req, res) => {
  try {
    const name = req.params.name;
    const data = req.body?.data ?? {};
    const { data: row, error } = await supabase
      .from('classdobo_profiles')
      .upsert({ name, data, updated_at: new Date().toISOString() }, { onConflict: 'name' })
      .select()
      .single();
    if (error) throw error;
    res.json(row);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.use(express.static('.'));

app.get('*', (req, res) => {
  if (req.path.startsWith('/api')) return res.status(404).json({ error: 'Not found' });
  res.sendFile(new URL('./index.html', import.meta.url).pathname);
});

app.listen(PORT, () => console.log(`[classdobo] Listening on ${PORT}`));
