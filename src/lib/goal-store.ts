import "server-only";
import { randomUUID } from "node:crypto";
import { database, initializeDatabase } from "./db";
import {
  calculateGoalProgress,
  type AthleteGoal,
  type GoalActivity,
  type GoalType,
} from "./goals";
import type { Schedule } from "./management-types";

export type GoalInput = {
  title: string;
  goalType: GoalType;
  startDate: string;
  endDate: string;
  targetDistanceKm: number | null;
  targetSessionsPerWeek: number;
  raceName: string | null;
  raceDate: string | null;
  raceDistanceKm: number | null;
  targetPaceSPerKm: number | null;
};
type GoalRow = Record<string, string | number | null>;
function mapGoal(row: GoalRow): AthleteGoal {
  return {
    id: String(row.id),
    athleteId: String(row.athlete_id),
    title: String(row.title),
    goalType: String(row.goal_type) as GoalType,
    startDate: String(row.start_date),
    endDate: String(row.end_date),
    targetDistanceM:
      row.target_distance_m == null ? null : Number(row.target_distance_m),
    targetSessionsPerWeek: Number(row.target_sessions_per_week),
    raceName: row.race_name == null ? null : String(row.race_name),
    raceDate: row.race_date == null ? null : String(row.race_date),
    raceDistanceM:
      row.race_distance_m == null ? null : Number(row.race_distance_m),
    targetPaceSPerKm:
      row.target_pace_s_per_km == null
        ? null
        : Number(row.target_pace_s_per_km),
    status: String(row.status) as "active" | "archived",
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}
async function readRunningActivities(
  athleteId: string,
): Promise<GoalActivity[]> {
  const result = await database().execute({
    sql: "SELECT id,sport,started_at,distance_m,moving_s FROM activities WHERE athlete_id=? AND (lower(sport) LIKE ? OR lower(sport) LIKE ? OR lower(sport) LIKE ?) ORDER BY started_at",
    args: [athleteId, "%run%", "%corrida%", "%trail%"],
  });
  return result.rows.map((row) => ({
    id: String(row.id),
    sport: String(row.sport),
    startedAt: String(row.started_at),
    distanceM: Number(row.distance_m),
    movingS: row.moving_s == null ? null : Number(row.moving_s),
  }));
}
export async function listGoals(
  athleteId: string,
  schedule: Schedule,
  now = new Date(),
  includeArchived = true,
) {
  await initializeDatabase();
  const rows = await database().execute({
    sql: `SELECT * FROM athlete_goals WHERE athlete_id=? ${includeArchived ? "" : "AND status='active'"} ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END,start_date,id LIMIT 50`,
    args: [athleteId],
  });
  const activities = await readRunningActivities(athleteId);
  const timezone = process.env.ATHLETE_TIMEZONE || "America/Sao_Paulo";
  return rows.rows.map((row) =>
    calculateGoalProgress(
      mapGoal(row as unknown as GoalRow),
      activities,
      schedule,
      now,
      timezone,
    ),
  );
}
export async function createGoal(athleteId: string, input: GoalInput) {
  await initializeDatabase();
  const id = randomUUID();
  const date = new Date().toISOString();
  const exists = await database().execute({
    sql: "SELECT id FROM athletes WHERE id=? AND demo=0",
    args: [athleteId],
  });
  if (!exists.rows.length) return null;
  await database().execute({
    sql: "INSERT INTO athlete_goals(id,athlete_id,title,goal_type,start_date,end_date,target_distance_m,target_sessions_per_week,race_name,race_date,race_distance_m,target_pace_s_per_km,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,? ,'active',?,?)",
    args: [
      id,
      athleteId,
      input.title,
      input.goalType,
      input.startDate,
      input.endDate,
      input.targetDistanceKm === null ? null : input.targetDistanceKm * 1000,
      input.targetSessionsPerWeek,
      input.raceName,
      input.raceDate,
      input.raceDistanceKm === null ? null : input.raceDistanceKm * 1000,
      input.targetPaceSPerKm,
      date,
      date,
    ],
  });
  return id;
}
export async function updateGoal(
  athleteId: string,
  goalId: string,
  input: GoalInput,
) {
  await initializeDatabase();
  const date = new Date().toISOString();
  const result = await database().execute({
    sql: "UPDATE athlete_goals SET title=?,goal_type=?,start_date=?,end_date=?,target_distance_m=?,target_sessions_per_week=?,race_name=?,race_date=?,race_distance_m=?,target_pace_s_per_km=?,updated_at=? WHERE id=? AND athlete_id=? AND status='active'",
    args: [
      input.title,
      input.goalType,
      input.startDate,
      input.endDate,
      input.targetDistanceKm === null ? null : input.targetDistanceKm * 1000,
      input.targetSessionsPerWeek,
      input.raceName,
      input.raceDate,
      input.raceDistanceKm === null ? null : input.raceDistanceKm * 1000,
      input.targetPaceSPerKm,
      date,
      goalId,
      athleteId,
    ],
  });
  return result.rowsAffected > 0;
}
export async function archiveGoal(athleteId: string, goalId: string) {
  await initializeDatabase();
  const result = await database().execute({
    sql: "UPDATE athlete_goals SET status='archived',updated_at=? WHERE id=? AND athlete_id=? AND status='active'",
    args: [new Date().toISOString(), goalId, athleteId],
  });
  return result.rowsAffected > 0;
}
