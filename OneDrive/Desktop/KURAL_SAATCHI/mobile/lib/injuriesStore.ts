import type { BodyView } from './bodyZones';
import type { EstimatedAge, InjuryDetails, InjuryType, PossibleCause } from './injuryOptions';
import { supabase } from './supabase';

export type InjuryInput = InjuryDetails & {
  view: BodyView;
  zoneId: string;
  /** Pin position as a fraction (0 to 1) of the body image. */
  x: number;
  y: number;
};

export type Injury = InjuryInput & { id: string };

type InjuryRow = {
  id: string;
  body_view: BodyView;
  zone: string;
  x: number;
  y: number;
  injury_type: InjuryType;
  length_cm: number | null;
  breadth_cm: number | null;
  depth_cm: number | null;
  possible_cause: PossibleCause;
  estimated_age: EstimatedAge;
  note: string;
};

const INJURY_COLUMNS =
  'id, body_view, zone, x, y, injury_type, length_cm, breadth_cm, depth_cm, possible_cause, estimated_age, note';

const toNumber = (value: number | null) => (value === null ? null : Number(value));

function mapInjury(row: InjuryRow): Injury {
  return {
    id: row.id,
    view: row.body_view,
    zoneId: row.zone,
    x: Number(row.x),
    y: Number(row.y),
    injuryType: row.injury_type,
    lengthCm: toNumber(row.length_cm),
    breadthCm: toNumber(row.breadth_cm),
    depthCm: toNumber(row.depth_cm),
    possibleCause: row.possible_cause,
    estimatedAge: row.estimated_age,
    note: row.note,
  };
}

function toRow(input: InjuryInput) {
  return {
    body_view: input.view,
    zone: input.zoneId,
    x: input.x,
    y: input.y,
    injury_type: input.injuryType,
    length_cm: input.lengthCm,
    breadth_cm: input.breadthCm,
    depth_cm: input.depthCm,
    possible_cause: input.possibleCause,
    estimated_age: input.estimatedAge,
    note: input.note.trim(),
  };
}

function injuryError(error: { code?: string; message?: string }): Error {
  console.error('[Supabase injuries error]', { code: error.code, message: error.message });
  if (error.code === 'PGRST205' || error.code === 'PGRST202') {
    return new Error(
      'The injury map is not set up yet. Run supabase/mlc_injuries.sql in the Supabase SQL Editor.',
    );
  }
  return new Error(error.message || 'Could not save the injury. Please try again.');
}

export async function loadInjuries(
  caseId: string,
): Promise<{ injuries: Injury[]; finalizedAt: string | null }> {
  const [list, lock] = await Promise.all([
    supabase
      .from('mlc_injuries')
      .select(INJURY_COLUMNS)
      .eq('mlc_case_id', caseId)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true }),
    supabase
      .from('mlc_injury_locks')
      .select('finalized_at')
      .eq('mlc_case_id', caseId)
      .maybeSingle(),
  ]);
  if (list.error) throw injuryError(list.error);
  if (lock.error) throw injuryError(lock.error);
  return {
    injuries: (list.data ?? []).map((row) => mapInjury(row as InjuryRow)),
    finalizedAt: (lock.data?.finalized_at as string | undefined) ?? null,
  };
}

export async function addInjury(caseId: string, input: InjuryInput): Promise<Injury> {
  const { data, error } = await supabase
    .from('mlc_injuries')
    .insert({ mlc_case_id: caseId, ...toRow(input) })
    .select(INJURY_COLUMNS)
    .single();
  if (error) throw injuryError(error);
  return mapInjury(data as InjuryRow);
}

export async function updateInjury(id: string, input: InjuryInput): Promise<Injury> {
  const { data, error } = await supabase
    .from('mlc_injuries')
    .update(toRow(input))
    .eq('id', id)
    .select(INJURY_COLUMNS)
    .single();
  if (error) throw injuryError(error);
  return mapInjury(data as InjuryRow);
}

export async function removeInjury(id: string): Promise<void> {
  const { error } = await supabase.from('mlc_injuries').delete().eq('id', id);
  if (error) throw injuryError(error);
}

export async function finalizeInjuries(caseId: string, expectedCount: number): Promise<string> {
  const { data, error } = await supabase.rpc('finalize_mlc_injuries', {
    p_case_id: caseId,
    p_expected_count: expectedCount,
  });
  if (error) throw injuryError(error);
  return data as string;
}
