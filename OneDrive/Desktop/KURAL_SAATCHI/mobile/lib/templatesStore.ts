import { supabase } from './supabase';

export const TEMPLATE_CATEGORIES = [
  'Daily update',
  'Respiratory',
  'Surgery',
  'Critical',
  'Admission',
  'Consent',
  'Discharge',
  'Other',
] as const;

export type TemplateField = {
  heading: string;
  hint: string;
};

export type Template = {
  id: string;
  name: string;
  description: string;
  category: string;
  fields: TemplateField[];
  isBuiltin: boolean;
  isPublished: boolean;
  isArchived: boolean;
  usageCount: number;
  createdBy: string | null;
  authorName: string;
  basedOn: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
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
  category: string | null;
  fields: unknown;
  is_builtin: boolean | null;
  is_published: boolean | null;
  is_archived: boolean | null;
  usage_count: number | null;
  created_by: string | null;
  author_name: string | null;
  based_on: string | null;
  published_at: string | null;
  created_at: string | null;
  updated_at: string | null;
};

type FavouriteRow = {
  template_id: string;
  created_at: string;
  templates: TemplateRow | TemplateRow[] | null;
};

const TEMPLATE_COLUMNS =
  'id, name, description, category, fields, is_builtin, is_published, is_archived, usage_count, created_by, author_name, based_on, published_at, created_at, updated_at';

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
    category: row.category ?? 'Other',
    fields,
    isBuiltin: Boolean(row.is_builtin),
    isPublished: Boolean(row.is_published),
    isArchived: Boolean(row.is_archived),
    usageCount: Number(row.usage_count ?? 0),
    createdBy: row.created_by ?? null,
    authorName: row.author_name ?? '',
    basedOn: row.based_on ?? null,
    publishedAt: row.published_at ?? null,
    createdAt: row.created_at ?? '',
    updatedAt: row.updated_at ?? '',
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
  const lower = message.toLowerCase();

  if (lower.includes('locked') || lower.includes('published')) {
    return new Error('This template is published and locked. Copy it to make changes.');
  }
  if (lower.includes('built-in') || lower.includes('builtin')) {
    return new Error('Built-in templates cannot be modified.');
  }
  if (code === '42501' || lower.includes('row-level security') || lower.includes('permission denied')) {
    return new Error('You do not have permission to perform this action on this template.');
  }
  if (code === '23505') {
    return new Error('This template is already in your favourites.');
  }
  return new Error(message);
}

async function requireDoctorId(): Promise<string> {
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  const doctorId = authData.user?.id;
  if (!doctorId) throw new Error('You must be signed in.');
  return doctorId;
}

export async function listTopTemplates(): Promise<Template[]> {
  const { data, error } = await supabase
    .from('templates')
    .select(TEMPLATE_COLUMNS)
    .or('is_builtin.eq.true,is_published.eq.true')
    .eq('is_archived', false)
    .order('usage_count', { ascending: false })
    .order('name', { ascending: true })
    .limit(5);

  if (error) throw databaseErrorMessage(error);
  return (data ?? []).map((row) => mapTemplate(row as TemplateRow));
}

export async function listAllTemplates(): Promise<Template[]> {
  const { data, error } = await supabase
    .from('templates')
    .select(TEMPLATE_COLUMNS)
    .or('is_builtin.eq.true,is_published.eq.true')
    .eq('is_archived', false)
    .order('name', { ascending: true });

  if (error) throw databaseErrorMessage(error);
  return (data ?? []).map((row) => mapTemplate(row as TemplateRow));
}

export async function searchTemplates(query: string): Promise<Template[]> {
  const doctorId = await requireDoctorId();
  const escaped = query.trim().replace(/[%_]/g, '\\$&');
  if (!escaped) return [];
  const pattern = `%${escaped}%`;

  const { data, error } = await supabase
    .from('templates')
    .select(TEMPLATE_COLUMNS)
    .eq('is_archived', false)
    .or(`is_builtin.eq.true,is_published.eq.true,created_by.eq.${doctorId}`)
    .or(`name.ilike.${pattern},description.ilike.${pattern},category.ilike.${pattern}`)
    .order('usage_count', { ascending: false })
    .limit(30);

  if (error) throw databaseErrorMessage(error);
  return (data ?? []).map((row) => mapTemplate(row as TemplateRow));
}

export async function listMyTemplates(): Promise<Template[]> {
  const doctorId = await requireDoctorId();
  const { data, error } = await supabase
    .from('templates')
    .select(TEMPLATE_COLUMNS)
    .eq('created_by', doctorId)
    .order('created_at', { ascending: false });

  if (error) throw databaseErrorMessage(error);
  return (data ?? []).map((row) => mapTemplate(row as TemplateRow));
}

export async function listBuiltinTemplates(): Promise<Template[]> {
  return listAllTemplates();
}

