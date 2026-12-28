import express from 'express';
import cors from 'cors';
import multer from 'multer';
import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL          = process.env.SUPABASE_URL || '';
const SUPABASE_SERVICE_ROLE = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const SUPABASE_BUCKET       = process.env.SUPABASE_BUCKET || 'school-images';
const PORT                  = process.env.PORT || 3000;

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE, {
  auth: { persistSession: false, autoRefreshToken: false }
});

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// ============ PROFILES ============
app.get('/api/profiles', async (req, res) => {
  try {
    const { data, error } = await supabase.from('profiles').select('*').order('name');
    if (error) throw error;
    res.json(data);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============ CLASSES ============
app.get('/api/classes', async (req, res) => {
  try {
    let q = supabase.from('classes')
      .select('id, profile_id, name, created_at, updated_at')
      .order('name');
    if (req.query.profile_id) q = q.eq('profile_id', req.query.profile_id);
    const { data, error } = await q;
    if (error) throw error;
    res.json(data);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/classes/:id', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('classes').select('*').eq('id', req.params.id).single();
    if (error) throw error;
    res.json(data);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/classes', async (req, res) => {
  try {
    const b = req.body || {};
    const { data, error } = await supabase.from('classes')
      .insert({
        profile_id: b.profile_id,
        name: b.name,
        data: b.data || { students: [], grades: {}, attendance: {}, seating: { rows: 4, cols: 6, layout: {} }, board: '' }
      })
      .select().single();
    if (error) throw error;
    res.json(data);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.patch('/api/classes/:id', async (req, res) => {
  try {
    const b = req.body || {};
    const updates = {};
    if ('name' in b) updates.name = b.name;
    if ('data' in b) updates.data = b.data;
    const { data, error } = await supabase
      .from('classes').update(updates).eq('id', req.params.id).select().single();
    if (error) throw error;
    res.json(data);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/classes/:id', async (req, res) => {
  try {
    const { error } = await supabase.from('classes').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============ UPLOAD (awatary) ============
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }
});

app.post('/api/upload', upload.single('image'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Brak pliku' });
    const ext = (req.file.originalname.split('.').pop() || 'jpg').toLowerCase();
    const path = `classdobo/${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
    const { error } = await supabase.storage.from(SUPABASE_BUCKET)
      .upload(path, req.file.buffer, { contentType: req.file.mimetype });
    if (error) throw error;
    const { data: urlData } = supabase.storage.from(SUPABASE_BUCKET).getPublicUrl(path);
    res.json({ image_url: urlData.publicUrl, image_path: path });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============ STATIC ============
app.use(express.static('.'));
app.get('*', (req, res) => {
  if (req.path.startsWith('/api')) return res.status(404).json({ error: 'Not found' });
  res.sendFile(new URL('./index.html', import.meta.url).pathname);
});

app.listen(PORT, () => console.log(`[classdobo] Listening on ${PORT}`));
