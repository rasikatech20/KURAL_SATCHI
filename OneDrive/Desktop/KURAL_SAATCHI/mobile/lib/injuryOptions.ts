// Injury choices and fixed wording. No AI and no app imports.
// The categories are a starting point and should be reviewed by a forensic doctor.

export type InjuryType =
  | 'abrasion' | 'contusion' | 'laceration' | 'incised'
  | 'stab' | 'burn' | 'suspected_fracture' | 'other';
export type PossibleCause = 'blunt' | 'sharp' | 'firearm' | 'heat_chemical' | 'other' | 'reserved';
export type EstimatedAge = 'under_6h' | '6_24h' | '1_3d' | 'over_3d' | 'healed' | 'uncertain';

export const INJURY_TYPES: { value: InjuryType; label: string }[] = [
  { value: 'abrasion', label: 'Abrasion' },
  { value: 'contusion', label: 'Contusion' },
  { value: 'laceration', label: 'Laceration' },
  { value: 'incised', label: 'Incised wound' },
  { value: 'stab', label: 'Stab wound' },
  { value: 'burn', label: 'Burn' },
  { value: 'suspected_fracture', label: 'Suspected fracture' },
  { value: 'other', label: 'Other injury' },
];

export const POSSIBLE_CAUSES: { value: PossibleCause; label: string }[] = [
  { value: 'blunt', label: 'Blunt' },
  { value: 'sharp', label: 'Sharp' },
  { value: 'firearm', label: 'Firearm' },
  { value: 'heat_chemical', label: 'Heat / chemical' },
  { value: 'other', label: 'Other' },
  { value: 'reserved', label: 'Opinion reserved' },
];

export const ESTIMATED_AGES: { value: EstimatedAge; label: string }[] = [
  { value: 'under_6h', label: 'Under 6 hours' },
  { value: '6_24h', label: '6–24 hours' },
  { value: '1_3d', label: '1–3 days' },
  { value: 'over_3d', label: 'Over 3 days' },
  { value: 'healed', label: 'Healed' },
  { value: 'uncertain', label: 'Not certain' },
];

export type InjuryDetails = {
  injuryType: InjuryType;
  lengthCm: number | null;
  breadthCm: number | null;
  depthCm: number | null;
  possibleCause: PossibleCause;
  estimatedAge: EstimatedAge;
  note: string;
};

function labelOf<T extends string>(options: { value: T; label: string }[], value: T): string {
  return options.find((option) => option.value === value)?.label ?? value;
}

function sizeText({ lengthCm, breadthCm, depthCm }: InjuryDetails): string {
  if (lengthCm && breadthCm && depthCm) return `${lengthCm} × ${breadthCm} × ${depthCm} cm`;
  const parts = [
    lengthCm ? `length ${lengthCm} cm` : '',
    breadthCm ? `breadth ${breadthCm} cm` : '',
    depthCm ? `depth ${depthCm} cm` : '',
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : 'size not measured';
}

/** location comes from zonePhrase(), e.g. "front of the left forearm". */
export function injurySentence(details: InjuryDetails, location: string): string {
  const sentences = [
    `${labelOf(INJURY_TYPES, details.injuryType)}, ${sizeText(details)}, on the ${location}.`,
    `Possible cause: ${labelOf(POSSIBLE_CAUSES, details.possibleCause).toLowerCase()}.`,
    `Estimated age: ${labelOf(ESTIMATED_AGES, details.estimatedAge).toLowerCase()}.`,
  ];
  if (details.note) sentences.push(`Note: ${details.note}`);
  return sentences.join(' ');
}
