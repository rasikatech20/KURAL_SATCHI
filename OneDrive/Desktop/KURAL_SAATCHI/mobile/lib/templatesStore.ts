import { supabase } from './supabase';

export type TemplateField = {
  heading: string;
  hint: string;
};

export type Template = {
  id: string;
  name: string;
  description: string;
  fields: TemplateField[];
  isBuiltin: boolean;
  usageCount: number;
};

export type Favourite = {
  templateId: string;
  createdAt: string;
  template: Template;
};

type TemplateRow = {
  id: string;
  name: string;
  description: string | null;
  fields: unknown;
  is_builtin: boolean | null;
  usage_count: number | null;
};

type FavouriteRow = {
  template_id: string;
  created_at: string;
  templates: TemplateRow | TemplateRow[] | null;
};

function mapTemplate(row: TemplateRow): Template {
  const rawFields = Array.isArray(row.fields) ? row.fields : [];
  const fields: TemplateField[] = rawFields
    .filter((field): field is Record<string, unknown> => Boolean(field) && typeof field === 'object')
    .map((field) => ({
      heading: typeof field.heading === 'string' ? field.heading : '',
      hint: typeof field.hint === 'string' ? field.hint : '',
    }))
    .filter((field) => field.heading.length > 0 || field.hint.length > 0);

  return {
    id: row.id,
    name: row.name ?? '',
    description: row.description ?? '',
    fields,
    isBuiltin: row.is_builtin ?? false,
    usageCount: row.usage_count ?? 0,
  };
}

function mapFavourite(row: FavouriteRow): Favourite | null {
  const templateRow = Array.isArray(row.templates) ? row.templates[0] : row.templates;
  if (!templateRow) return null;
  return {
    templateId: row.template_id,
    createdAt: row.created_at,
    template: mapTemplate(templateRow),
  };
}

function databaseErrorMessage(error: unknown): Error {
  const candidate = error as { code?: string; message?: string };
  const code = candidate?.code;
  const message = candidate?.message ?? (error instanceof Error ? error.message : 'Unknown database error');

  if (code === '42501' || message.toLowerCase().includes('row-level security') || message.toLowerCase().includes('permission denied')) {
    return new Error(`Supabase denied access (${code ?? 'permission error'}). Confirm you are signed in and the templates/favourites policies are applied. ${message}`);
  }
  if (code === '23505') {
    return new Error('This template is already in your favourites.');
  }
  return new Error(message);
}

export async function listBuiltinTemplates(): Promise<Template[]> {
  const { data, error } = await supabase
    .from('templates')
    .select('id, name, description, fields, is_builtin, usage_count')
    .eq('is_builtin', true)
    .order('usage_count', { ascending: false })
    .order('name', { ascending: true });

  if (error) throw databaseErrorMessage(error);
  return (data ?? []).map((row) => mapTemplate(row as TemplateRow));
}

export async function getTemplate(id: string): Promise<Template | null> {
  const { data, error } = await supabase
    .from('templates')
    .select('id, name, description, fields, is_builtin, usage_count')
    .eq('id', id)
    .maybeSingle();

  if (error) throw databaseErrorMessage(error);
  return data ? mapTemplate(data as TemplateRow) : null;
}

export async function listMyFavourites(): Promise<Favourite[]> {
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  const doctorId = authData.user?.id;
  if (!doctorId) throw new Error('You must be signed in to view favourites.');

  const { data, error } = await supabase
    .from('favourites')
    .select('template_id, created_at, templates(id, name, description, fields, is_builtin, usage_count)')
    .eq('doctor_id', doctorId)
    .order('created_at', { ascending: false });

  if (error) throw databaseErrorMessage(error);
  return (data ?? [])
    .map((row) => mapFavourite(row as FavouriteRow))
    .filter((fav): fav is Favourite => fav !== null);
}

export async function addFavourite(templateId: string): Promise<void> {
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  const doctorId = authData.user?.id;
  if (!doctorId) throw new Error('You must be signed in to add favourites.');

  const { error } = await supabase
    .from('favourites')
    .insert({ doctor_id: doctorId, template_id: templateId });

  if (error) throw databaseErrorMessage(error);
}

export async function removeFavourite(templateId: string): Promise<void> {
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  const doctorId = authData.user?.id;
  if (!doctorId) throw new Error('You must be signed in to remove favourites.');

  const { error } = await supabase
    .from('favourites')
    .delete()
    .eq('doctor_id', doctorId)
    .eq('template_id', templateId);

  if (error) throw databaseErrorMessage(error);
}
