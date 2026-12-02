import { ActorNotFoundError, ActorsNotFoundError } from "./actor.errors.js";
import { toActorResponse } from "./actor.mapper.js";
import type { ActorPatch, ListActorsInput, SearchActorsInput } from "./actor.operations.js";
import type { ActorRepository } from "./actor.repository.js";
import type { ActorListResponse, ActorResponse } from "./actor.response-types.js";

export class ActorService {
  constructor(private readonly repo: ActorRepository) {}

  async listActors(query: ListActorsInput): Promise<ActorListResponse> {
    const actors = await this.repo.listActors(query);

    if (!actors) {
      throw new ActorsNotFoundError();
    }

    return {
      data: actors.rows.map(toActorResponse),
      meta: {
        count: actors.rows.length,
        total: actors.total,
        limit: actors.limit,
        offset: actors.offset,
      },
    };
  }

  async searchActors(query: SearchActorsInput): Promise<ActorResponse[]> {
    const actors = await this.repo.searchActors(query);
    return actors.map(toActorResponse);
  }

  async findActorById(id: string): Promise<ActorResponse> {
    const actor = await this.repo.findActorById(id);

    if (!actor) {
      throw new ActorNotFoundError(id);
    }

    return toActorResponse(actor);
  }

  async findActorByPlayerId(id: string): Promise<ActorResponse> {
    const actor = await this.repo.findActorByPlayerId(id);

    if (!actor) {
      throw new ActorNotFoundError(id);
    }
    return toActorResponse(actor);
  }

  async updateActorById(id: string, updateActorBody: ActorPatch): Promise<ActorResponse> {
    const actor = await this.repo.updateActorById(id, updateActorBody);

    if (!actor) {
      throw new ActorNotFoundError(id);
    }
    return toActorResponse(actor);
  }
}
