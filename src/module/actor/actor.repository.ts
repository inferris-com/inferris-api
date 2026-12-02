import type { PaginatedResult } from "@/shared/pagination.schemas.js";
import type { ActorPatch, ListActorsInput, SearchActorsInput } from "./actor.operations.js";
import type { ActorRecord } from "./actor.records.js";

export interface ActorRepository {
  listActors(input: ListActorsInput): Promise<PaginatedResult<ActorRecord> | null>;
  searchActors(input: SearchActorsInput): Promise<ActorRecord[]>;
  findActorById(id: string): Promise<ActorRecord | undefined>;
  findActorByPlayerId(id: string): Promise<ActorRecord | null>;
  updateActorById(id: string, input: ActorPatch): Promise<ActorRecord | null>;
}
