import type { Athlete } from "./types";

export const modalities = [
  "Corrida",
  "Longão",
  "Força",
  "Natação",
  "Ciclismo",
  "Descanso",
] as const;
export type Modality = (typeof modalities)[number];
export type TrainingPlan = {
  modality: Modality;
  distanceKm: number | null;
  durationMinutes: number | null;
  movedFrom?: string;
  movedTo?: string;
};
export type Schedule = {
  effectiveFrom: string;
  week: Record<string, TrainingPlan>;
  exceptions: Record<string, TrainingPlan>;
};
export type AthleteInput = {
  name: string;
  email: string;
  whatsapp: string;
  level: "Iniciante" | "Intermediário" | "Avançado";
  schedule: Schedule;
  raceName: string;
  raceDate: string | null;
  raceDistanceKm: number | null;
  racePace: number | null;
  coachNotes: string;
  apiKey?: string;
  clearApiKey?: boolean;
};
export type AthleteProfile = Omit<AthleteInput, "apiKey" | "clearApiKey"> & {
  id: string;
  demo: boolean;
  principal: boolean;
  connected: boolean;
  connectionLabel: string;
  createdAt: string;
  updatedAt: string;
};
export type ConsultationNote = {
  id: string;
  athleteId: string;
  text: string;
  createdAt: string;
};
export type PhysiologicalAlert = {
  id: string;
  athleteId: string;
  date: string;
  kind: string;
  title: string;
  detail: string;
  createdAt: string;
};
export type ManagedAthlete = {
  profile: AthleteProfile;
  athlete: Athlete;
  notes: ConsultationNote[];
  alerts: PhysiologicalAlert[];
  lastSync: string | null;
  syncErrors: string[];
};
export type AttendanceEntry = {
  date: string;
  plan: TrainingPlan;
  status:
    | "realizado"
    | "falta"
    | "remanejado"
    | "pendente"
    | "descanso"
    | "sem_dados";
  activityIds: string[];
};
export type EvolutionPeriod = {
  start: string;
  end: string;
  days: number;
  complete: boolean;
  runningKm: number;
  pace: number | null;
  averageHR: number | null;
  efficiency: number | null;
  attendance: number | null;
  prescribed: number;
  completed: number;
};
export type EvolutionReport = {
  first: EvolutionPeriod | null;
  last: EvolutionPeriod | null;
  overlapping: boolean;
  caveats: string[];
};