export async function getTemplate(id: string): Promise<Template | null> {
  const { data, error } = await supabase
    .from('templates')
    .select(TEMPLATE_COLUMNS)
    .eq('id', id)
    .maybeSingle();

  if (error) throw databaseErrorMessage(error);
  return data ? mapTemplate(data as TemplateRow) : null;
}

export async function listFavourites(): Promise<Favourite[]> {
  const doctorId = await requireDoctorId();
  const { data, error } = await supabase
    .from('favourites')
    .select(`template_id, created_at, templates(${TEMPLATE_COLUMNS})`)
    .eq('doctor_id', doctorId)
    .order('created_at', { ascending: false });

  if (error) throw databaseErrorMessage(error);
  return (data ?? [])
    .map((row) => mapFavourite(row as FavouriteRow))
    .filter((fav): fav is Favourite => fav !== null);
}

export async function listMyFavourites(): Promise<Favourite[]> {
  return listFavourites();
}

export async function addFavourite(templateId: string): Promise<void> {
  const doctorId = await requireDoctorId();
  const { error } = await supabase
    .from('favourites')
    .insert({ doctor_id: doctorId, template_id: templateId });

  if (error) throw databaseErrorMessage(error);
}

export async function removeFavourite(templateId: string): Promise<void> {
  const doctorId = await requireDoctorId();
  const { error } = await supabase
    .from('favourites')
    .delete()
    .eq('doctor_id', doctorId)
    .eq('template_id', templateId);

  if (error) throw databaseErrorMessage(error);
}

export async function createTemplate(input: {
  name: string;
  description: string;
  category: string;
  fields: TemplateField[];
}): Promise<Template> {
  const doctorId = await requireDoctorId();
  const { data, error } = await supabase
    .from('templates')
    .insert({
      name: input.name.trim(),
      description: input.description.trim(),
      category: input.category.trim() || 'Other',
      fields: input.fields,
      is_published: false,
      usage_count: 0,
      created_by: doctorId,
    })
    .select(TEMPLATE_COLUMNS)
    .single();

  if (error) throw databaseErrorMessage(error);
  return mapTemplate(data as TemplateRow);
}

export async function updateTemplate(
  id: string,
  input: {
    name: string;
    description: string;
    category: string;
    fields: TemplateField[];
  },
): Promise<Template> {
  const { data, error } = await supabase
    .from('templates')
    .update({
      name: input.name.trim(),
      description: input.description.trim(),
      category: input.category.trim() || 'Other',
      fields: input.fields,
    })
    .eq('id', id)
    .select(TEMPLATE_COLUMNS)
    .single();

  if (error) throw databaseErrorMessage(error);
  return mapTemplate(data as TemplateRow);
}

export async function duplicateTemplate(id: string): Promise<Template> {
  const doctorId = await requireDoctorId();
  const source = await getTemplate(id);
  if (!source) throw new Error('Source template not found.');

  const copyName = `Copy of ${source.name}`.slice(0, 60);
  const { data, error } = await supabase
    .from('templates')
    .insert({
      name: copyName,
      description: source.description,
      category: source.category || 'Other',
      fields: source.fields,
      is_published: false,
      usage_count: 0,
      created_by: doctorId,
      based_on: source.id,
    })
    .select(TEMPLATE_COLUMNS)
    .single();

  if (error) throw databaseErrorMessage(error);
  return mapTemplate(data as TemplateRow);
}

export async function publishTemplate(id: string): Promise<Template> {
  const { data, error } = await supabase
    .from('templates')
    .update({ is_published: true })
    .eq('id', id)
    .select(TEMPLATE_COLUMNS)
    .single();

  if (error) throw databaseErrorMessage(error);
  return mapTemplate(data as TemplateRow);
}

export async function setArchived(id: string, isArchived: boolean): Promise<Template> {
  const { data, error } = await supabase
    .from('templates')
    .update({ is_archived: isArchived })
    .eq('id', id)
    .select(TEMPLATE_COLUMNS)
    .single();

  if (error) throw databaseErrorMessage(error);
  return mapTemplate(data as TemplateRow);
}

/**
 * If the template is the current doctor's own draft, return its ID for direct editing.
 * Otherwise duplicate it, add the copy to favourites, and return the new ID.
 */
export async function customiseTemplate(
  template: Template,
): Promise<{ id: string; duplicated: boolean }> {
  const doctorId = await requireDoctorId();
  if (template.createdBy === doctorId && !template.isPublished && !template.isBuiltin) {
    return { id: template.id, duplicated: false };
  }
  const copy = await duplicateTemplate(template.id);
  await addFavourite(copy.id).catch(() => {
    // Ignore duplicate favourite error if any.
  });
  return { id: copy.id, duplicated: true };
}
